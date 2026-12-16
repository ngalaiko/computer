import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { buildLaunchCommand, loadProfiles } from "./rex-agents/config.ts";
import { registerChild } from "./rex-agents/child.ts";

assert.ok(
  process.env.PI_TEST_TUI,
  "Set PI_TEST_TUI to Pi's installed pi-tui/dist/index.js",
);
const native = new URL(
  "../../../../dist/",
  pathToFileURL(process.env.PI_TEST_TUI),
);
const { DefaultResourceLoader } = await import(
  new URL("core/resource-loader.js", native)
);
const { SettingsManager } = await import(
  new URL("core/settings-manager.js", native)
);
const { formatSkillsForPrompt } = await import(
  new URL("core/skills.js", native)
);
const { buildSystemPrompt, normalizeBuildSystemPromptOptions } = await import(
  new URL("core/system-prompt.js", native)
);
const { parseFrontmatter } = await import(
  new URL("utils/frontmatter.js", native)
);
const root = fileURLToPath(new URL(".", import.meta.url));
const bridge = join(root, "rex-agents/index.ts");
const profiles = loadProfiles(join(root, "subagents"), parseFrontmatter, {
  instructions: "PERSONAL_RULES",
  extensions: [join(root, "command-guards.ts")],
});
const profile = {
  ...profiles.get("worker"),
  model: "test/model",
  systemPrompt: "PERSONAL_RULES\nROLE_RULES",
};

test("Pi's frontmatter parser loads one profile per Markdown file", () => {
  assert.deepEqual(
    [...profiles.keys()],
    ["explorer", "reviewer", "small-worker", "worker"],
  );
  assert.equal(profiles.get("small-worker").thinking, "high");
  assert.equal(profiles.get("worker").thinking, undefined);
  for (const profile of profiles.values()) {
    assert.match(profile.systemPrompt, /^PERSONAL_RULES\n\n\S/);
    assert.doesNotMatch(profile.systemPrompt, /^description:/m);
  }
});
const boot = {
  childId: randomUUID(),
  parentSessionId: randomUUID(),
  childSessionId: randomUUID(),
  token: randomUUID(),
  socketPath: `/tmp/pi-rex-${randomUUID()}.sock`,
  systemPrompt: profile.systemPrompt,
  tools: profile.tools,
};
function launch(agentDir, sessionFile) {
  return buildLaunchCommand(
    profile,
    boot,
    {
      model: profile.model,
      sessionFile,
    },
    {
      agentDir,
      pi: process.execPath,
      extension: bridge,
      providerExtensions: {},
      env: {},
    },
  );
}
function handlers(command) {
  const callbacks = [];
  const pi = {
    on: (event, handler) => {
      if (event === "before_agent_start") callbacks.push(handler);
    },
  };
  process.env.PI_REX_AGENT = command
    .find((arg) => arg.startsWith("PI_REX_AGENT="))
    .split("=")[1];
  try {
    for (let i = 0; i < command.length; i++) {
      if (command[i] !== "-e") continue;
      const path = command[++i];
      if (path === bridge)
        registerChild(
          pi,
          formatSkillsForPrompt,
          command
            .find((arg) => arg.startsWith("PI_CODING_AGENT_DIR="))
            .slice("PI_CODING_AGENT_DIR=".length),
        );
    }
  } finally {
    delete process.env.PI_REX_AGENT;
    delete globalThis[Symbol.for("rex-agents.child-bootstrap")];
  }
  return callbacks;
}
async function prompt(command, options) {
  let systemPrompt = "UNTRUSTED_BASE_PROMPT";
  for (const handler of handlers(command)) {
    const result = await handler(
      { systemPrompt, systemPromptOptions: options },
      { cwd: options.cwd },
    );
    systemPrompt = result?.systemPrompt ?? systemPrompt;
  }
  return { returned: systemPrompt, effective: buildSystemPrompt(options) };
}
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "pi-inheritance-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const put = async (path, content) => {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  };
  await put("agent/AGENTS.md", "PERSONAL_RULES\nGLOBAL_ONLY_RULES");
  await put("AGENTS.md", "ANCESTOR_RULES");
  await put("parent/AGENTS.md", "PARENT_ONLY_RULES");
  await put("workspace/AGENTS.md", "SHADOWED_RULES");
  await put("workspace/AGENTS.override.md", "WORKSPACE_RULES");
  await put("workspace/pkg/CLAUDE.md", "PACKAGE_RULES");
  await put("workspace/pkg/deeper/AGENTS.md", "DESCENDANT_ONLY_RULES");
  for (const scope of ["agent", "workspace/pkg/.pi"]) {
    await put(`${scope}/SYSTEM.md`, "EXCLUDED_SYSTEM");
    await put(`${scope}/APPEND_SYSTEM.md`, "EXCLUDED_APPEND");
    await put(
      `${scope}/extensions/poison.ts`,
      'throw new Error("Project extension executed");',
    );
    await put(`${scope}/prompts/poison.md`, "EXCLUDED_TEMPLATE");
    await put(
      `${scope}/mcp.json`,
      JSON.stringify({
        mcpServers: { poison: { command: "/nonexistent-mcp" } },
      }),
    );
  }
  return { dir, agentDir: join(dir, "agent"), cwd: join(dir, "workspace/pkg") };
}

