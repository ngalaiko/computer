import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { lstat, readFile, writeFile, unlink } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { registerChild } from "./rex-agents/child.ts";
import { connectChild } from "./rex-agents/transport.ts";

const skillCatalog = "\n\nInjected skills catalog.";
const formatSkills = () => skillCatalog;

const identity = () => ({
  childId: randomUUID(),
  parentSessionId: "parent",
  childSessionId: randomUUID(),
  token: randomUUID(),
});
const sleep = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read, check) {
  for (let n = 0; n < 100; n++) {
    const value = await read();
    if (check(value)) return value;
    await sleep();
  }
  assert.fail("condition did not become true");
}
function fake({
  id = identity(),
  entries = [],
  mode = "tui",
  tools = ["read"],
  model = { provider: "test", id: "model" },
} = {}) {
  const handlers = new Map();
  let idle = true,
    editor = "";
  const sent = [],
    shutdowns = [];
  const ctx = {
    mode,
    model,
    sessionManager: {
      getSessionId: () => id.childSessionId,
      getSessionFile: () => "/native/session.jsonl",
      getBranch: () => structuredClone(entries),
    },
    isIdle: () => idle,
    hasPendingMessages: () => false,
    abort: () => {
      idle = true;
    },
    shutdown: () => shutdowns.push(true),
    ui: { notify() {}, getEditorText: () => editor },
  };
  const pi = {
    on(name, fn) {
      handlers.set(name, [...(handlers.get(name) ?? []), fn]);
    },
    getActiveTools: () => [...tools],
    getThinkingLevel: () => "off",
    appendEntry(customType, data) {
      entries.push({ type: "custom", customType, data: structuredClone(data) });
    },
    sendUserMessage(message, options) {
      sent.push({ message, options });
      idle = false;
    },
  };
  async function emit(name, event = {}) {
    let result;
    for (const fn of handlers.get(name) ?? [])
      result = (await fn({ type: name, ...event }, ctx)) ?? result;
    return result;
  }
  return {
    pi,
    ctx,
    emit,
    sent,
    shutdowns,
    typing: (text) => {
      editor = text;
    },
    entries,
    id,
    setIdle(value) {
      idle = value;
    },
  };
}
async function child(t, options = {}) {
  const h = fake(options);
  const socketPath = options.socketPath ?? `/tmp/pi-rex-${randomUUID()}.sock`;
  process.env.PI_REX_AGENT = Buffer.from(
    JSON.stringify({
      ...(options.flat ? h.id : { identity: h.id }),
      placement: options.placement,
      socketPath,
      systemPrompt: "Only the delegated task.",
      tools: options.allowedTools ?? ["read"],
    }),
  ).toString("base64url");
  let inheritedBootstrap;
  try {
    registerChild(h.pi, options.formatter ?? formatSkills, "/test/agent");
    inheritedBootstrap = process.env.PI_REX_AGENT;
  } finally {
    delete process.env.PI_REX_AGENT;
  }
  await h.emit("session_start");
  t.after(() => h.emit("session_shutdown"));
  return {
    ...h,
    socketPath,
    inheritedBootstrap,
    connect: (extra = {}) =>
      connectChild({ socketPath, identity: h.id, timeoutMs: 300, ...extra }),
  };
}

async function finishTask(h) {
  await settle(h);
  await new Promise(setImmediate);
}

test("dedicated sessions stay available after the float timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const h = await child(t, { placement: "session" });
  const client = await h.connect();
  t.after(() => client.close());
  await client.command("prompt", "First", "first");
  await h.emit("agent_start");
  await finishTask(h);
  t.mock.timers.tick(1200000);
  assert.equal(h.shutdowns.length, 0);
  assert.ok((await client.command("followUp", "Next", "next")).accepted);
});

test("new work cancels idle expiry and gets ten minutes after settling", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const h = await child(t),
    client = await h.connect();
  t.after(() => client.close());
  await client.command("prompt", "First", "first");
  await h.emit("agent_start");
  await finishTask(h);
  t.mock.timers.tick(599000);
  await client.command("followUp", "Next", "next");
  await h.emit("agent_start");
  t.mock.timers.tick(1200000);
  assert.equal(h.shutdowns.length, 0);
  await finishTask(h);
  t.mock.timers.tick(599999);
  assert.equal(h.shutdowns.length, 0);
  t.mock.timers.tick(1);
  assert.equal(h.shutdowns.length, 1);
});

