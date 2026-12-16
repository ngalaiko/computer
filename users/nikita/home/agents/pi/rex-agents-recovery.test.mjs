import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRecovery } from "./rex-agents/recovery.ts";
import { CHILD_ENTRY, TURN_ENTRY } from "./rex-agents/types.ts";

const timestamp = "2026-01-01T00:00:00.000Z";
// Unit fixtures are linear. The native SDK test covers branching.
function memory(cwd, [header, ...entries]) {
  return {
    getSessionId: () => header.id,
    getCwd: () => cwd,
    getBranch: () => entries,
  };
}

function custom(customType, data, id, parentId) {
  return { type: "custom", customType, data, id, parentId, timestamp };
}
function turn(commandId, status, extra = {}) {
  return {
    version: 1,
    commandId,
    hash: "a".repeat(64),
    receipt: { accepted: true, turnId: `turn-${commandId}` },
    turn: { id: `turn-${commandId}`, commandId, status, ...extra },
  };
}
async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "rex-recovery-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const identity = {
    childId: randomUUID(),
    parentSessionId: randomUUID(),
    childSessionId: randomUUID(),
    token: randomUUID(),
  };
  const bootstrap = {
    ...identity,
    socketPath: `/tmp/pi-rex-${randomUUID()}.sock`,
    systemPrompt: "Only the saved task.",
    tools: ["read"],
    name: "reader",
  };
  const record = {
    version: 1,
    identity,
    sessionFile: join(cwd, "session.jsonl"),
    socketPath: bootstrap.socketPath,
    parent: { sessionId: "rex", blockId: "parent-pane", server: "local" },
    origin: null,
    profile: "reader",
    cwd,
    model: "test/model",
    thinking: "off",
    tools: ["read"],
    status: "exited",
    turns: [{ commandId: "one", method: "prompt" }],
  };
  const entries = [
    {
      type: "session",
      version: 3,
      id: identity.childSessionId,
      cwd,
      timestamp,
    },
    custom(
      CHILD_ENTRY,
      {
        version: 1,
        bootstrap,
        model: { provider: "test", id: "model" },
      },
      "boot",
      null,
    ),
    custom(
      TURN_ENTRY,
      turn("one", "completed", { result: "Saved answer." }),
      "done",
      "boot",
    ),
  ];
  const save = (value = entries) =>
    writeFile(
      record.sessionFile,
      value.map((entry) => JSON.stringify(entry)).join("\n") + "\n",
    );
  await save();
  return { record, bootstrap, entries, save };
}
async function digest(path) {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

test("working-directory aliases resolve to the same native session", async (t) => {
  const h = await fixture(t),
    alias = h.record.cwd + "-alias";
  await symlink(h.record.cwd, alias);
  t.after(() => rm(alias, { force: true }));
  h.record.cwd = alias;
  assert.equal(
    (await createRecovery(memory)(h.record)).state.turns[0].result,
    "Saved answer.",
  );
});

test("recovery keeps the last saved outcome and never promotes interrupted work", async (t) => {
  const h = await fixture(t);
  const completed = turn("one", "completed", {
    result: "Final",
    truncated: true,
  });
  h.entries.push(
    custom(TURN_ENTRY, completed, "final", "done"),
    custom(
      TURN_ENTRY,
      turn("two", "running", { result: "partial" }),
      "running",
      "final",
    ),
    custom(TURN_ENTRY, turn("three", "queued"), "queued", "running"),
    {
      type: "message",
      id: "reply",
      parentId: "queued",
      timestamp,
      message: { role: "assistant", content: "Not a managed result" },
    },
  );
  await h.save();
  const { state } = await createRecovery(memory)(h.record);
  assert.deepEqual(state.turns[0], completed.turn);
  assert.deepEqual(
    state.turns.slice(1).map((t) => t.status),
    ["unknown", "unknown"],
  );
  for (const turn of state.turns.slice(1)) {
    assert.equal(turn.result, undefined);
    assert.match(turn.error, /not replayed/);
  }
});

async function rejectsUnchanged(h, recover = createRecovery(memory)) {
  const before = await digest(h.record.sessionFile);
  await assert.rejects(recover(h.record), (error) => {
    assert.equal(error.message, "Native child session recovery rejected");
    assert.equal(error.cause, undefined);
    return true;
  });
  assert.equal(await digest(h.record.sessionFile), before);
}

test("recovery rejects a foreign session, changed permissions and mismatched receipts", async (t) => {
  const h = await fixture(t);
  for (const change of [
    ([header]) => (header.id = randomUUID()),
    ([, boot]) => (boot.data.bootstrap.token = randomUUID()),
    ([, boot]) => boot.data.bootstrap.tools.push("bash"),
    ([, , command]) => (command.data.receipt.turnId = "other"),
  ]) {
    const entries = structuredClone(h.entries);
    change(entries);
    await h.save(entries);
    await rejectsUnchanged(h);
  }
});

test("valid non-turn command receipts are not fabricated into turns; latest record wins", async (t) => {
  const h = await fixture(t);
  h.entries.push(
    custom(
      TURN_ENTRY,
      {
        version: 1,
        commandId: "one",
        hash: "a".repeat(64),
        receipt: { accepted: true },
      },
      "receipt",
      "done",
    ),
  );
  h.entries.push(
    custom(
      TURN_ENTRY,
      {
        version: 1,
        commandId: "rejected",
        hash: "b".repeat(64),
        error: "Busy",
      },
      "rejection",
      "receipt",
    ),
  );
  await h.save();
  assert.deepEqual((await createRecovery(memory)(h.record)).state.turns, []);
});

test("a broken session tree or partial write never reaches the SDK", async (t) => {
  const h = await fixture(t);
  let opened = false;
  const recover = createRecovery(() => {
    opened = true;
  });
  h.entries[2].parentId = "missing";
  await h.save();
  await rejectsUnchanged(h, recover);
  await writeFile(h.record.sessionFile, '{"type":"session"');
  await rejectsUnchanged(h, recover);
  assert.equal(opened, false);
});

test("recovery refuses symlinks and oversized sessions", async (t) => {
  const h = await fixture(t);
  const path = h.record.sessionFile;
  h.record.sessionFile = join(h.record.cwd, "alias");
  await symlink(path, h.record.sessionFile);
  await rejectsUnchanged(h);
  await truncate(path, 64 * 1024 * 1024 + 1);
  await assert.rejects(
    createRecovery(memory)({ ...h.record, sessionFile: path }),
    /rejected/,
  );
});

const sdkModule = process.env.PI_REX_SESSION_MODULE;
test(
  "native SessionManager.inMemory selects the active branch without writing",
  { skip: !sdkModule },
  async (t) => {
    const { SessionManager } = await import(
      sdkModule.startsWith("file:")
        ? sdkModule
        : pathToFileURL(resolve(sdkModule)).href
    );
    const h = await fixture(t);
    h.entries.push(
      custom(
        TURN_ENTRY,
        turn("abandoned", "completed", { result: "Abandoned" }),
        "abandoned",
        "done",
      ),
    );
    h.entries.push(
      custom(
        TURN_ENTRY,
        turn("selected", "completed", { result: "Native branch" }),
        "selected",
        "boot",
      ),
    );
    await h.save();
    const before = await digest(h.record.sessionFile);
    const names = await readdir(h.record.cwd);
    const { state } = await createRecovery((cwd, entries) =>
      SessionManager.inMemory(cwd, {}, entries),
    )(h.record);
    assert.deepEqual(state.turns, [
      {
        id: "turn-selected",
        commandId: "selected",
        status: "completed",
        result: "Native branch",
      },
    ]);
    assert.equal(await digest(h.record.sessionFile), before);
    assert.deepEqual(await readdir(h.record.cwd), names);
  },
);

test("native JSON escaping preserves a full bounded child preview", async (t) => {
  const h = await fixture(t);
  h.entries[2].data.turn.result = "\u0000".repeat(256 * 1024);
  h.entries[2].data.turn.truncated = true;
  await h.save();
  const { state } = await createRecovery(memory)(h.record);
  assert.equal(state.turns[0].result, "\u0000".repeat(256 * 1024));
  assert.equal(state.turns[0].truncated, true);
});

test("offline recovery uses the latest saved prompt and socket, not the current profile", async (t) => {
  const h = await fixture(t);
  const bootstrap = {
    ...h.bootstrap,
    socketPath: `/tmp/pi-rex-${randomUUID()}.sock`,
    systemPrompt: "Saved incarnation prompt.",
  };
  h.record.profileSnapshot = { systemPrompt: "Current profile prompt." };
  h.entries.push(
    custom(
      CHILD_ENTRY,
      { version: 1, bootstrap, model: { provider: "test", id: "model" } },
      "reopened",
      "done",
    ),
  );
  await h.save();
  const before = await digest(h.record.sessionFile);
  const recovered = await createRecovery(memory)(h.record);
  assert.deepEqual(recovered.bootstrap, bootstrap);
  assert.equal(recovered.state.turns[0].result, "Saved answer.");
  assert.equal(await digest(h.record.sessionFile), before);
});
