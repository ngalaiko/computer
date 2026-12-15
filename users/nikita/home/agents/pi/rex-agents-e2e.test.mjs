import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createConnection } from "node:net";
import { promisify } from "node:util";
import { randomUUID, createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
  copyFileSync,
  chmodSync,
} from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { findExecutable } from "./rex-agents/rex.ts";

const execute = promisify(execFile);
const pause = () => new Promise((resolve) => setTimeout(resolve, 50));
async function until(read, accept, timeout = 60000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await read();
      if (accept(last)) return last;
    } catch (error) {
      last = error;
    }
    await pause();
  }
  throw new Error(
    `E2E timeout: ${last instanceof Error ? last.message : JSON.stringify(last)}`,
  );
}
function control(path, method, params = {}) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path),
      id = randomUUID();
    let buffer = "";
    const timer = setTimeout(
      () => socket.destroy(new Error("Controller request timed out")),
      45000,
    );
    socket.once("error", reject);
    socket.once("close", () => clearTimeout(timer));
    socket.once("connect", () =>
      socket.write(JSON.stringify({ id, method, params }) + "\n"),
    );
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      const end = buffer.indexOf("\n");
      if (end < 0) return;
      try {
        const response = JSON.parse(buffer.slice(0, end));
        assert.equal(response.id, id);
        socket.end();
        clearTimeout(timer);
        if (response.error) reject(new Error(response.error));
        else resolve(response.result);
      } catch (error) {
        socket.destroy();
        reject(error);
      }
    });
  });
}

