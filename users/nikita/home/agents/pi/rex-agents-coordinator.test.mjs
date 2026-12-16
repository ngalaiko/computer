import assert from "node:assert/strict";
import test from "node:test";
import { createCoordinator } from "./rex-agents/coordinator.ts";
import { ENTRY } from "./rex-agents/types.ts";

const clone = (value) => structuredClone(value);
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

function setup(t, options = {}) {
  const entries = [{ id: "origin", type: "message" }];
  const messages = [],
    launches = [];
  const children = new Map(),
    panes = new Map(),
    rexListeners = new Set();
  let selected = entries,
    session = "parent-pi",
    typing = "",
    idle = true,
    pending = false;
  const profile = {
    name: "reader",
    description: "Read",
    model: "provider/model",
    thinking: "high",
    tools: ["read", "grep"],
    systemPrompt: "Read only",
    extensions: ["guard.ts"],
    skills: true,
  };
  const deps = {
    profiles: new Map([[profile.name, profile]]),
    parent: {
      sessionId: "rex-parent",
      blockId: "rex-block",
      server: "rex-server",
    },
    startupTimeoutMs: 60,
    reconcileIntervalMs: 100,
    pi: {
      appendEntry(type, data) {
        entries.push({
          id: `entry-${entries.length}`,
          type: "custom",
          customType: type,
          data: clone(data),
        });
      },
      sendMessage(message, delivery) {
        messages.push({ message: clone(message), delivery });
        entries.push({
          id: `entry-${entries.length}`,
          type: "custom_message",
          ...clone(message),
        });
      },
    },
    launchCommand(p, bootstrap, launchOptions) {
      launches.push({
        profile: clone(p),
        bootstrap: clone(bootstrap),
        options: clone(launchOptions),
      });
      return ["pi", "--model", launchOptions.model];
    },
    rex: {
      async launch(input) {
        assert.ok(
          entries.some((e) => e.data?.identity.childId === input.childId),
          "intent precedes launch",
        );
        const pane = {
          ...deps.parent,
          windowId: "window",
          layerId: `${input.childId}-${launches.length}`,
          blockId: `${input.childId}-${launches.length}`,
          label: input.label,
        };
        panes.set(input.childId, pane);
        const previous = children.get(input.childId),
          launch = launches.at(-1);
        if (previous && launch.options.sessionFile)
          previous.state = {
            ...previous.state,
            ...clone(launch.bootstrap),
            busy: false,
            turns: previous.state.turns.map((turn) =>
              ["queued", "running"].includes(turn.status)
                ? {
                    ...turn,
                    status: "unknown",
                    error: "Interrupted; not replayed",
                  }
                : turn,
            ),
          };
        return pane;
      },
      async reconcile(parent, id, label) {
        return [...panes.values()].find(
          (pane) =>
            pane.sessionId === parent.sessionId &&
            pane.server === parent.server &&
            pane.label === label &&
            pane.label.endsWith(id),
        );
      },
      async inspect(pane) {
        return [...panes.values()].some(
          (candidate) => candidate.blockId === pane.blockId,
        )
          ? "alive"
          : "gone";
      },
      async close(pane) {
        for (const [id, candidate] of panes)
          if (candidate.blockId === pane.blockId) panes.delete(id);
      },
      async reveal(pane) {
        assert.ok(
          [...panes.values()].some(
            (candidate) => candidate.blockId === pane.blockId,
          ),
        );
      },
      subscribe(parent, listener) {
        rexListeners.add(listener);
        return () => rexListeners.delete(listener);
      },
    },
    async connectChild(input) {
      const launch = launches.findLast(
        (item) => item.bootstrap.childId === input.identity.childId,
      );
      const bootstrap = launch.bootstrap;
      assert.equal(input.socketPath, bootstrap.socketPath);
      assert.deepEqual(input.identity, {
        childId: bootstrap.childId,
        childSessionId: bootstrap.childSessionId,
        parentSessionId: bootstrap.parentSessionId,
        token: bootstrap.token,
      });
      if (children.has(bootstrap.childId))
        return children.get(bootstrap.childId).connect();
      const model = launch?.options.model ?? "provider/model",
        separator = model.indexOf("/");
      let state = {
        ...bootstrap,
        sessionFile: `/sessions/${bootstrap.childSessionId}.jsonl`,
        model: {
          provider: model.slice(0, separator),
          id: model.slice(separator + 1),
        },
        thinking: launch?.options.thinking,
        tools: [...bootstrap.tools],
        busy: false,
        turns: [],
      };
      const listeners = new Set(),
        commands = [];
      const child = {
        commands,
        listeners,
        get state() {
          return state;
        },
        set state(value) {
          state = value;
        },
        emit() {
          for (const listener of listeners)
            listener({ type: "state", state: clone(state) });
        },
        finish(commandId, result = "done") {
          Object.assign(
            state.turns.find((item) => item.commandId === commandId),
            { status: "completed", result },
          );
          state.busy = false;
          child.emit();
        },
        connect() {
          const ownedListeners = new Set();
          return {
            get state() {
              return clone(state);
            },
            async status() {
              return clone(state);
            },
            async command(method, message, id) {
              if (method === "prompt" || method === "followUp") {
                assert.ok(
                  entries.some((e) =>
                    e.data?.turns.some((turn) => turn.commandId === id),
                  ),
                  "command intent precedes IPC",
                );
                state.turns.push({
                  id: `turn-${commands.length}`,
                  commandId: id,
                  status: "running",
                });
                state.busy = true;
              }
              commands.push({ method, message, id });
              return { accepted: true, turnId: state.turns.at(-1)?.id };
            },
            subscribe(listener) {
              listeners.add(listener);
              ownedListeners.add(listener);
              return () => {
                listeners.delete(listener);
                ownedListeners.delete(listener);
              };
            },
            close() {
              for (const listener of ownedListeners) listeners.delete(listener);
            },
          };
        },
      };
      children.set(bootstrap.childId, child);
      return child.connect();
    },
    ...options,
  };
  const ctx = {
    cwd: process.cwd(),
    sessionManager: {
      getSessionId: () => session,
      getLeafId: () => selected.at(-1)?.id ?? null,
      getBranch: () => selected,
      getSessionFile: () => "/sessions/parent.jsonl",
    },
    isIdle: () => idle,
    hasPendingMessages: () => pending,
    ui: { getEditorText: () => typing },
  };
  const coordinators = [];
  const make = () => {
    const c = createCoordinator(deps);
    coordinators.push(c);
    return c;
  };
  t.after(() => {
    for (const c of coordinators) c.close();
  });
  return {
    deps,
    ctx,
    entries,
    messages,
    launches,
    children,
    panes,
    rexListeners,
    profile,
    make,
    tick,
    select: (branch) => {
      selected = branch;
    },
    session: (id) => {
      session = id;
    },
    typing: (text) => {
      typing = text;
    },
    idle: (value) => {
      idle = value;
    },
    pending: (value) => {
      pending = value;
    },
  };
}

const spawn = (c, overrides = {}) =>
  c.spawn({ profile: "reader", task: "Inspect files", ...overrides });
const reconcile = async (h, c) => {
  for (const listener of h.rexListeners) listener();
  await tick();
  return c.status();
};

