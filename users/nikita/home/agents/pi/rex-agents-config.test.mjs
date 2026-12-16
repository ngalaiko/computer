import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  loadConfig,
  loadProfiles,
  buildLaunchCommand,
  resolvePiCommand,
} from "./rex-agents/config.ts";
const profile = {
  name: "explorer",
  description: "Read-only",
  model: "openai-codex/gpt-6-luna",
  thinking: "high",
  tools: ["read", "grep", "find", "ls"],
  systemPrompt: "Keep files unchanged.",
  extensions: ["/tmp/guard.ts"],
  skills: true,
};

test("standalone Pi launches itself without the npm entrypoint", () => {
  assert.deepEqual(resolvePiCommand("/opt/pi", {}, "/opt/pi/pi"), [
    "/opt/pi/pi",
  ]);
});

test("native launches reuse the running Pi installation without a PATH entry", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rex-pi-package-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(
    join(directory, "package.json"),
    JSON.stringify({ bin: { pi: "cli.js" } }),
  );
  writeFileSync(join(directory, "cli.js"), "");
  assert.deepEqual(resolvePiCommand(directory, { PATH: "" }, "/bin/node"), [
    "/bin/node",
    join(directory, "cli.js"),
  ]);
});

test("Claude launches inherit only the parent PATH in a minimal Rex environment", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rex-claude-path-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const claude = join(directory, "claude"),
    probe = join(directory, "probe.cjs");
  writeFileSync(
    claude,
    `#!${process.execPath}\nconsole.log('CLAUDE_TEST_OK');\n`,
    { mode: 0o700 },
  );
  writeFileSync(
    probe,
    `const r=require('node:child_process').spawnSync(process.env.CLAUDE_CODE_PI_BIN||'claude',['--version'],{encoding:'utf8'});console.log(JSON.stringify({error:r.error?.code,stdout:r.stdout?.trim(),secretPresent:process.env.PARENT_SECRET!==undefined}));process.exit(r.error||r.status!==0?1:0);`,
  );
  const bootstrap = {
    childId: "child",
    childSessionId: "native",
    parentSessionId: "parent",
    token: "secret",
    socketPath: "/tmp/pi-rex-child.sock",
    systemPrompt: profile.systemPrompt,
    tools: profile.tools,
  };
  const argv = buildLaunchCommand(
    profile,
    bootstrap,
    { model: "claude-code-cli/opus" },
    {
      agentDir: directory,
      pi: [process.execPath, probe],
      extension: "/plugin/index.ts",
      providerExtensions: {},
      env: {
        PATH: directory,
        CLAUDE_CODE_PI_BIN: "/unused/claude",
        PARENT_SECRET: "must-not-be-copied",
      },
    },
  );
  const result = spawnSync(argv[0], argv.slice(1), {
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin" },
  });
  assert.equal(result.status, 0, result.stdout || result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    stdout: "CLAUDE_TEST_OK",
    secretPresent: false,
  });
});

test("Rex options are optional and do not load profiles from JSON", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rex-config-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "config.json");
  const defaults = { version: 1, maxConcurrent: 4, providerExtensions: {} };
  assert.deepEqual(loadConfig(file), defaults);
  writeFileSync(
    file,
    JSON.stringify({ ...defaults, profiles: { explorer: profile } }),
  );
  assert.deepEqual(loadConfig(file), defaults);
  writeFileSync(file, JSON.stringify({ ...defaults, maxConcurrent: 0 }));
  assert.throws(() => loadConfig(file), /Invalid Rex agent configuration/);
});

test("Markdown profiles use local instructions and validate their tool lists", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rex-profiles-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const frontmatter = {
    description: "Read",
    model: "provider/model",
    tools: ["read"],
  };
  const parse = (body) => ({ frontmatter, body });
  const defaults = {
    instructions: "Personal rules",
    extensions: ["/guard.ts"],
  };
  assert.equal(loadProfiles(join(dir, "absent"), parse, defaults).size, 0);
  writeFileSync(join(dir, "reader.md"), "Read only.");
  const reader = loadProfiles(dir, parse, defaults).get("reader");
  assert.equal(reader.systemPrompt, "Personal rules\n\nRead only.");
  assert.deepEqual(reader.extensions, ["/guard.ts"]);
  assert.deepEqual(reader.tools, ["read"]);
  frontmatter.tools = ["agent_spawn"];
  assert.throws(
    () => loadProfiles(dir, parse, defaults),
    /Invalid Rex agent tool list: reader.md/,
  );
});

test("native Pi launch preserves read-only tools and loads only selected extensions", () => {
  const bootstrap = {
    childId: "child",
    name: "Inspect auth flow",
    childSessionId: "native",
    parentSessionId: "parent",
    token: "secret",
    socketPath: "/tmp/pi-rex-child.sock",
    systemPrompt: profile.systemPrompt,
    tools: profile.tools,
  };
  const argv = buildLaunchCommand(
    profile,
    bootstrap,
    { model: profile.model, thinking: "low" },
    {
      agentDir: "/home/test/.pi/agent",
      pi: "/bin/pi",
      extension: "/plugin/index.ts",
      providerExtensions: { "openai-codex": ["/provider.ts"] },
    },
  );
  assert.equal(argv[0], "/usr/bin/env");
  assert.ok(argv.includes("/bin/pi"));
  assert.ok(argv.includes("--no-extensions"));
  assert.equal(argv[argv.indexOf("--tools") + 1], "read,grep,find,ls");
  assert.equal(argv[argv.indexOf("--thinking") + 1], "low");
  assert.ok(argv.includes("/tmp/guard.ts"));
  assert.ok(argv.includes("/provider.ts"));
  assert.ok(argv.includes("/plugin/index.ts"));
  assert.ok(!argv.includes("--no-skills"));
  assert.ok(!argv.includes("--no-context-files"));
  assert.ok(!argv.includes("--approve"));
  assert.ok(argv.includes("--no-approve"));
  assert.equal(argv[argv.indexOf("--session-id") + 1], "native");
  const resumed = buildLaunchCommand(
    profile,
    bootstrap,
    { model: profile.model, sessionFile: "/saved/native.jsonl" },
    {
      agentDir: "/home/test/.pi/agent",
      pi: "/bin/pi",
      extension: "/plugin/index.ts",
      providerExtensions: {},
    },
  );
  assert.equal(
    resumed[resumed.indexOf("--session") + 1],
    "/saved/native.jsonl",
  );
  assert.ok(!resumed.includes("--session-id"));
  const noTools = buildLaunchCommand(
    { ...profile, tools: [] },
    { ...bootstrap, tools: [] },
    { model: profile.model },
    {
      agentDir: "/home/test/.pi/agent",
      pi: "/bin/pi",
      extension: "/plugin/index.ts",
      providerExtensions: {},
    },
  );
  assert.ok(noTools.includes("--no-tools"));
  assert.ok(!noTools.includes("--tools"));
  assert.equal(argv[argv.indexOf("--name") + 1], "Inspect auth flow");
  const encoded = argv.find((arg) => arg.startsWith("PI_REX_AGENT="));
  assert.deepEqual(
    JSON.parse(Buffer.from(encoded.split("=")[1], "base64url").toString()),
    bootstrap,
  );
});