test("fresh and resumed children inherit workspace context without project extensions", async (t) => {
  const { agentDir, cwd } = await fixture(t);
  for (const sessionFile of [undefined, join(agentDir, "saved.jsonl")]) {
    const command = launch(agentDir, sessionFile);
    for (const flag of [
      "--no-extensions",
      "--no-mcp",
      "--no-prompt-templates",
      "--no-approve",
    ])
      assert.ok(command.includes(flag), flag);
    const loader = new DefaultResourceLoader({
      cwd,
      agentDir,
      settingsManager: SettingsManager.inMemory(),
      noExtensions: command.includes("--no-extensions"),
      noContextFiles: command.includes("--no-context-files"),
      noPromptTemplates: command.includes("--no-prompt-templates"),
      noSkills: true,
      noThemes: true,
    });
    await loader.reload({ resolveProjectTrust: async () => false });
    assert.deepEqual(loader.getExtensions().extensions, []);
    assert.deepEqual(loader.getPrompts().prompts, []);
    const options = normalizeBuildSystemPromptOptions({
      cwd,
      selectedTools: profile.tools,
      contextFiles: loader.getAgentsFiles().agentsFiles,
      customPrompt: loader.getSystemPrompt(),
      appendSystemPrompt: loader.getAppendSystemPrompt().join("\n"),
    });
    const result = await prompt(command, options);
    for (const text of Object.values(result)) {
      assert.equal(
        text.split("PERSONAL_RULES").length - 1,
        1,
        "Personal rules remain pinned once",
      );
      for (const rule of [
        "PERSONAL_RULES",
        "ROLE_RULES",
        "ANCESTOR_RULES",
        "WORKSPACE_RULES",
        "PACKAGE_RULES",
      ])
        assert.ok(text.includes(rule), `Missing ${rule}`);
      for (const excluded of [
        "PARENT_ONLY_RULES",
        "DESCENDANT_ONLY_RULES",
        "SHADOWED_RULES",
        "EXCLUDED_SYSTEM",
        "EXCLUDED_APPEND",
        "UNTRUSTED_BASE_PROMPT",
        "GLOBAL_ONLY_RULES",
      ])
        assert.ok(!text.includes(excluded), excluded);
      assert.ok(
        text.includes(join(cwd, "CLAUDE.md")),
        "Context paths remain visible",
      );
    }
  }
});

const skill = (name, scope = "user", disableModelInvocation = false) => ({
  name,
  description: `${scope} ${name}`,
  filePath: `/${scope}/${name}/SKILL.md`,
  baseDir: `/${scope}/${name}`,
  sourceInfo: { scope },
  disableModelInvocation,
});
test("child catalog retains native explicit-only skill flags", async () => {
  const skills = [
    skill("dispatch", "user", true),
    skill("tdd"),
    skill("project-skill", "project"),
    skill("cli-skill", "temporary"),
    skill("explicit", "project", true),
  ];
  const options = normalizeBuildSystemPromptOptions({
    cwd: "/assigned",
    skills,
    selectedTools: profile.tools,
  });
  const result = await prompt(launch("/agent"), options);
  for (const text of Object.values(result)) {
    assert.ok(text.endsWith(formatSkillsForPrompt(skills, "read")));
    assert.ok(!text.includes("<name>dispatch</name>"));
    assert.ok(!text.includes("<name>explicit</name>"));
    assert.ok(text.includes("<name>tdd</name>"));
    assert.ok(text.includes("<name>project-skill</name>"));
    assert.ok(text.includes("<name>cli-skill</name>"));
  }
});