function nativeRecovery(h) {
  h.deps.recoverChild = async (record) => {
    const launch = h.launches.findLast(
      (item) => item.bootstrap.childId === record.identity.childId,
    );
    const state = clone(h.children.get(record.identity.childId).state);
    state.busy = false;
    state.turns = state.turns.map((turn) =>
      ["queued", "running"].includes(turn.status)
        ? { ...turn, status: "unknown", error: "Interrupted; not replayed" }
        : turn,
    );
    return { state, bootstrap: clone(launch.bootstrap) };
  };
}

test("closed child results recover from native state after parent reload", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const first = h.make();
  await first.start(h.ctx);
  const child = await spawn(first);
  h.children.get(child.id).finish(child.turn.commandId, "Saved native answer");
  await first.status();
  await first.stop(child.id);
  first.close();
  const restored = h.make();
  await restored.start(h.ctx);
  const status = await restored.status(child.id);
  assert.equal(status.state, "stopped");
  assert.equal(status.turns[0].result, "Saved native answer");
  assert.equal(status.resumable, true);
  assert.equal(h.launches.length, 1);
  assert.equal(h.messages.length, 1);
});

test("saved-session failures retain results but disable resume until recovery succeeds", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.children.get(child.id).finish(child.turn.commandId, "Archived");
  await c.status();
  await c.stop(child.id);
  assert.equal((await c.status(child.id)).resumable, true);
  const read = h.deps.recoverChild;
  h.deps.recoverChild = async () => {
    throw new Error("File missing");
  };
  const missing = await c.status(child.id);
  assert.equal(missing.resumable, false);
  assert.equal(missing.turns[0].result, "Archived");
  assert.match(missing.error, /File missing/);
  h.deps.recoverChild = read;
  const restored = await c.status(child.id);
  assert.equal(restored.resumable, true);
  assert.equal(restored.error, undefined);
});

test("session placement and name survive stop and resume", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const launch = h.deps.rex.launch;
  h.deps.rex.launch = async (input) => {
    assert.equal(input.sessionName, "auth · T1");
    return launch(input);
  };
  const c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c, { name: "auth · T1", placement: "session" });
  assert.equal(child.placement, "session");
  assert.equal(child.rexBlockId, h.panes.get(child.id).blockId);
  h.children.get(child.id).finish(child.turn.commandId, "Done");
  await c.stop(child.id);
  const resumed = await c.resume({ id: child.id, message: "Simplify" });
  assert.equal(resumed.placement, "session");
  assert.deepEqual(
    h.launches.map((l) => l.bootstrap.placement),
    ["session", "session"],
  );
});

test("resume closes a surviving task session before replacing its exited worker", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c, { placement: "session" });
  h.children.get(child.id).finish(child.turn.commandId, "Done");
  const old = h.panes.get(child.id);
  const inspect = h.deps.rex.inspect;
  h.deps.rex.inspect = async (pane) =>
    pane.blockId === old.blockId ? "gone" : inspect(pane);
  await reconcile(h, c);
  const launch = h.deps.rex.launch;
  h.deps.rex.launch = async (input) => {
    assert.ok(!h.panes.has(child.id));
    return launch(input);
  };
  const next = await c.resume({ id: child.id, message: "Continue" });
  assert.notEqual(next.rexBlockId, old.blockId);
  assert.equal(next.placement, "session");
});

test("explicit resume reopens the same native session and submits only a new message", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.children.get(child.id).finish(child.turn.commandId, "First answer");
  await c.status();
  await c.stop(child.id);
  const oldSocket = h.entries.findLast(
    (e) => e.data?.identity?.childId === child.id,
  ).data.socketPath;
  const resumed = await c.resume({ id: child.id, message: "New follow-up" });
  assert.equal(resumed.id, child.id);
  assert.equal(resumed.sessionFile, child.sessionFile);
  assert.equal(h.launches.length, 2);
  assert.equal(h.launches[1].options.sessionFile, child.sessionFile);
  assert.notEqual(h.launches[1].bootstrap.socketPath, oldSocket);
  assert.equal(
    h.children.get(child.id).commands.filter((c) => c.method === "prompt")
      .length,
    1,
  );
  assert.equal(
    h.children.get(child.id).commands.at(-1).message,
    "New follow-up",
  );
  assert.equal(h.children.get(child.id).commands.at(-1).method, "followUp");
  await assert.rejects(c.resume({ id: child.id, message: " " }), /message/i);
});

for (const active of [true, false])
  test(`a sibling branch cannot reopen an ${active ? "active" : "closed"} newer incarnation`, async (t) => {
    const h = setup(t);
    nativeRecovery(h);
    const first = h.make();
    await first.start(h.ctx);
    const child = await spawn(first);
    h.children.get(child.id).finish(child.turn.commandId);
    await first.status();
    await first.stop(child.id);
    const branch = clone(h.entries);
    await first.resume({ id: child.id, message: "Sibling task" });
    if (!active) {
      h.children
        .get(child.id)
        .finish(h.children.get(child.id).state.turns.at(-1).commandId);
      await first.status();
      await first.stop(child.id);
    }
    first.close();
    h.select(branch);
    const restored = h.make();
    await restored.start(h.ctx);
    await assert.rejects(
      restored.resume({ id: child.id, message: "Stale branch task" }),
      /incarnation|another branch/i,
    );
    assert.equal(h.launches.length, 2);
  });

test("a stale unknown branch cannot adopt and close a newer incarnation", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const first = h.make();
  await first.start(h.ctx);
  const child = await spawn(first);
  h.children.get(child.id).finish(child.turn.commandId);
  await first.status();
  await first.stop(child.id);
  const branch = clone(h.entries);
  for (const entry of branch)
    if (entry.data?.identity?.childId === child.id) {
      entry.data.status = "unknown";
      entry.data.pane = undefined;
      entry.data.socketPath =
        "/tmp/pi-rex-11111111-1111-4111-8111-111111111111.sock";
    }
  await first.resume({ id: child.id, message: "Sibling work" });
  first.close();
  h.select(branch);
  const stale = h.make();
  await stale.start(h.ctx);
  await assert.rejects(stale.stop(child.id), /Owned pane/);
  assert.equal(
    h.panes.size,
    1,
    "the sibling pane remains owned by its newer incarnation",
  );
});

test("an uncertain reopen reconnects its own placement without replaying the new message", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const first = h.make();
  await first.start(h.ctx);
  const child = await spawn(first);
  h.children.get(child.id).finish(child.turn.commandId);
  await first.status();
  await first.stop(child.id);
  const launch = h.deps.rex.launch;
  h.deps.rex.launch = async (input) => {
    await launch(input);
    throw new Error("Lost Rex reply");
  };
  await assert.rejects(
    first.resume({ id: child.id, message: "Must not replay" }),
    /Lost Rex reply/,
  );
  first.close();
  h.deps.rex.launch = launch;
  const restored = h.make();
  await restored.start(h.ctx);
  assert.equal((await restored.status(child.id)).connection, "connected");
  await restored.resume({ id: child.id, message: "Explicit new task" });
  assert.equal(h.launches.length, 2);
  assert.deepEqual(
    h.children
      .get(child.id)
      .commands.filter((command) => command.method === "followUp")
      .map((command) => command.message),
    ["Explicit new task"],
  );
});