test("idle deadline survives a child extension reload", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const first = await child(t),
    client = await first.connect();
  await client.command("prompt", "Task", "task");
  await first.emit("agent_start");
  await finishTask(first);
  t.mock.timers.tick(540000);
  client.close();
  await first.emit("session_shutdown");
  const next = await child(t, {
    id: first.id,
    socketPath: first.socketPath,
    entries: first.entries,
  });
  t.mock.timers.tick(59999);
  assert.equal(next.shutdowns.length, 0);
  t.mock.timers.tick(1);
  assert.equal(next.shutdowns.length, 1);
});

test("an unsent editor draft defers idle shutdown", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const h = await child(t),
    client = await h.connect();
  t.after(() => client.close());
  await client.command("prompt", "Task", "task");
  await h.emit("agent_start");
  await finishTask(h);
  h.typing("draft");
  t.mock.timers.tick(600000);
  assert.equal(h.shutdowns.length, 0);
  h.typing("");
  t.mock.timers.tick(599999);
  assert.equal(h.shutdowns.length, 0);
  t.mock.timers.tick(1);
  assert.equal(h.shutdowns.length, 1);
});

const sessionModule = process.env.PI_REX_SESSION_MODULE;
test(
  "native skills formatting supports bash and excludes manual-only skills",
  { skip: !sessionModule },
  async (t) => {
    const moduleURL = sessionModule.startsWith("file:")
      ? sessionModule
      : pathToFileURL(resolve(sessionModule)).href;
    const { formatSkillsForPrompt } = await import(
      new URL("../index.js", moduleURL).href
    );
    const h = await child(t, {
      tools: ["bash"],
      allowedTools: ["bash"],
      formatter: formatSkillsForPrompt,
    });
    const result = await h.emit("before_agent_start", {
      systemPromptOptions: {
        contextFiles: [],
        skills: [
          {
            name: "shell & files",
            description: "Read <files>",
            filePath: "/skills/shell/SKILL.md",
            disableModelInvocation: false,
          },
          {
            name: "private-skill",
            description: "Manual only",
            filePath: "/skills/private/SKILL.md",
            disableModelInvocation: true,
          },
        ],
      },
    });
    assert.match(result.systemPrompt, /Use bash to load/);
    assert.doesNotMatch(result.systemPrompt, /Use the read tool/);
    assert.match(result.systemPrompt, /<name>shell &amp; files<\/name>/);
    assert.match(result.systemPrompt, /Read &lt;files&gt;/);
    assert.doesNotMatch(result.systemPrompt, /private-skill/);
  },
);

test("bootstrap secrets leave the environment while child reload keeps its identity", async (t) => {
  const h = await child(t);
  assert.equal(h.inheritedBootstrap, undefined);
  await h.emit("session_shutdown");
  const next = fake({ id: h.id, entries: h.entries });
  registerChild(next.pi, formatSkills, "/test/agent");
  await next.emit("session_start");
  t.after(() => next.emit("session_shutdown"));
  const client = await h.connect();
  t.after(() => client.close());
  assert.equal(client.state.childId, h.id.childId);
});

test("native child readiness uses a private socket and authenticated identity", async (t) => {
  const h = await child(t, { flat: true });
  const client = await h.connect();
  t.after(() => client.close());
  assert.equal((await lstat(h.socketPath)).mode & 0o777, 0o600);
  const state = await client.status();
  assert.equal(state.childSessionId, h.id.childSessionId);
  assert.deepEqual(state.model, { provider: "test", id: "model" });
  assert.deepEqual(state.tools, ["read"]);
  assert.equal(state.busy, false);
  assert.deepEqual(state.turns, []);
  await assert.rejects(
    h.connect({ identity: { ...h.id, token: "wrong" } }),
    /auth|closed|disconnect/i,
  );
});

