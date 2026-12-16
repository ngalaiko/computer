import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { execFileSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import {
  existsSync,
  rmSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createCoordinator } from "./rex-agents/coordinator.ts";
import { createRex, findExecutable } from "./rex-agents/rex.ts";
import { connectChild } from "./rex-agents/transport.ts";
import { buildLaunchCommand } from "./rex-agents/config.ts";

test(
  "a restored idle deadline closes native Pi without losing history",
  {
    skip:
      process.env.PI_REX_LIVE_TEST !== "1" ||
      !process.env.PI_REX_SESSION_MODULE,
    timeout: 30000,
  },
  async () => {
    const { SessionManager } = await import(process.env.PI_REX_SESSION_MODULE);
    const directory = mkdtempSync(join(tmpdir(), "rex-idle-live-")),
      rex = createRex();
    const parent = {
      sessionId: process.env.REX_SESSION,
      blockId: process.env.REX_BLOCK,
      server: process.env.REX_SERVER,
    };
    const identity = {
      childId: randomUUID(),
      parentSessionId: randomUUID(),
      childSessionId: randomUUID(),
      token: randomUUID(),
    };
    const profile = {
      name: "explorer",
      description: "Idle expiry",
      model: "openai-codex/gpt-6-luna",
      thinking: "off",
      tools: ["read"],
      systemPrompt: "No new work.",
      extensions: [],
      skills: false,
    };
    const bootstrap = {
      ...identity,
      name: "Idle expiry check",
      socketPath: "/tmp/pi-rex-" + identity.childId + ".sock",
      systemPrompt: profile.systemPrompt,
      tools: profile.tools,
    };
    const session = SessionManager.create(
      process.cwd(),
      join(directory, "sessions", "rex-agents"),
      { id: identity.childSessionId },
    );
    assert.equal(session.getSessionId(), identity.childSessionId);
    session.appendCustomEntry("rex-agents.child", {
      version: 1,
      bootstrap,
      model: { provider: "openai-codex", id: "gpt-6-luna" },
      thinking: "off",
    });
    session.appendMessage({
      role: "user",
      content: [{ type: "text", text: "Finished task" }],
      timestamp: Date.now(),
    });
    session.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "Kept result" }],
      api: "openai-codex-responses",
      provider: "openai-codex",
      model: "gpt-6-luna",
      stopReason: "stop",
      timestamp: Date.now(),
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    });
    const commandId = randomUUID(),
      turnId = randomUUID();
    session.appendCustomEntry("rex-agents.turn", {
      version: 1,
      commandId,
      hash: createHash("sha256").update("finished task").digest("hex"),
      receipt: { accepted: true, turnId },
      turn: {
        id: turnId,
        commandId,
        status: "completed",
        result: "Kept result",
      },
    });
    session.appendCustomEntry("rex-agents.idle", {
      version: 1,
      since: Date.now() - 595000,
    });
    const file = session.getSessionFile();
    writeFileSync(
      join(directory, "settings.json"),
      JSON.stringify({ packages: [], skills: [] }),
      { mode: 0o600 },
    );
    let pane, client;
    try {
      pane = await rex.launch({
        parent,
        childId: identity.childId,
        label: "Idle expiry check · " + identity.childId,
        cwd: process.cwd(),
        command: buildLaunchCommand(
          profile,
          bootstrap,
          { model: profile.model, thinking: "off", sessionFile: file },
          {
            agentDir: directory,
            pi: findExecutable("pi"),
            extension: fileURLToPath(
              new URL("./rex-agents/index.ts", import.meta.url),
            ),
            providerExtensions: {},
          },
        ),
      });
      client = await connectChild({
        socketPath: bootstrap.socketPath,
        identity,
        timeoutMs: 4000,
      });
      assert.equal(client.state.turns[0].result, "Kept result");
      client.close();
      const deadline = Date.now() + 15000;
      while ((await rex.inspect(pane)) !== "gone") {
        if (Date.now() > deadline)
          throw new Error(
            "Native idle Pi did not exit: " +
              execFileSync(
                "rex",
                [
                  "--autostart=false",
                  "--server",
                  parent.server,
                  "capture",
                  "-s",
                  pane.sessionId,
                  "-b",
                  pane.blockId,
                  "--trim",
                  "--unwrap",
                ],
                { encoding: "utf8" },
              )
                .replaceAll(identity.token, "[secret]")
                .slice(-2000),
          );
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const entries = readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .map(JSON.parse);
      const result = entries.findLast(
        (entry) =>
          entry.customType === "rex-agents.turn" &&
          entry.data.commandId === commandId,
      ).data.turn;
      assert.equal(result.status, "completed");
      assert.equal(result.result, "Kept result");
    } finally {
      client?.close();
      if (pane) await rex.close(pane);
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

test(
  "native Pi completes, reconnects, follows up, and closes its Rex placement",
  {
    skip: process.env.PI_REX_LIVE_MODEL_TEST !== "1",
    timeout: 180000,
  },
  async () => {
    const parent = {
      sessionId: process.env.REX_SESSION,
      blockId: process.env.REX_BLOCK,
      server: process.env.REX_SERVER,
    };
    assert.ok(parent.sessionId && parent.blockId && parent.server);
    const parentSessionId = randomUUID(),
      events = new EventEmitter(),
      entries = [{ id: "origin", type: "message" }],
      records = [];
    const context = {
      cwd: process.cwd(),
      sessionManager: {
        getSessionId: () => parentSessionId,
        getLeafId: () => entries.at(-1).id,
        getBranch: () => entries,
        getSessionFile: () => undefined,
      },
      isIdle: () => true,
      hasPendingMessages: () => false,
      ui: { getEditorText: () => "" },
    };
    const pi = {
      appendEntry(customType, data) {
        entries.push({
          id: randomUUID(),
          type: "custom",
          customType,
          data: structuredClone(data),
        });
        records.push(structuredClone(data));
      },
      sendMessage(message, options) {
        assert.equal(options.triggerTurn, true);
        events.emit("completion", message);
      },
    };
    const guard = `${homedir()}/.pi/agent/extensions/command-guards.ts`;
    const profile = {
      name: "explorer",
      description: "Live test",
      model: process.env.PI_REX_TEST_MODEL ?? "openai-codex/gpt-6-luna",
      thinking: "off",
      tools: ["read", "grep", "find", "ls"],
      systemPrompt: "Return the exact token requested. Use no tools.",
      extensions: existsSync(guard) ? [guard] : [],
      skills: false,
    };
    const rex = createRex(),
      deps = {
        pi,
        profiles: new Map([[profile.name, profile]]),
        rex,
        connectChild,
        parent,
        startupTimeoutMs: 30000,
        reconcileIntervalMs: 500,
        launchCommand: (p, b, o) =>
          buildLaunchCommand(p, b, o, {
            agentDir: `${homedir()}/.pi/agent`,
            pi: findExecutable("pi"),
            extension: fileURLToPath(
              new URL("./rex-agents/index.ts", import.meta.url),
            ),
            providerExtensions: {},
          }),
      };
    let coordinator = createCoordinator(deps),
      id;
    const completion = () => {
      let timer;
      const promise = new Promise((resolve, reject) => {
        const handler = (message) => {
          clearTimeout(timer);
          resolve(message.details);
        };
        events.once("completion", handler);
        timer = setTimeout(() => {
          events.off("completion", handler);
          reject(new Error("Native completion timed out"));
        }, 60000);
      });
      promise.catch(() => {});
      return promise;
    };
    try {
      await coordinator.start(context);
      const first = completion();
      const child = await coordinator.spawn({
        placement: process.env.PI_REX_TEST_PLACEMENT ?? "float",
        profile: "explorer",
        task: "Respond exactly REX_CORE_OK.",
      });
      id = child.id;
      assert.deepEqual(child.tools, profile.tools);
      assert.equal((await first).result, "REX_CORE_OK");
      coordinator.close();
      coordinator = createCoordinator(deps);
      await coordinator.start(context);
      const second = completion();
      await coordinator.send({
        id,
        message: "Respond exactly REX_RECONNECTED_OK.",
        mode: "followUp",
      });
      assert.equal((await second).result, "REX_RECONNECTED_OK");
      const stopped = await coordinator.stop(id);
      assert.equal(stopped.state, "stopped");
    } finally {
      coordinator.close();
      const owned = new Map(
        records.filter((r) => r.pane).map((r) => [r.identity.childId, r]),
      );
      for (const record of owned.values()) {
        await rex.close(record.pane);
        const path = record.sessionFile;
        if (
          path?.startsWith(`${homedir()}/.pi/agent/sessions/rex-agents/`) &&
          path.includes(record.identity.childSessionId)
        )
          rmSync(path, { force: true });
        rmSync(record.socketPath, { force: true });
      }
    }
  },
);
