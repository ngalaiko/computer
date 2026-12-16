import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { createRex } from "./rex-agents/rex.ts";
const parent = {
  sessionId: "session:parent",
  blockId: "block:parent",
  server: "unix:///tmp/rex.sock",
};
const pane = {
  sessionId: parent.sessionId,
  blockId: "block:child",
  windowId: "window:parent",
  layerId: "layer:child",
  server: parent.server,
  label: "rex-agent-child",
};

test("launch targets the parent block without shell interpolation", async () => {
  let invocation;
  const rex = createRex({
    binary: "/bin/rex",
    execute: async (_file, args) => {
      invocation = args;
      return {
        stdout: JSON.stringify({
          window_id: pane.windowId,
          layer_id: pane.layerId,
          block_ids: [pane.blockId],
        }),
      };
    },
  });
  assert.deepEqual(
    await rex.launch({
      parent,
      childId: "child",
      label: "Inspect auth flow · child",
      command: ["/bin/pi", "a b", "$(touch nope)"],
      cwd: "/tmp/a b",
    }),
    { ...pane, label: "Inspect auth flow · child" },
  );
  const input = JSON.parse(invocation.at(-1));
  assert.deepEqual(input.command, ["/bin/pi", "a b", "$(touch nope)"]);
  assert.equal(input.owner_id, "child");
  assert.equal(input.label, "Inspect auth flow · child");
  assert.equal(invocation[invocation.indexOf("-b") + 1], parent.blockId);
  assert.ok(invocation.includes("process_start"));
  assert.ok(invocation.includes("--autostart=false"));
  assert.ok(invocation.includes(parent.server));
});

test("remote endpoints cannot launch local IPC children", async () => {
  const rex = createRex({
    binary: "/bin/rex",
    execute: async () => {
      throw new Error("must not launch");
    },
  });
  await assert.rejects(
    rex.launch({
      parent: { ...parent, server: "tcp://remote:1234" },
      childId: "child",
      command: ["/bin/pi"],
      cwd: "/tmp",
    }),
    /local Unix/,
  );
});

test("failed launches never expose encoded bootstrap secrets", async () => {
  const rex = createRex({
    binary: "/bin/rex",
    execute: async (_file, args) => {
      throw Object.assign(new Error(JSON.stringify(args)), {
        stderr: "No such executable",
        code: 1,
      });
    },
  });
  await assert.rejects(
    rex.launch({
      parent,
      childId: "child",
      command: ["env", "PI_REX_AGENT=secret-encoded"],
      cwd: "/tmp",
    }),
    (error) =>
      /No such executable/.test(error.message) &&
      !error.message.includes("secret-encoded"),
  );
});

test("Rex subscriptions ignore terminal output noise and drain diagnostics", () => {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => {};
  const rex = createRex({ binary: "/bin/rex", spawn: () => child });
  let notifications = 0;
  const stop = rex.subscribe(parent, () => notifications++);
  const emit = (event) =>
    child.stdout.write(
      JSON.stringify({
        type: "session_event",
        payload: { session_id: parent.sessionId, event },
      }) + "\n",
    );
  emit({ type: "block_event", payload: { name: "title_changed" } });
  assert.equal(notifications, 0);
  emit({ type: "block_event", payload: { name: "process_changed" } });
  assert.equal(notifications, 1);
  emit({ type: "block_closed", payload: { block_id: pane.blockId } });
  assert.equal(notifications, 2);
  assert.equal(child.stderr.readableFlowing, true);
  stop();
  emit({ type: "block_closed" });
  assert.equal(notifications, 2);
});

function server() {
  let blocks = [{ block_id: pane.blockId, label: pane.label }];
  const execute = async (_file, args) => {
    const method = args[7];
    if (method === "session.view")
      return {
        stdout: JSON.stringify({
          windows: [
            {
              window_id: pane.windowId,
              layers: [{ layer_id: pane.layerId, blocks }],
            },
          ],
        }),
      };
    if (method === "block.close") {
      const input = JSON.parse(args[8]);
      assert.equal(input.block_id, pane.blockId);
      blocks = [];
      return { stdout: "{}" };
    }
    throw new Error("Unsupported method " + method);
  };
  return {
    execute,
    replace: () => {
      blocks[0].label = "user-owned";
    },
  };
}

test("close removes only the owned child pane and confirms disappearance", async () => {
  const fake = server();
  const rex = createRex({ binary: "/bin/rex", execute: fake.execute });
  await rex.close(pane);
  assert.equal(await rex.reconcile(parent, "child"), undefined);
});

test("close refuses a renamed pane", async () => {
  const fake = server();
  fake.replace();
  const rex = createRex({ binary: "/bin/rex", execute: fake.execute });
  await assert.rejects(rex.close(pane), /ownership changed/);
});

test("a missing session on a reachable server proves the old pane is gone", async () => {
  const rex = createRex({
    binary: "/bin/rex",
    execute: async (_file, args) => {
      if (args[3] === "ls") return { stdout: JSON.stringify({ sessions: [] }) };
      throw new Error("Session not found");
    },
  });
  assert.equal(await rex.inspect(pane), "gone");
  assert.equal(await rex.reconcile(parent, "child"), undefined);
  await rex.close(pane);
});

test("transport failure means unknown, not gone", async () => {
  const rex = createRex({
    binary: "/bin/rex",
    execute: async () => {
      throw new Error("Disconnected");
    },
  });
  assert.equal(await rex.inspect(pane), "unknown");
});