test(
  "native child recovery, resume, pane closure and process exit notify the parent",
  {
    skip: process.env.PI_REX_E2E_TEST !== "1",
    timeout: 180000,
  },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "pi-rex-e2e-")),
      socket = `/tmp/pi-rex-e2e-${randomUUID()}.sock`;
    const realAgentDir = join(homedir(), ".pi", "agent"),
      model = process.env.PI_REX_TEST_MODEL ?? "openai-codex/gpt-6-luna";
    const globalFiles = ["settings.json", "auth.json", "mcp.json"]
      .map((name) => join(realAgentDir, name))
      .filter(existsSync);
    const hashes = () =>
      globalFiles.map((path) =>
        createHash("sha256").update(readFileSync(path)).digest("hex"),
      );
    const beforeHashes = hashes();
    for (const name of ["auth.json", "models.json"])
      if (existsSync(join(realAgentDir, name))) {
        copyFileSync(join(realAgentDir, name), join(directory, name));
        chmodSync(join(directory, name), 0o600);
      }
    const source = JSON.parse(
      readFileSync(
        new URL("./subagents/profiles.json", import.meta.url),
        "utf8",
      ),
    );
    const shared = readFileSync(
      new URL("../AGENTS.md", import.meta.url),
      "utf8",
    );
    const profiles = Object.fromEntries(
      Object.entries(source).map(([name, p]) => [
        name,
        {
          ...p,
          name,
          tools: p.tools.split(", "),
          skills: false,
          extensions: [
            fileURLToPath(new URL("./command-guards.ts", import.meta.url)),
          ],
          systemPrompt:
            shared +
            "\n" +
            readFileSync(
              new URL(
                `./subagents/${name === "small-worker" ? "worker" : name}.md`,
                import.meta.url,
              ),
              "utf8",
            ),
        },
      ]),
    );
    profiles.explorer.model = model;
    writeFileSync(
      join(directory, "rex-agents.json"),
      JSON.stringify({
        version: 1,
        maxConcurrent: 4,
        profiles,
        providerExtensions: {
          "claude-code": [
            join(
              realAgentDir,
              "git",
              "github.com",
              "earendil-works",
              "pi-claude-code",
              "src",
              "index.ts",
            ),
          ],
        },
      }),
      { mode: 0o600 },
    );
    writeFileSync(
      join(directory, "settings.json"),
      JSON.stringify({
        defaultProvider: model.split("/")[0],
        defaultModel: model.slice(model.indexOf("/") + 1),
        defaultThinkingLevel: "off",
        quietStartup: true,
        packages: [],
      }),
      { mode: 0o600 },
    );
    const rex = findExecutable(
      process.env.REX_BIN_DIR ? join(process.env.REX_BIN_DIR, "rex") : "rex",
    );
    const run = async (args) =>
      (
        await execute(rex, ["--autostart=false", ...args], {
          encoding: "utf8",
          timeout: 15000,
          maxBuffer: 4 * 1024 * 1024,
        })
      ).stdout;
    const json = async (args) => JSON.parse(await run(args));
    const original = process.env.REX_SESSION
      ? await json(["session", "inspect", process.env.REX_SESSION, "--json"])
      : undefined;
    let sessionId, parentBlock, childId;
    try {
      const label = `rex-agents-e2e-${randomUUID()}`;
      const created = await json([
        "new",
        label,
        "--window",
        "Integration parent",
        "--shell=none",
        "-c",
        process.cwd(),
        "--json",
        "--",
        "/usr/bin/env",
        `PI_CODING_AGENT_DIR=${directory}`,
        `PI_REX_AGENTS_TEST_SOCKET=${socket}`,
        findExecutable("pi"),
        "--no-extensions",
        "--no-mcp",
        "--no-skills",
        "--no-context-files",
        "--no-prompt-templates",
        "--no-approve",
        "--provider",
        model.split("/")[0],
        "--model",
        model.slice(model.indexOf("/") + 1),
        "--thinking",
        "off",
        "--system-prompt",
        "This is a supervised integration test. Read the notification JSON. If and only if its event field equals exited, respond exactly PARENT_PANE_EXIT. Otherwise respond exactly PARENT_RECEIVED. A completed task is not a process exit. Do not call any tools.",
        "-e",
        fileURLToPath(
          new URL("./rex-agents-e2e-extension.ts", import.meta.url),
        ),
      ]);
      sessionId = created.session_id;
      parentBlock = created.initial_windows[0].block_ids[0];
      const reloadParent = async () => {
        const previous = await control(socket, "ping");
        await run(["send", "-s", sessionId, "-b", parentBlock, "/reload"]);
        await run(["send-key", "-s", sessionId, "-b", parentBlock, "enter"]);
        return until(
          () => control(socket, "ping"),
          (value) => value.instanceId !== previous.instanceId,
        );
      };
      const navigateParent = async () => {
        const previous = await control(socket, "ping");
        await run([
          "send",
          "-s",
          sessionId,
          "-b",
          parentBlock,
          "/rex-e2e-tree",
        ]);
        await run(["send-key", "-s", sessionId, "-b", parentBlock, "enter"]);
        const next = await until(
          () => control(socket, "ping"),
          (value) => value.treeEvents > previous.treeEvents,
        );
        assert.equal(next.instanceId, previous.instanceId);
        return next;
      };
      const first = await until(
        () => control(socket, "ping"),
        (value) => value.mode === "tui",
      );
      const before = await json(["session", "inspect", sessionId, "--json"]);
      const child = await control(socket, "agent_spawn", {
        profile: "explorer",
        name: "Check greeting",
        task: "Remember the word ORCHID. Respond exactly REX_E2E_FIRST.",
        thinking: "off",
      });
      childId = child.id;
      const placed = await json(["session", "inspect", sessionId, "--json"]);
      assert.equal(placed.windows.length, 1);
      assert.equal(placed.active_window_id, before.active_window_id);
      assert.equal(placed.windows[0].focused_block_id, parentBlock);
      const layer = placed.windows[0].layers.find(
        (layer) => layer.kind === "floating",
      );
      assert.ok(layer);
      assert.equal(layer.state, "minimized");
      assert.match(layer.blocks[0].label, /^Check greeting · /);
      assert.ok(!layer.blocks[0].label.includes("explorer"));
      const completed = await until(
        () => control(socket, "ping"),
        (value) =>
          value.idle &&
          value.completions.some((r) => r.result === "REX_E2E_FIRST") &&
          value.answers.includes("PARENT_RECEIVED"),
      );
      assert.equal(completed.completions.length, 1);
      await until(
        () => control(socket, "agent_status", { id: childId }),
        (value) => value.turns[0].delivery === "delivered",
      );
      await navigateParent();
      assert.equal(
        (await control(socket, "agent_status", { id: childId })).connection,
        "connected",
      );
      const reloaded = await reloadParent();
      assert.equal(reloaded.sessionId, first.sessionId);
      const recovered = await control(socket, "agent_status", { id: childId });
      assert.equal(recovered.connection, "connected");
      assert.equal(recovered.turns.length, 1);
      await control(socket, "agent_send", {
        id: childId,
        message: "Respond exactly REX_E2E_SECOND.",
        mode: "followUp",
      });
      await until(
        () => control(socket, "ping"),
        (value) =>
          value.idle &&
          value.completions.length === 2 &&
          value.completions.some((r) => r.result === "REX_E2E_SECOND") &&
          value.answers.filter((a) => a === "PARENT_RECEIVED").length === 2,
      );
      await run(["block", "close", "-s", sessionId, layer.blocks[0].block_id]);
      await until(
        () => control(socket, "ping"),
        (value) =>
          value.idle &&
          value.lifecycle.length === 1 &&
          value.lifecycle[0].id === childId &&
          value.lifecycle[0].event === "exited" &&
          value.answers.filter((answer) => answer === "PARENT_PANE_EXIT")
            .length === 1,
      );
      await reloadParent();
      assert.equal((await control(socket, "ping")).lifecycle.length, 1);
      const archived = await control(socket, "agent_status", { id: childId });
      assert.equal(archived.state, "exited");
      assert.equal(archived.resumable, true);
      assert.deepEqual(
        archived.turns.map((turn) => turn.result),
        ["REX_E2E_FIRST", "REX_E2E_SECOND"],
      );
      const resumed = await control(socket, "agent_resume", {
        id: childId,
        message:
          "What word did I ask you to remember? Respond with that word only.",
      });
      assert.equal(resumed.id, childId);
      assert.equal(resumed.sessionFile, child.sessionFile);
      const reopened = await json(["session", "inspect", sessionId, "--json"]);
      const replacement = reopened.windows[0].layers.find(
        (layer) => layer.kind === "floating",
      );
      assert.equal(replacement.state, "minimized");
      assert.notEqual(replacement.blocks[0].block_id, layer.blocks[0].block_id);
      assert.equal(reopened.windows[0].focused_block_id, parentBlock);
      await until(
        () => control(socket, "ping"),
        (value) =>
          value.idle &&
          value.completions.length === 3 &&
          value.completions.some((r) => r.result === "ORCHID") &&
          value.answers.filter((a) => a === "PARENT_RECEIVED").length === 3,
      );
      const resumedStatus = await control(socket, "agent_status", {
        id: childId,
      });
      assert.equal(resumedStatus.turns.length, 3);
      await run([
        "send-key",
        "-s",
        sessionId,
        "-b",
        replacement.blocks[0].block_id,
        "ctrl+d",
      ]);
      await until(
        () => control(socket, "ping"),
        (value) =>
          value.idle &&
          value.lifecycle.length === 2 &&
          value.answers.filter((answer) => answer === "PARENT_PANE_EXIT")
            .length === 2,
      );
      await reloadParent();
      assert.equal((await control(socket, "ping")).lifecycle.length, 2);
      const savedIncarnation = await control(socket, "agent_status", {
        id: childId,
      });
      assert.equal(savedIncarnation.resumable, true);
      assert.equal(savedIncarnation.turns.at(-1).result, "ORCHID");
      const configPath = join(directory, "rex-agents.json"),
        config = readFileSync(configPath, "utf8");
      writeFileSync(configPath, JSON.stringify({ version: 0 }));
      await navigateParent();
      assert.equal(
        (await control(socket, "agent_status", { id: childId })).state,
        "exited",
      );
      await reloadParent();
      await assert.rejects(
        control(socket, "agent_status", { id: childId }),
        /Invalid Rex agent configuration/,
      );
      writeFileSync(configPath, config);
      await reloadParent();
      assert.equal(
        (await control(socket, "agent_status", { id: childId })).resumable,
        true,
      );
      const final = await json(["session", "inspect", sessionId, "--json"]);
      assert.equal(final.windows.length, 1);
      assert.equal(final.windows[0].layers.length, 1);
    } finally {
      if (sessionId) await run(["kill", sessionId]);
      rmSync(socket, { force: true });
      rmSync(directory, { recursive: true, force: true });
      assert.deepEqual(
        hashes(),
        beforeHashes,
        "Global Pi settings and credentials must remain unchanged",
      );
      if (original) {
        const after = await json([
          "session",
          "inspect",
          original.session_id,
          "--json",
        ]);
        assert.equal(after.active_window_id, original.active_window_id);
      }
    }
  },
);