test("resume reuses its existing authenticated client after an uncertain receipt", async (t) => {
  const h = setup(t),
    connect = h.deps.connectChild;
  let connections = 0,
    lost = false;
  h.deps.connectChild = async (input) => {
    if (++connections > 1) throw new Error("Parent already connected");
    const client = await connect(input),
      command = client.command;
    client.command = async (...args) => {
      const receipt = await command(...args);
      if (args[0] === "followUp" && !lost) {
        lost = true;
        throw new Error("Receipt lost");
      }
      return receipt;
    };
    return client;
  };
  const c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  await assert.rejects(
    c.send({ id: child.id, message: "Uncertain task", mode: "followUp" }),
    /Receipt lost/,
  );
  await c.resume({ id: child.id, message: "Explicit separate task" });
  assert.equal(connections, 1);
  assert.equal(h.children.get(child.id).commands.length, 3);
});

test("legacy parent records resume from native bootstrap without a profile snapshot", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const first = h.make();
  await first.start(h.ctx);
  const child = await spawn(first);
  h.children.get(child.id).finish(child.turn.commandId);
  await first.status();
  await first.stop(child.id);
  first.close();
  for (const entry of h.entries)
    if (entry.data?.identity?.childId === child.id)
      delete entry.data.profileSnapshot;
  const restored = h.make();
  await restored.start(h.ctx);
  await restored.resume({ id: child.id, message: "New task" });
  assert.equal(h.launches.at(-1).options.sessionFile, child.sessionFile);
  assert.deepEqual(h.launches.at(-1).profile.tools, ["read", "grep"]);
});

test("interrupted offline work stays unknown until an explicit new resume message", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const first = h.make();
  await first.start(h.ctx);
  const child = await spawn(first);
  h.panes.delete(child.id);
  first.close();
  const restored = h.make();
  await restored.start(h.ctx);
  const archived = await restored.status(child.id);
  assert.equal(archived.state, "exited");
  assert.equal(archived.turns[0].status, "unknown");
  assert.equal(h.launches.length, 1);
  await restored.resume({
    id: child.id,
    message: "Inspect only; do not repeat the interrupted change",
  });
  const state = await restored.status(child.id);
  assert.equal(state.turns[0].status, "unknown");
  assert.equal(
    h.children.get(child.id).commands.filter((c) => c.method === "prompt")
      .length,
    1,
  );
  assert.equal(
    h.children.get(child.id).commands.filter((c) => c.method === "followUp")
      .length,
    1,
  );
});

test("an ambiguous launch without a pane binding cannot start a second writer", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const first = h.make();
  await first.start(h.ctx);
  const child = await spawn(first);
  h.children.get(child.id).finish(child.turn.commandId);
  await first.status();
  first.close();
  for (const entry of h.entries)
    if (entry.data?.identity?.childId === child.id) {
      entry.data.pane = undefined;
      entry.data.status = "unknown";
    }
  h.panes.delete(child.id);
  const restored = h.make();
  await restored.start(h.ctx);
  await assert.rejects(
    restored.resume({ id: child.id, message: "New task" }),
    /placement|liveness/i,
  );
  assert.equal(h.launches.length, 1);
});

test("resume reuses a live idle child without launching or reading its session", async (t) => {
  const h = setup(t);
  const c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.children.get(child.id).finish(child.turn.commandId);
  await c.status();
  h.deps.recoverChild = async () => {
    throw new Error("Unexpected offline read");
  };
  await c.resume({ id: child.id, message: "Next task" });
  assert.equal(h.launches.length, 1);
  assert.equal(h.children.get(child.id).commands.at(-1).method, "followUp");
});

for (const condition of [
  "unknown liveness",
  "unreadable session",
  "narrower tools",
  "removed guards",
])
  test(`resume refuses ${condition} without launching`, async (t) => {
    const h = setup(t);
    nativeRecovery(h);
    const c = h.make();
    await c.start(h.ctx);
    const child = await spawn(c);
    h.children.get(child.id).finish(child.turn.commandId);
    await c.status();
    await c.stop(child.id);
    if (condition === "unknown liveness")
      h.deps.rex.inspect = async () => "unknown";
    if (condition === "unreadable session")
      h.deps.recoverChild = async () => {
        throw new Error("No saved session");
      };
    if (condition === "narrower tools") h.profile.tools = ["grep"];
    if (condition === "removed guards") h.profile.extensions = [];
    await assert.rejects(c.resume({ id: child.id, message: "New task" }));
    assert.equal(h.launches.length, 1);
  });

test("resume retains saved restrictions and loads newly configured guards", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.children.get(child.id).finish(child.turn.commandId);
  await c.status();
  await c.stop(child.id);
  h.profile.tools.push("bash");
  h.profile.extensions.push("extra-guard.ts");
  h.profile.systemPrompt = "Changed role prompt";
  await c.resume({ id: child.id, message: "New task" });
  const launch = h.launches.at(-1);
  assert.deepEqual(launch.profile.tools, ["read", "grep"]);
  assert.equal(launch.profile.systemPrompt, "Read only");
  assert.deepEqual(launch.profile.extensions, ["guard.ts", "extra-guard.ts"]);
});

test("a live child cannot switch native files behind the saved identity", async (t) => {
  const h = setup(t);
  const c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  const server = h.children.get(child.id);
  server.finish(child.turn.commandId);
  await c.status();
  server.state.sessionFile = "/other/session.jsonl";
  await assert.rejects(
    c.resume({ id: child.id, message: "New task" }),
    /configuration mismatch/,
  );
  assert.equal(server.commands.length, 1);
});

test("named spawns retain readable pane labels across parent reload", async (t) => {
  const h = setup(t),
    c = h.make();
  let label;
  const launch = h.deps.rex.launch;
  h.deps.rex.launch = async (input) => {
    label = input.label;
    return launch(input);
  };
  await c.start(h.ctx);
  const child = await spawn(c, { name: "Inspect auth flow" });
  assert.equal(child.name, "Inspect auth flow");
  assert.equal(label, `${child.name} · ${child.id}`);
  h.children.get(child.id).finish(child.turn.commandId);
  await c.status();
  assert.equal(h.messages[0].message.details.name, child.name);
  c.close();
  const next = h.make();
  await next.start(h.ctx);
  assert.equal((await next.status(child.id)).name, child.name);
});

test("default pane names use a sanitized task summary", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c, { task: "Inspect\n auth\u001b flow" });
  assert.equal(child.name, "Inspect auth flow");
});