async function settle(h, text = "done", extra = {}) {
  await h.emit("message_end", {
    message: {
      role: "assistant",
      content: [{ type: "text", text }],
      stopReason: "stop",
      ...extra,
    },
  });
  h.setIdle(true);
  await h.emit("agent_settled", { aborted: false });
}
test("accepted prompt completes durably only at settlement and survives reconnect", async (t) => {
  const h = await child(t);
  let client = await h.connect();
  t.after(() => client.close());
  const events = [];
  client.subscribe((e) => events.push(e));
  const receipt = await client.command("prompt", "task", "command-1");
  assert.equal(receipt.accepted, true);
  assert.ok(receipt.turnId);
  assert.equal((await client.status()).turns[0].status, "running");
  await h.emit("message_end", {
    message: {
      role: "assistant",
      content: [{ type: "text", text: "answer" }],
      stopReason: "stop",
    },
  });
  assert.equal((await client.status()).turns[0].status, "running");
  h.setIdle(true);
  await h.emit("agent_settled", { aborted: false });
  const state = await until(
    () => client.status(),
    (s) => s.turns[0].status === "completed",
  );
  assert.equal(state.turns[0].result, "answer");
  assert.equal(
    h.entries.filter((e) => e.customType === "rex-agents.turn").at(-1).data.turn
      .status,
    "completed",
  );
  client.close();
  await until(
    () => events,
    (es) => es.some((e) => e.type === "disconnected"),
  );
  client = await h.connect();
  assert.equal(client.state.turns[0].result, "answer");
  assert.deepEqual(
    await client.command("prompt", "task", "command-1"),
    receipt,
  );
  assert.equal(h.sent.length, 1);
  await assert.rejects(
    client.command("prompt", "changed", "command-1"),
    /reused|different/i,
  );
});

test("followUps stay outside Pi's queue until the preceding task settles", async (t) => {
  const h = await child(t);
  const client = await h.connect();
  t.after(() => client.close());
  await client.command("prompt", "first", "a");
  const next = await client.command("followUp", "second", "b");
  assert.equal((await client.status()).turns[1].status, "queued");
  assert.equal(h.sent.length, 1);
  await h.emit("agent_end", { messages: [] });
  assert.equal(h.sent.length, 1);
  await settle(h, "first answer");
  await until(
    () => h.sent.length,
    (n) => n === 2,
  );
  assert.equal(h.sent[1].message, "second");
  assert.equal(h.sent[1].options.deliverAs, undefined);
  await settle(h, "second answer");
  const state = await client.status();
  assert.deepEqual(
    state.turns.map((turn) => [turn.status, turn.result]),
    [
      ["completed", "first answer"],
      ["completed", "second answer"],
    ],
  );
  assert.equal(state.turns[1].id, next.turnId);
});

test("steer attaches to the active task; abort cancels queued and active tasks", async (t) => {
  const h = await child(t);
  const client = await h.connect();
  t.after(() => client.close());
  await assert.rejects(
    client.command("steer", "hint", "idle-steer"),
    /active/i,
  );
  const first = await client.command("prompt", "work", "a");
  assert.deepEqual(await client.command("steer", "hint", "s"), {
    accepted: true,
    turnId: first.turnId,
  });
  assert.equal(h.sent[1].options.deliverAs, "steer");
  await client.command("followUp", "more", "b");
  await client.command("abort", undefined, "stop");
  let state = await client.status();
  assert.deepEqual(
    state.turns.map((turn) => turn.status),
    ["running", "cancelled"],
  );
  await settle(h, "late response");
  state = await client.status();
  assert.deepEqual(
    state.turns.map((turn) => turn.status),
    ["cancelled", "cancelled"],
  );
  assert.equal(h.sent.length, 2);
});

test("reload restores the selected branch and makes interrupted tasks unknown without replay", async (t) => {
  const h = await child(t);
  let client = await h.connect();
  await client.command("prompt", "finish", "done");
  await settle(h, "saved");
  await client.command("prompt", "interrupted", "running");
  await client.command("followUp", "not sent", "queued");
  const interruptedBranch = structuredClone(h.entries);
  const storedCount = interruptedBranch.length;
  await h.emit("session_shutdown");
  client.close();
  const restored = await child(t, {
    id: h.id,
    entries: interruptedBranch,
    socketPath: h.socketPath,
  });
  client = await restored.connect();
  t.after(() => client.close());
  assert.deepEqual(
    client.state.turns.map((turn) => turn.status),
    ["completed", "unknown", "unknown"],
  );
  assert.equal(client.state.turns[0].result, "saved");
  assert.deepEqual(
    restored.entries.slice(storedCount).map((entry) => entry.data.turn.status),
    ["unknown", "unknown"],
  );
  assert.equal(restored.sent.length, 0);
  await client.command("prompt", "interrupted", "running");
  assert.equal(restored.sent.length, 0);
  await restored.emit("message_end", {
    message: {
      role: "assistant",
      content: [{ type: "text", text: "unrelated" }],
      stopReason: "stop",
    },
  });
  await restored.emit("agent_settled", { aborted: false });
  assert.equal((await client.status()).turns[0].result, "saved");
  await client.command("prompt", "new", "new");
  assert.equal(restored.sent.length, 1);
});