test(
  "task tab stays in the coordinator session and closes only its own splits",
  { skip: process.env.PI_REX_LIVE_TEST !== "1" },
  async () => {
    const rex = createRex();
    const parent = await rex.resolveParent();
    const view = () =>
      JSON.parse(
        execFileSync("rex", ["session", "inspect", parent.sessionId, "--json"]),
      );
    const before = view();
    const childId = randomUUID();
    const task = await rex.launch({
      parent,
      childId,
      tabName: "dispatch · T1",
      command: ["/bin/sleep", "60"],
      cwd: process.cwd(),
    });
    try {
      assert.equal(task.sessionId, parent.sessionId);
      assert.notEqual(task.windowId, before.active_window_id);
      assert.equal(view().active_window_id, task.windowId);
      execFileSync("rex", ["window", "rename", task.windowId, "T1 · Ready"]);
      assert.deepEqual(
        await rex.reconcile(parent, childId, task.label, "tab"),
        task,
      );
      execFileSync("rex", [
        "split",
        "-b",
        task.blockId,
        "--focus=false",
        "--",
        "/bin/sleep",
        "60",
      ]);
      execFileSync("rex", ["block", "close", task.blockId]);
    } finally {
      await rex.close(task);
    }
    assert.deepEqual(
      view().windows.map((w) => w.window_id),
      before.windows.map((w) => w.window_id),
    );
  },
);

test(
  "live dedicated Rex session owns its block across session renames",
  { skip: process.env.PI_REX_LIVE_TEST !== "1" },
  async () => {
    const rex = createRex();
    const parent = await rex.resolveParent();
    const childId = randomUUID();
    const sessionName = "dispatch · T1";
    const task = await rex.launch({
      parent,
      childId,
      sessionName,
      command: ["/bin/sleep", "60"],
      cwd: process.cwd(),
    });
    try {
      assert.notEqual(task.sessionId, parent.sessionId);
      execFileSync("rex", [
        "--server",
        parent.server,
        "session",
        "rename",
        task.sessionId,
        "dispatch · T1 · Ready",
      ]);
      assert.deepEqual(
        await rex.reconcile(parent, childId, task.label, "session"),
        task,
      );
      assert.equal(await rex.inspect(task), "alive");
      await assert.rejects(
        rex.close({ ...task, label: "different" }),
        /ownership/,
      );
      const run = (...args) =>
        execFileSync("rex", ["--server", parent.server, ...args], {
          encoding: "utf8",
        });
      run(
        "split",
        "-s",
        task.sessionId,
        "-b",
        task.blockId,
        "--focus=false",
        "--",
        "/bin/sleep",
        "60",
      );
      run("block", "close", "-s", task.sessionId, task.blockId);
      assert.equal(await rex.inspect(task), "gone");
      await assert.rejects(
        rex.close({ ...task, windowId: "unrelated" }),
        /ownership/,
      );
      await rex.close(task);
      assert.ok(
        !JSON.parse(run("ls", "--json")).sessions.some(
          (s) => s.session_id === task.sessionId,
        ),
      );
    } finally {
      await rex.close(task);
    }
    assert.equal(await rex.inspect(task), "gone");
  },
);

test(
  "live Rex launch is minimized in the parent tab and preserves focus",
  { skip: process.env.PI_REX_LIVE_TEST !== "1" },
  async () => {
    const env = { ...process.env };
    delete env.REX_SESSION;
    delete env.REX_SERVER;
    const rex = createRex({ env });
    const live = await rex.resolveParent();
    assert.ok(live);
    assert.equal(live.blockId, env.REX_BLOCK);
    const inspect = () =>
      JSON.parse(
        execFileSync(
          "rex",
          [
            "--autostart=false",
            "--server",
            live.server,
            "session",
            "inspect",
            live.sessionId,
            "--json",
          ],
          { encoding: "utf8" },
        ),
      );
    const before = inspect();
    const anchor = before.windows.find((w) =>
      w.layers.some((l) => l.blocks.some((b) => b.block_id === live.blockId)),
    );
    let created, duplicate;
    const childId = randomUUID();
    try {
      created = await rex.launch({
        parent: live,
        childId,
        command: ["/bin/cat"],
        cwd: process.cwd(),
      });
      const after = inspect();
      const window = after.windows.find(
        (w) => w.window_id === anchor.window_id,
      );
      assert.equal(after.windows.length, before.windows.length);
      assert.equal(created.windowId, anchor.window_id);
      assert.equal(after.active_window_id, before.active_window_id);
      assert.equal(window.focused_block_id, anchor.focused_block_id);
      const layer = window.layers.find((l) => l.layer_id === created.layerId);
      assert.equal(layer.kind, "floating");
      assert.equal(layer.state, "minimized");
      assert.equal(await rex.inspect(created), "alive");
      const placementId = randomUUID();
      await assert.rejects(async () => {
        duplicate = await rex.launch({
          parent: live,
          childId,
          placementId,
          label: `Duplicate task · ${childId}/${placementId}`,
          command: ["/bin/cat"],
          cwd: process.cwd(),
        });
      }, /already exists/);
    } finally {
      if (duplicate) await rex.close(duplicate);
      if (created) await rex.close(created);
    }
    assert.equal(await rex.inspect(created), "gone");
    const absent = { ...created, sessionId: randomUUID() };
    assert.equal(await rex.inspect(absent), "gone");
    assert.equal(await rex.reconcile(absent, randomUUID()), undefined);
    await rex.close(absent);
  },
);
