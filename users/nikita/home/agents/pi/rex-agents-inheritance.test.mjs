import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { buildLaunchCommand, loadProfiles } from "./rex-agents/config.ts";
import { registerChild } from "./rex-agents/child.ts";
import { createCoordinator } from "./rex-agents/coordinator.ts";
import { createRex } from "./rex-agents/rex.ts";
import { foldManagedBranch } from "./rex-agents/ledger.ts";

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
function launch(agentDir, extensions = profile.extensions, sessionFile) {
  return buildLaunchCommand(
    { ...profile, extensions },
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
  process.env.PI_REX_AGENT = Buffer.from(JSON.stringify(boot)).toString(
    "base64url",
  );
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
async function launches(t, { dir, cwd, agentDir }) {
  const branch = [],
    captured = [];
  let childState, savedBoot;
  const rex = createRex({
    binary: "/test/rex",
    execute: async (_binary, args) => {
      assert.equal(args[3], "do");
      assert.equal(args[args.indexOf("--args") - 1], "process_start");
      const input = JSON.parse(args[args.indexOf("--args") + 1]);
      captured.push(input);
      savedBoot = JSON.parse(
        Buffer.from(
          input.command
            .find((arg) => arg.startsWith("PI_REX_AGENT="))
            .split("=")[1],
          "base64url",
        ),
      );
      childState = {
        childId: savedBoot.childId,
        parentSessionId: savedBoot.parentSessionId,
        childSessionId: savedBoot.childSessionId,
        token: savedBoot.token,
        model: { provider: "test", id: "model" },
        tools: savedBoot.tools,
        sessionFile: join(agentDir, "saved.jsonl"),
        busy: false,
        turns: [],
      };
      return {
        stdout: JSON.stringify({
          window_id: "window",
          layer_id: "layer",
          block_ids: ["child"],
        }),
      };
    },
  });
  const profiles = new Map([[profile.name, structuredClone(profile)]]);
  const coordinator = createCoordinator({
    profiles,
    parent: { sessionId: "rex", blockId: "parent", server: "unix:///test" },
    pi: {
      appendEntry: (customType, data) =>
        branch.push({ id: randomUUID(), type: "custom", customType, data }),
      sendMessage: (message) =>
        branch.push({ id: randomUUID(), type: "custom_message", ...message }),
    },
    rex: {
      ...rex,
      subscribe: () => () => {},
      reconcile: async () => undefined,
      inspect: async () => "gone",
      close: async () => {},
    },
    launchCommand: (p, bootstrap, options) =>
      buildLaunchCommand(p, bootstrap, options, {
        agentDir,
        pi: process.execPath,
        extension: bridge,
        providerExtensions: {},
        env: {},
      }),
    connectChild: async () => ({
      get state() {
        return childState;
      },
      status: async () => childState,
      subscribe: () => () => {},
      close: () => {},
      command: async (_method, _message, commandId) => {
        const turnId = randomUUID();
        childState.turns.push({
          id: turnId,
          commandId,
          status: "completed",
          result: "done",
        });
        return { accepted: true, turnId };
      },
    }),
    recoverChild: async (record) => {
      const entries = [
        {
          type: "custom",
          customType: "rex-agents.child",
          data: {
            version: 1,
            bootstrap: savedBoot,
            model: childState.model,
          },
        },
      ];
      const pins = {
        identity: record.identity,
        model: record.model,
        tools: record.tools,
        expectedPrompt: profile.systemPrompt,
      };
      const restored = foldManagedBranch(entries, pins);
      assert.throws(
        () =>
          foldManagedBranch(entries, {
            ...pins,
            expectedPrompt: "WRONG_PROMPT",
          }),
        /mismatch/,
      );
      return { state: childState, bootstrap: restored.bootstrap };
    },
  });
  t.after(() => coordinator.close());
  const context = {
    cwd: join(dir, "parent"),
    isIdle: () => true,
    hasPendingMessages: () => false,
    ui: { getEditorText: () => "" },
    sessionManager: {
      getSessionId: () => "parent-session",
      getLeafId: () => null,
      getBranch: () => branch,
      getSessionFile: () => join(agentDir, "parent.jsonl"),
    },
  };
  await coordinator.start(context);
  const child = await coordinator.spawn({
    profile: profile.name,
    task: "test",
    cwd,
  });
  coordinator.close();
  profiles.get(profile.name).systemPrompt = "CHANGED_PROFILE_PROMPT";
  await coordinator.start(context);
  await coordinator.resume({ id: child.id, message: "resume" });
  assert.equal(captured.length, 2);
  assert.equal(
    savedBoot.systemPrompt,
    profile.systemPrompt,
    "Resume preserves saved prompt",
  );
  assert.ok(captured[1].command.includes("--session"));
  return captured;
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

test("fresh and resumed children inherit assigned workspace context without project resources", async (t) => {
  const workspace = await fixture(t);
  const { agentDir, cwd } = workspace;
  for (const { command, cwd: launchedCwd } of await launches(t, workspace)) {
    assert.equal(
      launchedCwd,
      cwd,
      "Launch uses assigned workspace, including resume",
    );
    for (const flag of [
      "--no-extensions",
      "--no-mcp",
      "--no-prompt-templates",
      "--no-approve",
    ])
      assert.ok(command.includes(flag), flag);
    const loader = new DefaultResourceLoader({
      cwd: launchedCwd,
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
        "CHANGED_PROFILE_PROMPT",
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

test("child skips only configured agent-directory context, regardless of filename", async () => {
  const agentDir = "/custom/pi-agent";
  for (const name of [
    "AGENTS.override.md",
    "AGENTS.md",
    "AGENTS.MD",
    "CLAUDE.md",
    "CLAUDE.MD",
  ]) {
    const globalPath = join(agentDir, name);
    const projectFiles = [
      { path: join("/assigned", name), content: "PROJECT_RULES" },
      { path: join(`${agentDir}-sibling`, name), content: "ANCESTOR_RULES" },
      { path: join(agentDir, "nested", name), content: "NESTED_RULES" },
    ];
    const options = normalizeBuildSystemPromptOptions({
      cwd: "/assigned",
      contextFiles: [
        { path: globalPath, content: "PERSONAL_RULES\nGLOBAL_ONLY_RULES" },
        ...projectFiles,
      ],
    });
    const result = await prompt(launch(`${agentDir}/../pi-agent/`), options);
    assert.deepEqual(options.contextFiles, projectFiles);
    for (const text of Object.values(result)) {
      assert.equal(text.split("PERSONAL_RULES").length - 1, 1);
      assert.ok(!text.includes("GLOBAL_ONLY_RULES"));
      assert.ok(!text.includes(globalPath));
      for (const { path, content } of projectFiles) {
        assert.ok(text.includes(path), path);
        assert.ok(text.includes(content), content);
      }
    }
  }
});

test("child prompt retains supplied native context", async () => {
  const options = normalizeBuildSystemPromptOptions({
    cwd: "/assigned",
    contextFiles: [
      { path: "/assigned/AGENTS.md", content: "REPOSITORY_RULES" },
    ],
  });
  const result = await prompt(launch("/agent"), options);
  assert.match(result.returned, /REPOSITORY_RULES/);
  assert.match(result.effective, /REPOSITORY_RULES/);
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
    skill("playbook", "user", true),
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
    assert.ok(!text.includes("<name>playbook</name>"));
    assert.ok(!text.includes("<name>explicit</name>"));
    assert.ok(text.includes("<name>tdd</name>"));
    assert.ok(text.includes("<name>project-skill</name>"));
    assert.ok(text.includes("<name>cli-skill</name>"));
  }
});