test("failed, aborted, empty and length-limited responses are not successful results", async (t) => {
  const h = await child(t);
  const client = await h.connect();
  t.after(() => client.close());
  for (const [id, content, extra, status, error] of [
    [
      "error",
      "",
      { stopReason: "error", errorMessage: "provider refused" },
      "failed",
      "provider refused",
    ],
    [
      "length",
      "partial",
      { stopReason: "length" },
      "failed",
      "Response length limit",
    ],
    ["empty", "", {}, "failed", "Empty assistant response"],
    ["abort", "partial", { stopReason: "aborted" }, "cancelled", undefined],
  ]) {
    await client.command("prompt", "work", id);
    await settle(h, content, extra);
    const turn = (await client.status()).turns.at(-1);
    assert.equal(turn.status, status);
    assert.equal(turn.error, error);
  }
});

test("result previews are UTF-8 bounded, flagged, and durable before notification", async (t) => {
  const h = await child(t);
  const client = await h.connect();
  t.after(() => client.close());
  await client.command("prompt", "work", "large");
  let durableAtNotification = false;
  client.subscribe((event) => {
    if (event.type === "state" && event.state.turns[0]?.status === "completed")
      durableAtNotification =
        h.entries.findLast(
          (entry) =>
            entry.customType === "rex-agents.turn" &&
            entry.data.commandId === "large",
        ).data.turn.status === "completed";
  });
  await settle(h, "😀".repeat(100000));
  const state = await client.status();
  assert.ok(Buffer.byteLength(state.turns[0].result) <= 256 * 1024);
  assert.equal(state.turns[0].truncated, true);
  assert.ok(!state.turns[0].result.includes("�"));
  assert.equal(durableAtNotification, true);
});

test("readiness refuses non-TUI, missing model, wrong tools and wrong native session", async (t) => {
  await assert.rejects(child(t, { mode: "rpc" }), /tui/i);
  await assert.rejects(child(t, { model: undefined, mode: "json" }), /tui/i);
  await assert.rejects(child(t, { model: {} }), /model/i);
  await assert.rejects(child(t, { tools: ["read", "bash"] }), /tools/i);
  const h = await child(t);
  h.ctx.model = { provider: "other", id: "model" };
  await assert.rejects(h.connect(), /closed|disconnect/i);
  h.ctx.model = { provider: "test", id: "model" };
  h.ctx.sessionManager.getSessionId = () => "wrong-session";
  await assert.rejects(h.connect(), /closed|disconnect/i);
});

test("children can use only delegated tools and cannot switch sessions", async (t) => {
  const h = await child(t);
  assert.equal((await h.emit("tool_call", { toolName: "bash" })).block, true);
  assert.equal(await h.emit("tool_call", { toolName: "read" }), undefined);
  for (const name of [
    "session_before_switch",
    "session_before_fork",
    "session_before_tree",
  ])
    assert.equal((await h.emit(name)).cancel, true);
});

async function raw(t, path) {
  const socket = createConnection(path);
  const lines = [];
  let buffer = "";
  let closed = false;
  socket.on("error", () => {});
  socket.on("close", () => {
    closed = true;
  });
  socket.setEncoding("utf8");
  socket.on("data", (data) => {
    buffer += data;
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      lines.push(JSON.parse(buffer.slice(0, end)));
      buffer = buffer.slice(end + 1);
    }
  });
  t.after(() => socket.destroy());
  await new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("error", reject);
  });
  return {
    socket,
    next: () => until(() => lines.shift(), Boolean),
    closed: () => closed,
    send: (value) => socket.write(JSON.stringify(value) + "\n"),
  };
}