test("default spawn copies the parent and preserves the snapshot on resume", async (t) => {
  const h = setup(t);
  h.deps.copyDefaults = {
    name: "self",
    description: "Copy",
    systemPrompt: "Personal instructions",
    tools: ["read", "bash", "edit"],
    extensions: ["guard.ts"],
    skills: true,
  };
  nativeRecovery(h);
  const c = h.make();
  await c.start(h.ctx);
  const child = await c.spawn(
    { task: "Inspect files" },
    {
      model: "parent/current",
      thinking: "low",
      tools: ["read", "agent_spawn", "mcp_example"],
    },
  );
  const initial = h.launches[0];
  assert.equal(child.profile, "self");
  assert.deepEqual(initial.options, {
    model: "parent/current",
    thinking: "low",
  });
  assert.deepEqual(initial.bootstrap.tools, ["read"]);
  assert.equal(initial.bootstrap.systemPrompt, "Personal instructions");
  assert.deepEqual(initial.profile.extensions, ["guard.ts"]);
  assert.equal(h.children.get(child.id).commands.length, 1);
  await c.stop(child.id);
  c.close();
  h.deps.copyDefaults.systemPrompt = "New instructions";
  const next = h.make();
  await next.start(h.ctx);
  await next.resume({ id: child.id, message: "Continue" });
  const resumed = h.launches.at(-1);
  assert.deepEqual(resumed.bootstrap.tools, initial.bootstrap.tools);
  assert.equal(resumed.bootstrap.systemPrompt, initial.bootstrap.systemPrompt);
  assert.equal(resumed.options.model, initial.options.model);
  assert.equal(resumed.options.thinking, initial.options.thinking);
});

test("copy overrides model and thinking without re-enabling tools", async (t) => {
  const h = setup(t);
  h.deps.copyDefaults = { ...h.profile, name: "self" };
  const c = h.make();
  await c.start(h.ctx);
  await c.spawn(
    { task: "Answer from context", model: "other/model", thinking: "off" },
    {
      thinking: "low",
      tools: ["agent_spawn"],
    },
  );
  assert.deepEqual(h.launches[0].options, {
    model: "other/model",
    thinking: "off",
  });
  assert.deepEqual(h.launches[0].bootstrap.tools, []);
});

test("spawn returns acceptance, not completion, with role and model snapshot", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c);
  assert.equal(result.state, "busy");
  assert.equal(result.turn.accepted, true);
  assert.ok(result.turn.turnId);
  assert.equal(result.model, "provider/model");
  assert.deepEqual(result.tools, ["read", "grep"]);
  assert.match(result.sessionFile, /\.jsonl$/);
  assert.equal(h.children.get(result.id).commands[0].method, "prompt");
  assert.deepEqual(h.launches[0].options, {
    model: "provider/model",
    thinking: "high",
  });
  assert.equal(h.messages.length, 0);
  assert.ok(!JSON.stringify(result).includes(h.launches[0].bootstrap.token));
  assert.ok(
    !JSON.stringify(result).includes(h.launches[0].bootstrap.socketPath),
  );
  assert.equal(h.entries.at(-1).customType, ENTRY);
});

test("uncertain task outcomes notify the parent without replaying work", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  Object.assign(child.state.turns[0], {
    status: "unknown",
    error: "Prompt start unconfirmed",
  });
  child.state.busy = false;
  child.emit();
  await c.status();
  assert.equal(h.messages.length, 1);
  assert.equal(h.messages[0].message.details.status, "unknown");
  assert.equal(child.commands.length, 1);
});

test("known terminal turns wake idle parent once after durable pending receipt", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c);
  const sendMessage = h.deps.pi.sendMessage;
  h.deps.pi.sendMessage = (message, delivery) => {
    assert.equal(h.entries.at(-1).data.turns[0].delivery, "pending");
    sendMessage(message, delivery);
  };
  h.children.get(result.id).finish(result.turn.commandId, "Found files");
  await c.status();
  assert.equal(h.messages.length, 1);
  assert.deepEqual(h.messages[0].delivery, {
    triggerTurn: true,
    deliverAs: "followUp",
  });
  assert.equal(h.messages[0].message.customType, "rex-agent-completed");
  assert.match(h.messages[0].message.content, /Found files/);
  assert.match(h.messages[0].message.content, /sessions/);
  assert.equal((await c.status(result.id)).turns[0].delivery, "delivered");
  h.children.get(result.id).emit();
  await c.status();
  assert.equal(h.messages.length, 1);
});

test("reload reconnects native outcomes without replay and waits for idle input", async (t) => {
  const h = setup(t),
    first = h.make();
  await first.start(h.ctx);
  const result = await spawn(first),
    child = h.children.get(result.id);
  first.close();
  assert.equal(h.panes.size, 1);
  assert.equal(child.listeners.size, 0);
  child.finish(result.turn.commandId, "Recovered result");
  h.typing("unfinished prompt");
  const next = h.make();
  await next.start(h.ctx);
  assert.equal((await next.status(result.id)).state, "ready");
  assert.equal(h.messages.length, 0);
  h.typing("");
  h.pending(true);
  await reconcile(h, next);
  assert.equal(h.messages.length, 0);
  h.pending(false);
  h.idle(false);
  await reconcile(h, next);
  assert.equal(h.messages.length, 0);
  h.idle(true);
  await reconcile(h, next);
  assert.equal(h.messages.length, 1);
  assert.equal(child.commands.length, 1);
  assert.equal(h.launches.length, 1);
  assert.equal(h.rexListeners.size, 1);
  next.close();
  assert.equal(h.rexListeners.size, 0);
});

test("only four busy or uncertain children count; completed ready panes remain reusable", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const results = await Promise.all(Array.from({ length: 4 }, () => spawn(c)));
  await assert.rejects(spawn(c), /concurren/i);
  h.children.get(results[0].id).finish(results[0].turn.commandId);
  await c.status();
  assert.equal((await spawn(c)).state, "busy");
  assert.equal(h.panes.size, 5);
});

test("steer requires an active child; followUp has a durable distinct turn receipt", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  assert.equal(
    (await c.send({ id: result.id, mode: "steer", message: "Focus" })).turn
      .accepted,
    true,
  );
  child.finish(result.turn.commandId);
  await c.status();
  await assert.rejects(
    c.send({ id: result.id, mode: "steer", message: "Late" }),
    /active/i,
  );
  c.settled();
  const follow = await c.send({
    id: result.id,
    mode: "followUp",
    message: "Inspect more",
  });
  assert.equal(follow.turn.accepted, true);
  assert.notEqual(follow.turn.commandId, result.turn.commandId);
  assert.equal(follow.state, "busy");
  assert.equal(child.commands.at(-1).method, "followUp");
  child.finish(follow.turn.commandId, "More files");
  await c.status();
  assert.equal(h.messages.length, 2);
});

test("failed startup closes only verified launch pane and preserves failure record", async (t) => {
  const h = setup(t),
    c = h.make();
  h.deps.connectChild = async () => {
    throw new Error("not ready");
  };
  await c.start(h.ctx);
  await assert.rejects(spawn(c), /not ready/);
  const [result] = await c.status();
  assert.equal(result.state, "stopped");
  assert.equal(h.panes.size, 0);
  assert.equal(h.entries.at(-1).data.identity.childId, result.id);
});

test("stop aborts then closes owned pane; close failure stays unknown and retryable", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  await c.reveal(result.id);
  const close = h.deps.rex.close;
  h.deps.rex.close = async () => {
    throw new Error("Rex unavailable");
  };
  await assert.rejects(c.stop(result.id), /Rex unavailable/);
  assert.equal(child.commands.at(-1).method, "abort");
  assert.equal((await c.status(result.id)).state, "unknown");
  assert.equal(h.panes.size, 1);
  h.deps.rex.close = close;
  assert.equal((await c.stop(result.id)).state, "stopped");
  assert.equal(h.panes.size, 0);
  assert.equal(child.listeners.size, 0);
});

