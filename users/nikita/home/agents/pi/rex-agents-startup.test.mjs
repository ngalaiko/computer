import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { findExecutable } from "./rex-agents/rex.ts";

const extension = fileURLToPath(
  new URL("./rex-agents/index.ts", import.meta.url),
);
const toolNames = [
  "agent_spawn",
  "agent_status",
  "agent_send",
  "agent_resume",
  "agent_stop",
];
const block = "block:parent";
const server = "unix:///tmp/rex-test.sock";

let pi;
try {
  pi = findExecutable("pi");
} catch {
  // Native Pi is required for this test.
}

function start(t, { blockId, identityBlock = block } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "pi-rex-startup-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  symlinkSync(
    fileURLToPath(new URL("./subagents", import.meta.url)),
    join(directory, "subagents"),
  );
  writeFileSync(
    join(directory, "rex"),
    `#!/bin/sh
case " $* " in
  *' --autostart=false '*' whoami --json '*)
    printf '%s\n' '${JSON.stringify({ block_id: identityBlock, session_id: "session:verified", endpoint: server })}' ;;
  *' --server ${server} events -s session:verified '*) ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o700 },
  );
  const probe = join(directory, "probe.ts");
  const result = join(directory, "result.json");
  writeFileSync(
    probe,
    `import register from ${JSON.stringify(extension)};
import { writeFileSync } from "node:fs";
export default async function (pi) {
  let spawn;
  await register(new Proxy(pi, {
    get(target, key) {
      if (key === "registerTool") return tool => {
        if (tool.name === "agent_spawn") spawn = tool.execute;
        target.registerTool(tool);
      };
      return Reflect.get(target, key);
    },
  }));
  pi.on("session_start", async () => {
    const tools = pi.getActiveTools().filter(name => ${JSON.stringify(toolNames)}.includes(name));
    let error, copyError, namedError;
    if (spawn) {
      try { await spawn("probe", { profile: "small-worker", task: "test", cwd: "relative" }); }
      catch (failure) { namedError = failure.message; }
      try { await spawn("probe", { profile: "not-configured", task: "test" }); }
      catch (failure) { error = failure.message; }
      try { await spawn("probe", { task: "test" }, undefined, undefined, { model: undefined }); }
      catch (failure) { copyError = failure.message; }
    }
    writeFileSync(${JSON.stringify(result)}, JSON.stringify({ tools, error, copyError, namedError }));
  });
}
`,
  );
  const env = {
    ...process.env,
    PI_CODING_AGENT_DIR: directory,
    REX_BIN_DIR: directory,
  };
  for (const name of ["REX_SESSION", "REX_BLOCK", "REX_SERVER", "PI_REX_AGENT"])
    delete env[name];
  if (blockId) Object.assign(env, { REX_BLOCK: blockId, REX_SERVER: server });
  execFileSync(
    pi,
    [
      "--mode",
      "rpc",
      "--no-session",
      "--no-extensions",
      "--no-mcp",
      "--no-skills",
      "--no-context-files",
      "--no-approve",
      "-e",
      probe,
    ],
    { cwd: directory, env, encoding: "utf8", input: "", timeout: 10000 },
  );
  return JSON.parse(readFileSync(result, "utf8"));
}

test(
  "Pi can dispatch Rex delegation without REX_SESSION",
  { skip: !pi },
  (t) => {
    const result = start(t, { blockId: block });
    assert.equal(result.error, "Unknown profile");
    assert.equal(result.copyError, "Explicit provider/model is required");
    assert.equal(
      result.namedError,
      "cwd must be an existing absolute directory",
    );
    assert.deepEqual(result.tools, toolNames);
  },
);

test("Pi outside Rex does not advertise delegation", { skip: !pi }, (t) => {
  assert.deepEqual(start(t), { tools: [] });
});

test(
  "Pi does not delegate from an unverified inherited pane",
  { skip: !pi },
  (t) => {
    assert.deepEqual(
      start(t, { blockId: block, identityBlock: "block:different" }),
      { tools: [] },
    );
  },
);
