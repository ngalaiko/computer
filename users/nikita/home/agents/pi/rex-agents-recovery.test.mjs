import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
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
// The SDK owns branch selection; this adapter exposes the same read-only seam.
function memory(cwd, entries) {
  const [header, ...tree] = entries;
  const byId = new Map(tree.map((entry) => [entry.id, entry]));
  const branch = [];
  const visited = new Set();
  let entry = tree.at(-1);
  while (entry) {
    if (visited.has(entry)) throw new Error("Invalid session tree");
    visited.add(entry);
    branch.unshift(entry);
    entry = byId.get(entry.parentId);
  }
  return {
    getSessionId: () => header.id,
    getCwd: () => cwd,
    getBranch: () => branch,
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

test("recovers completed turns and saved bootstrap without changing the native file", async (t) => {
  const h = await fixture(t);
  const before = await digest(h.record.sessionFile);
  let calls = 0;
  const recover = createRecovery((cwd, entries) => {
    calls++;
    assert.equal(cwd, h.record.cwd);
    assert.deepEqual(entries, h.entries);
    return memory(cwd, entries);
  });
  const recovered = await recover(h.record);
  assert.deepEqual(recovered, {
    bootstrap: h.bootstrap,
    state: {
      ...h.record.identity,
      sessionFile: h.record.sessionFile,
      model: { provider: "test", id: "model" },
      thinking: "off",
      tools: ["read"],
      busy: false,
      turns: [
        {
          id: "turn-one",
          commandId: "one",
          status: "completed",
          result: "Saved answer.",
        },
      ],
    },
  });
  assert.equal(calls, 1);
  assert.equal(await digest(h.record.sessionFile), before);
});

test("latest managed outcomes survive; interrupted work is unknown and never inferred from assistant text", async (t) => {
  const h = await fixture(t);
  const cases = [
    ["one", "completed", { result: "Durable final.", truncated: true }],
    ["failed", "failed", { error: "Provider failed", truncated: false }],
    ["cancelled", "cancelled", {}],
    ["unknown", "unknown", { error: "Already uncertain" }],
    ["queued", "queued", {}],
    ["running", "running", {}],
  ];
  let parentId = "done";
  for (const [commandId, status, extra] of cases) {
    const id = `entry-${commandId}`;
    h.entries.push(
      custom(TURN_ENTRY, turn(commandId, status, extra), id, parentId),
    );
    parentId = id;
  }
  h.entries.push({
    type: "message",
    id: "assistant",
    parentId,
    timestamp,
    message: {
      role: "assistant",
      content: [{ type: "text", text: "Not a managed result" }],
    },
  });
  await h.save();
  const before = await digest(h.record.sessionFile);
  let source;
  const { state } = await createRecovery((cwd, entries) => {
    source = entries;
    return memory(cwd, entries);
  })(h.record);
  assert.deepEqual(source, h.entries);
  assert.equal(state.busy, false);
  assert.deepEqual(state.turns.slice(0, 4), [
    {
      id: "turn-one",
      commandId: "one",
      status: "completed",
      result: "Durable final.",
      truncated: true,
    },
    {
      id: "turn-failed",
      commandId: "failed",
      status: "failed",
      error: "Provider failed",
      truncated: false,
    },
    { id: "turn-cancelled", commandId: "cancelled", status: "cancelled" },
    {
      id: "turn-unknown",
      commandId: "unknown",
      status: "unknown",
      error: "Already uncertain",
    },
  ]);
  for (const recovered of state.turns.slice(4)) {
    assert.equal(recovered.status, "unknown");
    assert.match(recovered.error, /interrupted.*not replayed/i);
    assert.equal(recovered.result, undefined);
  }
  assert.equal(await digest(h.record.sessionFile), before);
});

test("only the SDK-selected branch after managed bootstrap contributes outcomes", async (t) => {
  const h = await fixture(t);
  h.entries.splice(
    1,
    0,
    custom(
      TURN_ENTRY,
      turn("unmanaged", "completed", { result: "Before bootstrap" }),
      "before",
      null,
    ),
  );
  h.entries[2].parentId = "before";
  h.entries.push(
    custom(
      TURN_ENTRY,
      turn("one", "failed", { error: "Abandoned" }),
      "abandoned",
      "done",
    ),
  );
  h.entries.push(
    custom(
      TURN_ENTRY,
      turn("two", "completed", { result: "Selected" }),
      "selected",
      "boot",
    ),
  );
  await h.save();
  const { state } = await createRecovery(memory)(h.record);
  assert.deepEqual(state.turns, [
    {
      id: "turn-two",
      commandId: "two",
      status: "completed",
      result: "Selected",
    },
  ]);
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

test("rejects mismatched or malformed child metadata without leaking secrets or writing", async (t) => {
  const mutations = {
    "missing bootstrap": (h) => {
      h.entries.splice(1, 1);
      h.entries[1].parentId = null;
    },
    "metadata version": (h) => {
      h.entries[1].data.version = 2;
    },
    "child id": (h) => {
      h.entries[1].data.bootstrap.childId = "wrong";
    },
    "parent id": (h) => {
      h.entries[1].data.bootstrap.parentSessionId = "wrong";
    },
    "session id": (h) => {
      h.entries[1].data.bootstrap.childSessionId = "wrong";
    },
    token: (h) => {
      h.entries[1].data.bootstrap.token = "secret-wrong-token";
    },
    prompt: (h) => {
      h.entries[1].data.bootstrap.systemPrompt = 123;
    },
    "missing socket": (h) => {
      delete h.entries[1].data.bootstrap.socketPath;
    },
    "invalid socket": (h) => {
      h.entries[1].data.bootstrap.socketPath = "/arbitrary.sock";
    },
    "invalid name": (h) => {
      h.entries[1].data.bootstrap.name = {};
    },
    "model provider": (h) => {
      h.entries[1].data.model.provider = "wrong";
    },
    "model id": (h) => {
      h.entries[1].data.model.id = "wrong";
    },
    "nonstring model": (h) => {
      h.entries[1].data.model.id = 123;
    },
    tools: (h) => {
      h.entries[1].data.bootstrap.tools = ["bash"];
    },
    "nonarray tools": (h) => {
      h.entries[1].data.bootstrap.tools = "read";
    },
    "duplicate tools": (h) => {
      h.record.tools = h.entries[1].data.bootstrap.tools = ["read", "read"];
    },
    "invalid tool": (h) => {
      h.record.tools = h.entries[1].data.bootstrap.tools = [null];
    },
    "changed saved thinking": (h) => {
      h.entries[1].data.thinking = "high";
    },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    await t.test(name, async (t) => {
      const h = await fixture(t);
      mutate(h);
      await h.save();
      await rejectsUnchanged(h);
    });
  }
});

test("rejects malformed managed turn records, including superseded records", async (t) => {
  const mutations = {
    version: (data) => {
      data.version = 2;
    },
    "empty command id": (data) => {
      data.commandId = "";
    },
    "long command id": (data) => {
      data.commandId = "x".repeat(129);
    },
    hash: (data) => {
      data.hash = "not-a-command-hash";
    },
    "invalid receipt": (data) => {
      data.receipt.accepted = "true";
    },
    "receipt turn mismatch": (data) => {
      data.receipt.turnId = "other";
    },
    "rejected turn receipt": (data) => {
      data.receipt.accepted = false;
    },
    "missing turn id": (data) => {
      delete data.turn.id;
    },
    "turn command mismatch": (data) => {
      data.turn.commandId = "other";
    },
    status: (data) => {
      data.turn.status = "success";
    },
    result: (data) => {
      data.turn.result = {};
    },
    error: (data) => {
      data.turn.error = [];
    },
    truncated: (data) => {
      data.turn.truncated = "yes";
    },
    "invalid command error": (data) => {
      data.error = {};
    },
    "conflicting command error": (data) => {
      data.error = "Rejected";
    },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    await t.test(name, async (t) => {
      const h = await fixture(t);
      mutate(h.entries[2].data);
      h.entries.push(
        custom(
          TURN_ENTRY,
          turn("one", "completed", { result: "Newer" }),
          "newer",
          "done",
        ),
      );
      await h.save();
      await rejectsUnchanged(h);
    });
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

test("rejects invalid native headers before invoking the SDK", async (t) => {
  const mutations = {
    "not a session": (h) => {
      h.entries[0].type = "custom";
    },
    "legacy v1": (h) => {
      h.entries[0].version = 1;
    },
    "legacy v2": (h) => {
      h.entries[0].version = 2;
    },
    "unknown version": (h) => {
      h.entries[0].version = 4;
    },
    "missing version": (h) => {
      delete h.entries[0].version;
    },
    "wrong native id": (h) => {
      h.entries[0].id = "other-session";
    },
    cwd: (h) => {
      h.entries[0].cwd = join(h.record.cwd, "other");
    },
    "relative cwd": (h) => {
      h.entries[0].cwd = ".";
    },
    "missing cwd": (h) => {
      delete h.entries[0].cwd;
    },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    await t.test(name, async (t) => {
      const h = await fixture(t);
      mutate(h);
      await h.save();
      let calls = 0;
      await rejectsUnchanged(
        h,
        createRecovery(() => {
          calls++;
          throw new Error("secret");
        }),
      );
      assert.equal(calls, 0);
    });
  }
});

test("rejects malformed JSONL and invalid native tree frames before invoking the SDK", async (t) => {
  const mutations = {
    empty: () => "",
    whitespace: () => " \n",
    malformed: () => "{secret-broken-token\n",
    "truncated JSON": (h) => JSON.stringify(h.entries[0]) + '\n{"type":',
    "nonobject frame": (h) => JSON.stringify(h.entries[0]) + "\n[]\n",
    "blank frame": (h) => JSON.stringify(h.entries[0]) + "\n\n",
    "invalid UTF-8": (h) =>
      Buffer.concat([
        Buffer.from(JSON.stringify(h.entries[0]) + '\n{"token":"'),
        Buffer.from([0xff]),
        Buffer.from('"}\n'),
      ]),
    "oversize frame": (h) =>
      JSON.stringify(h.entries[0]) +
      "\n" +
      JSON.stringify({
        type: "message",
        content: "x".repeat(8 * 1024 * 1024),
      }) +
      "\n",
    "second header": (h) =>
      h.entries.map(JSON.stringify).join("\n") +
      "\n" +
      JSON.stringify(h.entries[0]) +
      "\n",
    "missing entry id": (h) => {
      delete h.entries[2].id;
      return h.entries.map(JSON.stringify).join("\n");
    },
    "duplicate entry id": (h) => {
      h.entries[2].id = "boot";
      return h.entries.map(JSON.stringify).join("\n");
    },
    "dangling parent": (h) => {
      h.entries[2].parentId = "missing";
      return h.entries.map(JSON.stringify).join("\n");
    },
    "self parent": (h) => {
      h.entries[2].parentId = "done";
      return h.entries.map(JSON.stringify).join("\n");
    },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    await t.test(name, async (t) => {
      const h = await fixture(t);
      await writeFile(h.record.sessionFile, mutate(h));
      let calls = 0;
      await rejectsUnchanged(
        h,
        createRecovery(() => {
          calls++;
          return memory(h.record.cwd, h.entries);
        }),
      );
      assert.equal(calls, 0);
    });
  }
});

test("requires an existing absolute regular file and refuses symlinks and oversized files", async (t) => {
  for (const kind of [
    "missing",
    "missing path",
    "relative",
    "directory",
    "symlink",
    "oversize",
  ]) {
    await t.test(kind, async (t) => {
      const h = await fixture(t);
      const sourceHash = await digest(h.record.sessionFile);
      if (kind === "missing")
        h.record.sessionFile = join(h.record.cwd, "missing.jsonl");
      if (kind === "missing path") delete h.record.sessionFile;
      if (kind === "relative") h.record.sessionFile = "session.jsonl";
      if (kind === "directory") h.record.sessionFile = h.record.cwd;
      if (kind === "symlink") {
        const link = join(h.record.cwd, "linked.jsonl");
        await symlink(h.record.sessionFile, link);
        h.record.sessionFile = link;
      }
      if (kind === "oversize")
        await truncate(h.record.sessionFile, 64 * 1024 * 1024 + 1);
      const before = await readdir(h.record.cwd);
      let calls = 0;
      await assert.rejects(
        createRecovery(() => {
          calls++;
          throw new Error("secret");
        })(h.record),
        /Native child session recovery rejected/,
      );
      assert.equal(calls, 0);
      assert.deepEqual(await readdir(h.record.cwd), before);
      if (kind === "oversize")
        assert.equal(
          (await lstat(h.record.sessionFile)).size,
          64 * 1024 * 1024 + 1,
        );
      else
        assert.equal(
          await digest(join(h.record.cwd, "session.jsonl")),
          sourceHash,
        );
    });
  }
});

test("sanitizes SDK failures and verifies its native identity and cwd", async (t) => {
  for (const kind of ["throw", "id", "cwd"]) {
    await t.test(kind, async (t) => {
      const h = await fixture(t);
      await rejectsUnchanged(
        h,
        createRecovery((cwd, entries) => {
          if (kind === "throw")
            throw new Error(
              `Invalid session with token ${h.record.identity.token}`,
            );
          const session = memory(cwd, entries);
          if (kind === "id") session.getSessionId = () => "wrong";
          if (kind === "cwd") session.getCwd = () => join(cwd, "wrong");
          return session;
        }),
      );
    });
  }
});

test("accepts resolved cwd equivalence and a complete final JSON line without a newline", async (t) => {
  const h = await fixture(t);
  h.entries[0].cwd += "/.";
  await writeFile(
    h.record.sessionFile,
    h.entries.map(JSON.stringify).join("\n"),
  );
  assert.equal(
    (await createRecovery(memory)(h.record)).state.turns[0].result,
    "Saved answer.",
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

test("turn reconstruction does not require an optional command receipt", async (t) => {
  const h = await fixture(t);
  delete h.entries[2].data.receipt;
  await h.save();
  assert.equal(
    (await createRecovery(memory)(h.record)).state.turns[0].result,
    "Saved answer.",
  );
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