test("abandoned branch and foreign session cannot deliver or control a child", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  h.select([{ id: "other-origin", type: "message" }]);
  child.finish(result.turn.commandId);
  await reconcile(h, c);
  assert.equal(h.messages.length, 0);
  assert.deepEqual(await c.status(), []);
  await assert.rejects(
    c.send({ id: result.id, message: "Wrong branch", mode: "followUp" }),
    /Unknown child/,
  );
  const fork = h.make();
  await fork.start(h.ctx);
  assert.deepEqual(await fork.status(), []);
  h.select(h.entries);
  h.session("foreign-session");
  child.emit();
  await reconcile(h, c);
  assert.equal(h.messages.length, 0);
  assert.deepEqual(await c.status(), []);
  h.session("parent-pi");
  await reconcile(h, c);
  assert.equal(h.messages.length, 1);
});

test("uncertain completion delivery is visible and never resent after reload", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  let attempts = 0;
  h.deps.pi.sendMessage = () => {
    attempts++;
    throw new Error("unknown delivery");
  };
  child.finish(result.turn.commandId);
  await c.status();
  assert.equal((await c.status(result.id)).turns[0].delivery, "pending");
  c.close();
  const next = h.make();
  await next.start(h.ctx);
  await reconcile(h, next);
  assert.equal((await next.status(result.id)).turns[0].delivery, "pending");
  assert.equal(attempts, 1);
  assert.equal(child.commands.length, 1);
});

test("lost IPC acceptance keeps launch identity and never replays initial task", async (t) => {
  const h = setup(t),
    c = h.make(),
    connect = h.deps.connectChild;
  h.deps.connectChild = async (input) => {
    const client = await connect(input),
      command = client.command;
    client.command = async (...args) => {
      await command(...args);
      throw new Error("receipt lost");
    };
    return client;
  };
  await c.start(h.ctx);
  await assert.rejects(spawn(c), /receipt lost/);
  const [result] = await c.status(),
    child = h.children.get(result.id);
  assert.equal(result.state, "unknown");
  assert.equal(h.panes.size, 1);
  assert.equal(child.commands.length, 1);
  c.close();
  h.deps.connectChild = connect;
  const next = h.make();
  await next.start(h.ctx);
  assert.equal((await next.status(result.id)).state, "busy");
  child.finish(child.commands[0].id, "Executed once");
  await next.status();
  assert.equal(h.messages.length, 1);
  assert.equal(child.commands.length, 1);
  assert.equal(h.launches.length, 1);
});

test("uncertain Rex launch reconciles its unique identity without retrying the task", async (t) => {
  const h = setup(t, { maxConcurrent: 1 }),
    c = h.make(),
    launch = h.deps.rex.launch;
  h.deps.rex.launch = async (input) => {
    await launch(input);
    throw new Error("launch receipt lost");
  };
  await c.start(h.ctx);
  await assert.rejects(spawn(c), /receipt lost/);
  const [uncertain] = await c.status();
  assert.equal(uncertain.state, "unknown");
  await assert.rejects(spawn(c), /concurren/i);
  await reconcile(h, c);
  assert.equal((await c.status(uncertain.id)).state, "ready");
  assert.equal(h.children.get(uncertain.id).commands.length, 0);
  assert.equal(h.launches.length, 1);
});

test("interactive child turns never wake parent or appear as owned task outcomes", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  child.state.turns.push({
    id: "interactive",
    commandId: "not-parent-command",
    status: "completed",
    result: "Private prompt",
  });
  child.emit();
  await c.status();
  assert.equal(h.messages.length, 0);
  assert.equal((await c.status(result.id)).turns.length, 1);
});

test("profiles reject unknown roles, empty tasks, invalid cwd and ambiguous models before launch", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  for (const input of [
    { profile: "missing" },
    { task: " " },
    { cwd: "relative" },
    { cwd: "/does-not-exist/pi-rex" },
    { cwd: import.meta.filename },
    { model: "unqualified" },
  ])
    await assert.rejects(spawn(c, input));
  assert.equal(h.panes.size, 0);
  assert.equal(h.entries.length, 1);
  const result = await spawn(c, { model: "other/model-v2", thinking: "low" });
  assert.equal(result.model, "other/model-v2");
  assert.equal(result.thinking, "low");
  h.profile.tools.push("bash");
  assert.deepEqual((await c.status(result.id)).tools, ["read", "grep"]);
});

for (const [field, value] of [
  ["childId", "foreign"],
  ["childSessionId", "foreign"],
  ["parentSessionId", "foreign"],
  ["model", { provider: "provider", id: "substitute" }],
  ["tools", ["read", "bash"]],
]) {
  test(`startup verifies ${field} before accepting a task`, async (t) => {
    const h = setup(t),
      c = h.make(),
      connect = h.deps.connectChild;
    h.deps.connectChild = async (input) => {
      const client = await connect(input),
        status = client.status;
      client.status = async () => ({ ...(await status()), [field]: value });
      return client;
    };
    await c.start(h.ctx);
    await assert.rejects(spawn(c), /mismatch/);
    assert.equal([...h.children.values()][0].commands.length, 0);
    assert.equal(h.panes.size, 0);
  });
}

test("late disconnection cannot overwrite a stopped record", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  const [callback] = child.listeners;
  await c.stop(result.id);
  callback({ type: "disconnected", error: "late close" });
  assert.equal((await c.status(result.id)).state, "stopped");
});

test("followUp cannot bypass the active-child limit through an idle pane", async (t) => {
  const h = setup(t, { maxConcurrent: 1 }),
    c = h.make();
  await c.start(h.ctx);
  const first = await spawn(c);
  h.children.get(first.id).finish(first.turn.commandId);
  await c.status();
  await spawn(c);
  await assert.rejects(
    c.send({ id: first.id, message: "More work", mode: "followUp" }),
    /concurren/i,
  );
});

test("each completion rechecks parent input before scheduling another wake", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const first = await spawn(c),
    second = await c.send({ id: first.id, message: "Next", mode: "followUp" });
  const child = h.children.get(first.id);
  for (const turn of child.state.turns) turn.status = "completed";
  child.state.busy = false;
  const sendMessage = h.deps.pi.sendMessage;
  h.deps.pi.sendMessage = (message, delivery) => {
    sendMessage(message, delivery);
    h.pending(true);
  };
  child.emit();
  await c.status();
  assert.equal(h.messages.length, 1);
  assert.equal(
    (await c.status(first.id)).turns.find(
      (turn) => turn.commandId === second.turn.commandId,
    ).delivery,
    undefined,
  );
});

test("superseded initialization leaves the current session connected", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  const inspect = h.deps.rex.inspect;
  let entered, release;
  const waiting = new Promise((resolve) => {
      entered = resolve;
    }),
    delayed = new Promise((resolve) => {
      release = resolve;
    });
  h.deps.rex.inspect = async () => {
    entered();
    return delayed;
  };
  const previous = c.start(h.ctx);
  await waiting;
  h.deps.rex.inspect = inspect;
  await c.start(h.ctx);
  release("alive");
  await previous;
  assert.equal((await c.status(child.id)).connection, "connected");
  assert.equal(h.rexListeners.size, 1);
  assert.equal(h.children.get(child.id).commands.length, 1);
});