test("partial frames authenticate; malformed, oversized and mismatched hellos cannot seize the child", async (t) => {
  const h = await child(t);
  for (const payload of [
    "not json\n",
    "null\n",
    '{"type":"hello"}\n',
    JSON.stringify({ type: "hello", version: 2, identity: h.id }) + "\n",
    ...["childId", "parentSessionId", "childSessionId", "token"].map(
      (key) =>
        JSON.stringify({
          type: "hello",
          version: 1,
          identity: { ...h.id, [key]: "wrong" },
        }) + "\n",
    ),
    "x".repeat(1024 * 1024 + 1),
  ]) {
    const peer = await raw(t, h.socketPath);
    peer.socket.write(payload);
    await until(peer.closed, Boolean);
  }
  const peer = await raw(t, h.socketPath);
  const hello =
    JSON.stringify({ type: "hello", version: 1, identity: h.id }) + "\n";
  peer.socket.write(hello.slice(0, 7));
  await sleep();
  peer.socket.write(hello.slice(7));
  assert.equal((await peer.next()).type, "ready");
  await assert.rejects(h.connect(), /disconnect|closed/i);
  peer.send({ type: "request", id: "raw-status", method: "status" });
  assert.equal((await peer.next()).result.childId, h.id.childId);
  peer.socket.destroy();
  await until(peer.closed, Boolean);
  const client = await h.connect();
  t.after(() => client.close());
  assert.equal(client.state.childId, h.id.childId);
});

test("shutdown removes only its socket and never unlinks a preexisting path", async (t) => {
  const path = `/tmp/pi-rex-${randomUUID()}.sock`;
  await writeFile(path, "untouched");
  t.after(() => unlink(path).catch(() => {}));
  await assert.rejects(child(t, { socketPath: path }), /EADDRINUSE|EEXIST/);
  assert.equal(await readFile(path, "utf8"), "untouched");
  const h = await child(t);
  await h.emit("session_shutdown");
  await assert.rejects(lstat(h.socketPath), { code: "ENOENT" });
  const replacement = await child(t);
  await unlink(replacement.socketPath);
  await writeFile(replacement.socketPath, "replacement");
  t.after(() => unlink(replacement.socketPath).catch(() => {}));
  await replacement.emit("session_shutdown");
  assert.equal(await readFile(replacement.socketPath, "utf8"), "replacement");
});

test("manual runs remain usable without becoming delegated outcomes", async (t) => {
  const h = await child(t);
  const client = await h.connect();
  t.after(() => client.close());
  assert.notEqual(
    (await h.emit("input", { source: "interactive", text: "manual" }))?.action,
    "handled",
  );
  await settle(h, "manual answer");
  assert.deepEqual((await client.status()).turns, []);
  await client.command("prompt", "delegated", "a");
  await h.emit("input", {
    source: "interactive",
    text: "unrelated",
    streamingBehavior: "followUp",
  });
  await settle(h, "unrelated answer");
  const turn = (await client.status()).turns[0];
  assert.equal(turn.status, "unknown");
  assert.equal(turn.result, undefined);
  await h.emit("message_end", {
    message: {
      role: "assistant",
      content: [{ type: "text", text: "late" }],
      stopReason: "stop",
    },
  });
  await h.emit("agent_settled", { aborted: false });
  assert.equal((await client.status()).turns[0].status, "unknown");
});

test("many large escaped previews do not overflow status frames", async (t) => {
  const h = await child(t);
  const client = await h.connect();
  t.after(() => client.close());
  for (let i = 0; i < 5; i++) {
    await client.command("prompt", "work", `task-${i}`);
    await settle(h, "\u0000".repeat(256 * 1024));
  }
  const state = await client.status();
  assert.equal(state.turns.length, 5);
  assert.equal(state.turns.at(-1).status, "completed");
  assert.ok(state.turns.some((turn) => turn.truncated));
});

test("connect retries startup only; parent disconnect does not abort or replay a task", async (t) => {
  const id = identity();
  const socketPath = `/tmp/pi-rex-${randomUUID()}.sock`;
  const connecting = connectChild({ socketPath, identity: id, timeoutMs: 500 });
  await sleep(40);
  const h = await child(t, { id, socketPath });
  let client = await connecting;
  const events = [];
  client.subscribe((event) => events.push(event));
  await client.command("prompt", "continue alone", "a");
  client.close();
  await until(
    () => events,
    (es) => es.some((e) => e.type === "disconnected"),
  );
  await settle(h, "finished offline");
  client = await h.connect();
  t.after(() => client.close());
  assert.equal(client.state.turns[0].result, "finished offline");
  assert.equal(h.sent.length, 1);
});