test("failed initialization closes the coordinator until the next start", async (t) => {
  const h = setup(t),
    c = h.make(),
    subscribe = h.deps.rex.subscribe;
  h.deps.rex.subscribe = () => {
    throw new Error("Watch unavailable");
  };
  await assert.rejects(c.start(h.ctx), /Watch unavailable/);
  await assert.rejects(spawn(c), /Coordinator session changed/);
  assert.equal(h.launches.length, 0);
  h.deps.rex.subscribe = subscribe;
  await c.start(h.ctx);
  await spawn(c);
  assert.equal(h.launches.length, 1);
});

test("factory is inert; close fences in-flight launch and old child callbacks", async (t) => {
  const h = setup(t),
    c = h.make(),
    connect = h.deps.connectChild;
  assert.equal(h.rexListeners.size, 0);
  assert.equal(h.panes.size, 0);
  let release, entered;
  const waiting = new Promise((resolve) => {
    entered = resolve;
  });
  h.deps.connectChild = async (input) => {
    const client = await connect(input);
    h.deps.connectChild = connect;
    entered();
    await new Promise((resolve) => {
      release = resolve;
    });
    return client;
  };
  await c.start(h.ctx);
  const launching = spawn(c),
    rejected = assert.rejects(launching, /session changed/);
  await waiting;
  c.close();
  await c.start(h.ctx);
  release();
  await rejected;
  const [record] = await c.status(),
    child = h.children.get(record.id);
  assert.equal(record.state, "ready");
  assert.equal(child.commands.length, 0);
  assert.equal(h.panes.size, 1);
  const [oldCallback] = child.listeners;
  c.close();
  await c.start(h.ctx);
  oldCallback({ type: "disconnected", error: "old generation" });
  assert.equal((await c.status(record.id)).state, "ready");
});

test("optional worker thinking accepts and snapshots the child's native default", async (t) => {
  const h = setup(t),
    c = h.make(),
    connect = h.deps.connectChild;
  h.profile.thinking = undefined;
  h.deps.connectChild = async (input) => {
    const client = await connect(input);
    h.children.get(input.identity.childId).state.thinking = "off";
    return client;
  };
  await c.start(h.ctx);
  assert.equal((await spawn(c)).thinking, "off");
});

test("coordinator delivers a native child result over the real socket transport", async (t) => {
  const { registerChild } = await import("./rex-agents/child.ts");
  const { connectChild } = await import("./rex-agents/transport.ts");
  const h = setup(t),
    c = h.make(),
    launch = h.deps.rex.launch;
  const handlers = new Map(),
    nativeEntries = [],
    prompts = [];
  let childCtx,
    idle = true;
  const emit = async (name, event = {}) => {
    for (const handler of handlers.get(name) ?? [])
      await handler(event, childCtx);
  };
  h.deps.startupTimeoutMs = 500;
  h.deps.connectChild = connectChild;
  h.deps.rex.launch = async (input) => {
    const bootstrap = h.launches.at(-1).bootstrap;
    childCtx = {
      mode: "tui",
      model: { provider: "provider", id: "model" },
      sessionManager: {
        getSessionId: () => bootstrap.childSessionId,
        getSessionFile: () => "/native/child.jsonl",
        getBranch: () => nativeEntries,
      },
      isIdle: () => idle,
      hasPendingMessages: () => false,
      shutdown() {},
      abort() {
        idle = true;
      },
      ui: { notify() {} },
    };
    const pi = {
      on(name, handler) {
        handlers.set(name, [...(handlers.get(name) ?? []), handler]);
      },
      getActiveTools: () => ["read", "grep"],
      getThinkingLevel: () => "high",
      appendEntry(customType, data) {
        nativeEntries.push({ type: "custom", customType, data: clone(data) });
      },
      sendUserMessage(message) {
        prompts.push(message);
        idle = false;
      },
    };
    const old = process.env.PI_REX_AGENT;
    process.env.PI_REX_AGENT = Buffer.from(JSON.stringify(bootstrap)).toString(
      "base64url",
    );
    try {
      registerChild(pi, () => "", "/test/agent");
    } finally {
      if (old === undefined) delete process.env.PI_REX_AGENT;
      else process.env.PI_REX_AGENT = old;
    }
    await emit("session_start");
    return launch(input);
  };
  t.after(() => emit("session_shutdown"));
  await c.start(h.ctx);
  const result = await spawn(c);
  assert.equal(result.turn.accepted, true);
  assert.deepEqual(prompts, ["Inspect files"]);
  await emit("message_end", {
    message: {
      role: "assistant",
      content: [{ type: "text", text: "Native answer" }],
      stopReason: "stop",
    },
  });
  idle = true;
  await emit("agent_settled", { aborted: false });
  for (let n = 0; n < 50 && h.messages.length === 0; n++) await tick();
  assert.equal(h.messages.length, 1);
  assert.match(h.messages[0].message.content, /Native answer/);
  c.close();
  await c.start(h.ctx);
  assert.equal((await c.status(result.id)).turns[0].result, "Native answer");
  assert.equal(h.messages.length, 1);
  assert.equal(prompts.length, 1);
});

test("idle authenticated child can accept new work while historical intent stays unknown", async (t) => {
  const h = setup(t, { maxConcurrent: 1 }),
    c = h.make(),
    connect = h.deps.connectChild;
  h.deps.connectChild = async (input) => {
    const client = await connect(input);
    client.command = async () => {
      throw new Error("request may be in flight");
    };
    return client;
  };
  await c.start(h.ctx);
  await assert.rejects(spawn(c), /in flight/);
  const [record] = await c.status();
  c.close();
  h.deps.connectChild = connect;
  const next = h.make();
  await next.start(h.ctx);
  const recovered = await next.status(record.id);
  assert.equal(recovered.state, "ready");
  assert.equal(recovered.turns[0].status, "unknown");
  assert.equal(h.children.get(record.id).commands.length, 0);
  const follow = await next.send({
    id: record.id,
    mode: "followUp",
    message: "New task",
  });
  assert.equal(follow.turn.accepted, true);
  assert.equal((await next.status(record.id)).turns[0].status, "unknown");
  assert.equal(h.children.get(record.id).commands.length, 1);
  assert.equal(h.children.get(record.id).commands[0].message, "New task");
  await assert.rejects(spawn(next), /concurren/i);
});

test("status retains bounded known results after child disconnect without leaking credentials", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id),
    bootstrap = h.launches[0].bootstrap;
  child.finish(
    result.turn.commandId,
    `${bootstrap.token} ${bootstrap.socketPath} ${"x".repeat(20000)}`,
  );
  await c.status();
  for (const listener of child.listeners)
    listener({ type: "disconnected", error: bootstrap.token });
  const status = await c.status(result.id);
  assert.equal(status.connection, "disconnected");
  assert.equal(status.turns[0].result.length, 8192);
  assert.equal(status.turns[0].truncated, true);
  assert.equal(h.messages[0].message.details.truncated, true);
  assert.match(status.turns[0].result, /^\[secret\] \[socket\]/);
  assert.ok(!JSON.stringify(status).includes(bootstrap.token));
  assert.ok(!JSON.stringify(status).includes(bootstrap.socketPath));
});