test("client bounds startup and pending requests without replaying commands", async (t) => {
  const socketPath = `/tmp/pi-rex-${randomUUID()}.sock`;
  const id = identity();
  const peers = new Set();
  const requests = [];
  let answerHello = false;
  const server = createServer((socket) => {
    peers.add(socket);
    socket.on("error", () => {});
    socket.setEncoding("utf8");
    let buffer = "";
    socket.on("data", (data) => {
      buffer += data;
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const frame = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (frame.type === "hello" && answerHello)
          socket.write(
            JSON.stringify({
              type: "ready",
              version: 1,
              state: {
                ...id,
                sessionFile: "/native",
                model: { provider: "p", id: "m" },
                tools: [],
                turns: [],
                busy: false,
              },
            }) + "\n",
          );
        else if (frame.type === "request") requests.push(frame);
      }
    });
  });
  await new Promise((resolve) => server.listen(socketPath, resolve));
  t.after(async () => {
    for (const peer of peers) peer.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  await assert.rejects(
    connectChild({ socketPath, identity: id, timeoutMs: 30 }),
    /timeout/i,
  );
  answerHello = true;
  const client = await connectChild({
    socketPath,
    identity: id,
    timeoutMs: 50,
  });
  t.after(() => client.close());
  await assert.rejects(client.command("prompt", "once", "once"), /timeout/i);
  assert.equal(requests.length, 1);
  await assert.rejects(client.command("prompt", "once", "once"), /disconnect/i);
  assert.equal(requests.length, 1);
});

test("queued work refuses changed configuration instead of dispatching under another model", async (t) => {
  const h = await child(t);
  const client = await h.connect();
  t.after(() => client.close());
  await client.command("prompt", "first", "a");
  await client.command("followUp", "second", "b");
  h.ctx.model = { provider: "test", id: "different" };
  await settle(h, "first answer");
  await sleep();
  assert.equal(h.sent.length, 1);
  h.ctx.model = { provider: "test", id: "model" };
  assert.equal((await client.status()).turns[1].status, "failed");
});

test("followUp queue rejects overflow and abort cancels pending work", async (t) => {
  const h = await child(t);
  const client = await h.connect();
  t.after(() => client.close());
  await client.command("prompt", "active", "a");
  for (let i = 0; i < 32; i++)
    await client.command("followUp", "queued", `q-${i}`);
  await assert.rejects(
    client.command("followUp", "overflow", "overflow"),
    /full/i,
  );
  assert.equal(h.sent.length, 1);
  await client.command("abort", undefined, "stop");
  await settle(h);
  assert.ok(
    (await client.status()).turns.every((turn) => turn.status === "cancelled"),
  );
});

test("silent native preflight becomes unknown without replay or late-event attribution", async (t) => {
  const h = await child(t);
  const client = await h.connect();
  t.after(() => client.close());
  let aborts = 0;
  h.ctx.abort = () => {
    aborts++;
    h.setIdle(true);
  };
  h.pi.sendUserMessage = (message) => {
    h.sent.push({ message });
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const receipt = await client.command("prompt", "silent", "silent");
  await client.command("followUp", "queued", "queued");
  t.mock.timers.tick(30_000);
  let state = await client.status();
  assert.deepEqual(
    state.turns.map((turn) => turn.status),
    ["unknown", "unknown"],
  );
  assert.match(state.turns[0].error, /start.*acknowledg|start.*timeout/i);
  assert.equal(state.busy, false);
  assert.equal(aborts, 1);
  assert.equal(h.sent.length, 1);
  assert.deepEqual(await client.command("prompt", "silent", "silent"), receipt);
  await assert.rejects(
    client.command("prompt", "another", "another"),
    /uncertain|reload/i,
  );
  await h.emit("before_agent_start", { messageType: "user", prompt: "silent" });
  await h.emit("agent_start");
  await settle(h, "late result");
  state = await client.status();
  assert.ok(
    state.turns.every(
      (turn) => turn.status === "unknown" && turn.result === undefined,
    ),
  );
  assert.equal(h.sent.length, 1);
  assert.notEqual(
    (await h.emit("input", { source: "interactive", text: "manual" }))?.action,
    "handled",
  );
  await settle(h, "manual answer");
  assert.equal((await client.status()).turns.length, 2);
});

test("reload refuses a changed role prompt", async (t) => {
  const h = await child(t);
  await h.emit("session_shutdown");
  const boot = h.entries.find(
    (entry) => entry.customType === "rex-agents.child",
  );
  boot.data.bootstrap.systemPrompt = "Other role";
  await assert.rejects(
    child(t, { id: h.id, entries: h.entries, socketPath: h.socketPath }),
    /Stored child identity or configuration mismatch/,
  );
});