test("a sibling branch sharing the prelaunch anchor cannot receive the child's result", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const sibling = [...h.entries, { id: "sibling", type: "message" }];
  const result = await spawn(c),
    child = h.children.get(result.id);
  h.select(sibling);
  child.finish(result.turn.commandId, "Only for the launching branch");
  await reconcile(h, c);
  assert.equal(h.messages.length, 0);
  assert.deepEqual(await c.status(), []);
  await assert.rejects(c.stop(result.id), /Unknown child/);
  const restored = h.make();
  await restored.start(h.ctx);
  assert.deepEqual(await restored.status(), []);
  h.select(h.entries);
  await reconcile(h, c);
  assert.equal(h.messages.length, 1);
});

for (const terminal of ["stopped", "exited"]) {
  test(`${terminal} records retain outcomes without repeated inspect or snapshots`, async (t) => {
    const h = setup(t),
      c = h.make();
    await c.start(h.ctx);
    const result = await spawn(c),
      child = h.children.get(result.id);
    child.finish(result.turn.commandId, "Retained answer");
    await c.status();
    if (terminal === "stopped") await c.stop(result.id);
    else {
      h.panes.delete(result.id);
      await reconcile(h, c);
      for (const listener of child.listeners)
        listener({ type: "disconnected", error: "exited" });
      await c.status();
    }
    let inspections = 0;
    h.deps.rex.inspect = async () => {
      inspections++;
      return "gone";
    };
    const before = h.entries.length;
    await reconcile(h, c);
    await reconcile(h, c);
    const status = await c.status(result.id);
    assert.equal(status.state, terminal);
    assert.equal(status.turns[0].result, "Retained answer");
    assert.equal(inspections, 0);
    assert.equal(h.entries.length, before);
  });
}

for (const kind of ["pane closure", "process exit"])
  test(`${kind} reports interrupted work once without replay`, async (t) => {
    const h = setup(t),
      c = h.make();
    await c.start(h.ctx);
    const child = await spawn(c);
    if (kind === "pane closure") h.panes.delete(child.id);
    else h.deps.rex.inspect = async () => "gone";
    await reconcile(h, c);
    const notices = h.messages.filter(
      (item) => item.message.customType === "rex-agent-lifecycle",
    );
    assert.equal(notices.length, 1);
    assert.deepEqual(notices[0].message.details.uncertainCommands, [
      child.turn.commandId,
    ]);
    const status = await c.status(child.id);
    assert.equal(status.state, "exited");
    assert.equal(status.turns[0].status, "unknown");
    assert.equal(status.turns[0].delivery, "delivered");
    c.settled();
    await reconcile(h, c);
    assert.equal(h.messages.length, 1);
    assert.equal(h.launches.length, 1);
    assert.equal(h.children.get(child.id).commands.length, 1);
  });

test("pane callbacks wait for an idle parent and empty editor, surviving reload", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.idle(false);
  h.panes.delete(child.id);
  await reconcile(h, c);
  assert.equal(h.messages.length, 0);
  c.close();
  const restored = h.make();
  await restored.start(h.ctx);
  assert.equal(h.messages.length, 0);
  h.idle(true);
  h.typing("draft");
  restored.settled();
  await reconcile(h, restored);
  assert.equal(h.messages.length, 0);
  h.typing("");
  restored.settled();
  await reconcile(h, restored);
  assert.equal(h.messages.length, 1);
  assert.equal(h.messages[0].message.customType, "rex-agent-lifecycle");
});

test("unconfirmed lifecycle delivery is never replayed and requires its native receipt", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.deps.pi.sendMessage = (message, delivery) =>
    h.messages.push({ message: clone(message), delivery });
  h.panes.delete(child.id);
  await reconcile(h, c);
  assert.equal(h.messages.length, 1);
  c.close();
  const restored = h.make();
  await restored.start(h.ctx);
  restored.settled();
  await reconcile(h, restored);
  assert.equal(h.messages.length, 1);
  const notice = h.messages[0].message;
  h.entries.push({
    id: "wrong-event",
    type: "custom_message",
    ...clone(notice),
    details: { ...clone(notice.details), eventId: "wrong" },
  });
  restored.settled();
  await reconcile(h, restored);
  assert.equal((await restored.status(child.id)).events[0].delivery, "pending");
  h.entries.push({
    id: "wrong-commands",
    type: "custom_message",
    ...clone(notice),
    details: { ...clone(notice.details), uncertainCommands: [] },
  });
  restored.settled();
  await reconcile(h, restored);
  assert.equal((await restored.status(child.id)).events[0].delivery, "pending");
  h.entries.push({
    id: "event-receipt",
    type: "custom_message",
    ...clone(notice),
  });
  restored.settled();
  await reconcile(h, restored);
  const status = await restored.status(child.id);
  assert.equal(status.events[0].delivery, "delivered");
  assert.equal(status.turns[0].delivery, "delivered");
  assert.equal(h.messages.length, 1);
});

test("unknown Rex liveness and explicit stop do not produce exit callbacks", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  const inspect = h.deps.rex.inspect;
  h.deps.rex.inspect = async () => "unknown";
  await reconcile(h, c);
  assert.equal(h.messages.length, 0);
  h.deps.rex.inspect = inspect;
  await c.stop(child.id);
  await reconcile(h, c);
  assert.equal(
    h.messages.filter(
      (item) => item.message.customType === "rex-agent-lifecycle",
    ).length,
    0,
  );
});

test("queued pane callbacks stay on their owning parent branch", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.idle(false);
  h.panes.delete(child.id);
  await reconcile(h, c);
  h.select([h.entries[0], { id: "sibling", type: "message" }]);
  await c.start(h.ctx);
  h.idle(true);
  c.settled();
  await reconcile(h, c);
  assert.equal(h.messages.length, 0);
  h.select(h.entries);
  await c.start(h.ctx);
  assert.equal(h.messages.length, 1);
  assert.equal(h.messages[0].message.details.id, child.id);
});

test("each resumed incarnation gets its own exit callback", async (t) => {
  const h = setup(t);
  nativeRecovery(h);
  const c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.panes.delete(child.id);
  await reconcile(h, c);
  c.settled();
  await c.status();
  const resumed = await c.resume({ id: child.id, message: "New task" });
  h.panes.delete(child.id);
  await reconcile(h, c);
  const notices = h.messages
    .filter((item) => item.message.customType === "rex-agent-lifecycle")
    .map((item) => item.message.details);
  assert.equal(notices.length, 2);
  assert.notEqual(notices[0].incarnation, notices[1].incarnation);
  assert.notEqual(notices[0].eventId, notices[1].eventId);
  assert.deepEqual(notices[0].uncertainCommands, [child.turn.commandId]);
  assert.deepEqual(notices[1].uncertainCommands, [resumed.turn.commandId]);
});

test("closing an idle child pane notifies the parent once across reconciliation and reload", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.children.get(child.id).finish(child.turn.commandId);
  await reconcile(h, c);
  c.settled();
  await c.status();
  h.panes.delete(child.id);
  await reconcile(h, c);
  const notices = () =>
    h.messages.filter(
      (item) => item.message.customType === "rex-agent-lifecycle",
    );
  assert.equal(notices().length, 1);
  assert.equal(notices()[0].message.details.id, child.id);
  assert.equal(notices()[0].message.details.event, "exited");
  assert.equal((await c.status(child.id)).turns[0].status, "completed");
  await reconcile(h, c);
  assert.equal(notices().length, 1);
  c.close();
  const restored = h.make();
  await restored.start(h.ctx);
  assert.equal(notices().length, 1);
});

test("confirmed pane exit releases a stale socket without repeated state writes", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const child = await spawn(c);
  h.panes.delete(child.id);
  await reconcile(h, c);
  assert.equal((await c.status(child.id)).state, "exited");
  const count = h.entries.length;
  await reconcile(h, c);
  assert.equal(h.entries.length, count);
  assert.equal((await c.status(child.id)).connection, "disconnected");
});

test("unchanged reconciliation errors do not append snapshots", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  await spawn(c);
  h.deps.rex.inspect = async () => {
    throw new Error("Rex unavailable");
  };
  await reconcile(h, c);
  const before = h.entries.length;
  await reconcile(h, c);
  await reconcile(h, c);
  assert.equal(h.entries.length, before);
});

for (const effective of ["high", "off"]) {
  test(`first native handshake persists clamped thinking ${effective} and rejects later drift`, async (t) => {
    const h = setup(t),
      c = h.make(),
      connect = h.deps.connectChild;
    h.deps.connectChild = async (input) => {
      const client = await connect(input);
      h.children.get(input.identity.childId).state.thinking = effective;
      return client;
    };
    await c.start(h.ctx);
    const result = await spawn(c, { thinking: "max" });
    assert.equal(result.thinking, effective);
    assert.equal(result.requestedThinking, "max");
    assert.equal(result.thinkingAdjusted, true);
    assert.equal(h.entries.at(-1).data.thinking, effective);
    c.close();
    h.deps.connectChild = connect;
    const next = h.make();
    await next.start(h.ctx);
    assert.equal((await next.status(result.id)).thinking, effective);
    h.children.get(result.id).state.thinking =
      effective === "off" ? "high" : "off";
    await reconcile(h, next);
    assert.match((await next.status(result.id)).error, /mismatch/);
    assert.equal((await next.status(result.id)).thinking, effective);
    assert.equal(h.children.get(result.id).commands.length, 1);
  });
}

test("friendly native names fit the UTF8 pane label budget", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c, { name: "🔎".repeat(40) });
  assert.equal(result.name, "🔎".repeat(16));
  assert.equal(h.launches[0].bootstrap.name, result.name);
  assert.ok(Buffer.byteLength(h.entries.at(-1).data.label) <= 128);
});

test("disconnected unknown children still consume capacity", async (t) => {
  const h = setup(t, { maxConcurrent: 1 }),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  child.state.turns = [];
  child.state.busy = false;
  child.emit();
  await c.status();
  for (const listener of child.listeners)
    listener({ type: "disconnected", error: "lost child" });
  h.deps.connectChild = async () => {
    throw new Error("offline");
  };
  await reconcile(h, c);
  const status = await c.status(result.id);
  assert.equal(status.state, "unknown");
  assert.equal(status.turns[0].status, "unknown");
  await assert.rejects(spawn(c), /concurren/i);
  assert.equal(child.commands.length, 1);
});

for (const maxConcurrent of [1, 6, 32]) {
  test(`configured capacity permits exactly ${maxConcurrent} active children`, async (t) => {
    const h = setup(t, { maxConcurrent }),
      c = h.make();
    await c.start(h.ctx);
    for (let n = 0; n < maxConcurrent; n++) await spawn(c);
    await assert.rejects(spawn(c), /concurren/i);
    assert.equal(h.panes.size, maxConcurrent);
  });
}

test("void send without a native message stays pending and is never replayed", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  h.deps.pi.sendMessage = (message, delivery) => {
    h.messages.push({ message: clone(message), delivery });
  };
  child.finish(result.turn.commandId);
  await c.status();
  assert.equal((await c.status(result.id)).turns[0].delivery, "pending");
  c.close();
  const next = h.make();
  await next.start(h.ctx);
  await reconcile(h, next);
  assert.equal((await next.status(result.id)).turns[0].delivery, "pending");
  assert.equal(h.messages.length, 1);
});

test("only matching native completion evidence on the current branch confirms delivery", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const result = await spawn(c),
    child = h.children.get(result.id);
  let sent;
  h.deps.pi.sendMessage = (message) => {
    sent = clone(message);
  };
  child.finish(result.turn.commandId);
  await c.status();
  const valid = { id: "receipt", type: "custom_message", ...sent };
  for (const invalid of [
    { ...valid, type: "custom" },
    { ...valid, type: "message" },
    { ...valid, customType: "other" },
    ...["id", "turnId", "commandId"].map((key) => ({
      ...valid,
      details: { ...sent.details, [key]: "other" },
    })),
  ]) {
    h.entries.push(invalid);
    await reconcile(h, c);
    assert.equal((await c.status(result.id)).turns[0].delivery, "pending");
  }
  const branch = [...h.entries];
  h.entries.push(valid);
  h.select(branch);
  await reconcile(h, c);
  assert.equal((await c.status(result.id)).turns[0].delivery, "pending");
  h.select(h.entries);
  h.idle(false);
  await reconcile(h, c);
  assert.equal((await c.status(result.id)).turns[0].delivery, "delivered");
});

test("one parent wake stays outstanding across children and state events until settled", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const first = await spawn(c),
    second = await spawn(c);
  h.children.get(first.id).finish(first.turn.commandId);
  h.children.get(second.id).finish(second.turn.commandId);
  await c.status();
  await reconcile(h, c);
  h.children.get(second.id).emit();
  await c.status();
  assert.equal(h.messages.length, 1);
  assert.equal((await c.status(second.id)).turns[0].delivery, undefined);
  c.settled();
  await c.status();
  assert.equal(h.messages.length, 2);
  assert.equal((await c.status(second.id)).turns[0].delivery, "delivered");
  c.settled();
  await reconcile(h, c);
  assert.equal(h.messages.length, 2);
});

test("an uncertain parent wake blocks later turns until settled without replay", async (t) => {
  const h = setup(t),
    c = h.make();
  await c.start(h.ctx);
  const first = await spawn(c);
  const second = await c.send({
    id: first.id,
    mode: "followUp",
    message: "Next",
  });
  let attempts = 0;
  h.deps.pi.sendMessage = () => {
    attempts++;
  };
  const child = h.children.get(first.id);
  for (const turn of child.state.turns) turn.status = "completed";
  child.state.busy = false;
  child.emit();
  await c.status();
  await reconcile(h, c);
  assert.equal(attempts, 1);
  let status = await c.status(first.id);
  assert.equal(status.turns[0].delivery, "pending");
  assert.equal(status.turns[1].delivery, undefined);
  c.settled();
  await c.status();
  status = await c.status(first.id);
  assert.equal(attempts, 2);
  assert.equal(status.turns[0].delivery, "pending");
  assert.equal(
    status.turns.find((turn) => turn.commandId === second.turn.commandId)
      .delivery,
    "pending",
  );
});
