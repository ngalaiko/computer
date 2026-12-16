import {
  formatSkillsForPrompt,
  getAgentDir,
  getPackageDir,
  loadProjectContextFiles,
  parseFrontmatter,
  SessionManager,
  type ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isChildProcess, registerChild } from "./child.ts";
import { createCoordinator } from "./coordinator.ts";
import { connectChild } from "./transport.ts";
import { createRecovery } from "./recovery.ts";
import {
  buildLaunchCommand,
  builtinTools,
  loadConfig,
  loadProfiles,
  resolvePiCommand,
} from "./config.ts";
import { createRex } from "./rex.ts";
import { SELF_PROFILE } from "./types.ts";

function copyDefaults(defaults: {
  instructions?: string;
  extensions: string[];
}) {
  return {
    name: SELF_PROFILE,
    description:
      "Fresh Pi with the parent's model, thinking, and active built-in tools",
    systemPrompt: [
      "You are Pi, a coding assistant. Work on the delegated task without delegating further. Report results and blockers to the parent.",
      defaults.instructions,
    ]
      .filter(Boolean)
      .join("\n\n"),
    tools: [...builtinTools],
    extensions: defaults.extensions,
    skills: true,
  };
}

async function resolveRexContext() {
  if (!process.env.REX_BLOCK) return;
  try {
    const rex = createRex();
    const parent = await rex.resolveParent();
    if (parent) return { rex, parent };
  } catch {
    // No reachable Rex pane.
  }
}

export default async function (pi: ExtensionAPI) {
  if (isChildProcess()) {
    registerChild(pi, formatSkillsForPrompt, getAgentDir());
    return;
  }
  const context = await resolveRexContext();
  if (!context) return;
  let coordinator: ReturnType<typeof createCoordinator> | undefined;
  let ready: Promise<void> = Promise.resolve();
  const initialize = async (ctx: ExtensionContext) => {
    if (!coordinator) {
      const agentDir = getAgentDir();
      const config = loadConfig(join(agentDir, "rex-agents.json"));
      const personal = loadProjectContextFiles({
        cwd: agentDir,
        agentDir,
      }).find((file) => dirname(resolve(file.path)) === resolve(agentDir));
      const guard = join(agentDir, "subagent-extensions", "command-guards.ts");
      const defaults = {
        instructions: personal?.content.trim(),
        extensions: existsSync(guard) ? [guard] : [],
      };
      const piBinary = resolvePiCommand(getPackageDir());
      coordinator = createCoordinator({
        pi,
        profiles: loadProfiles(
          join(agentDir, "subagents"),
          parseFrontmatter,
          defaults,
        ),
        copyDefaults: copyDefaults(defaults),
        rex: context.rex,
        connectChild,
        recoverChild: createRecovery((cwd, entries) =>
          SessionManager.inMemory(
            cwd,
            {},
            entries as Parameters<typeof SessionManager.inMemory>[2],
          ),
        ),
        parent: context.parent,
        maxConcurrent: config.maxConcurrent,
        launchCommand: (profile, bootstrap, options) =>
          buildLaunchCommand(profile, bootstrap, options, {
            agentDir,
            pi: piBinary,
            extension: fileURLToPath(import.meta.url),
            providerExtensions: config.providerExtensions,
          }),
      });
    }
    await coordinator.start(ctx);
  };
  pi.on("session_start", (_event, ctx) => {
    ready = initialize(ctx);
    return ready;
  });
  pi.on("session_tree", (_event, ctx) => {
    ready = initialize(ctx);
    return ready;
  });
  pi.on("agent_settled", () => coordinator?.settled());
  pi.on("session_shutdown", () => {
    coordinator?.close();
    coordinator = undefined;
  });
  const active = async () => {
    await ready;
    if (!coordinator) throw new Error("Rex delegation is not initialized");
    return coordinator;
  };
  const result = (value: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    details: value,
  });
  pi.registerTool({
    name: "agent_spawn",
    label: "Spawn Rex agent",
    description:
      "Delegate a self-contained task to a fresh native Pi in a minimized float (default) or a persistent Rex tab in this session or a dedicated Rex session. Defaults to a copy of the current model, thinking level, and active built-in tools, without conversation history, extension tools, or MCP. Use a profile name from subagents/*.md for a named role. Specify worker thinking explicitly. Results arrive automatically. No nested delegation or worktrees.",
    parameters: Type.Object({
      profile: Type.Optional(Type.String()),
      placement: Type.Optional(
        Type.Union([
          Type.Literal("float"),
          Type.Literal("tab"),
          Type.Literal("session"),
        ]),
      ),
      name: Type.Optional(
        Type.String({
          minLength: 1,
          maxLength: 128,
          description: "Short task name for the Rex pane; omit the agent type.",
        }),
      ),
      task: Type.String({ minLength: 1, maxLength: 65536 }),
      cwd: Type.Optional(Type.String()),
      model: Type.Optional(Type.String()),
      thinking: Type.Optional(Type.String()),
    }),
    executionMode: "sequential",
    execute: async (_id, params, _signal, _update, ctx) => {
      const parent =
        params.profile === undefined || params.profile === SELF_PROFILE
          ? {
              model: ctx.model && `${ctx.model.provider}/${ctx.model.id}`,
              thinking: pi.getThinkingLevel(),
              tools: pi.getActiveTools(),
            }
          : undefined;
      return result(await (await active()).spawn(params, parent));
    },
  });
  pi.registerTool({
    name: "agent_status",
    label: "Inspect Rex agents",
    description:
      "Inspect child state, lifecycle events and completed results, optionally by ID. Closed-child results recover from native Pi history. Do not poll for completion; the parent receives it automatically. Unknown means liveness or execution is unconfirmed, not failed.",
    parameters: Type.Object({ id: Type.Optional(Type.String()) }),
    executionMode: "sequential",
    execute: async (_id, params) =>
      result(await (await active()).status(params.id)),
  });
  pi.registerTool({
    name: "agent_send",
    label: "Message Rex agent",
    description:
      "Steer a running child or queue a separate follow-up task in its retained Pi conversation. Returns acceptance, not task completion. Do not retry an uncertain command automatically.",
    parameters: Type.Object({
      id: Type.String(),
      message: Type.String({ minLength: 1, maxLength: 65536 }),
      mode: Type.Union([Type.Literal("steer"), Type.Literal("followUp")]),
    }),
    executionMode: "sequential",
    execute: async (_id, params) => result(await (await active()).send(params)),
  });
  pi.registerTool({
    name: "agent_resume",
    label: "Resume Rex agent",
    description:
      "Resume a saved child conversation with an explicit new message. A stopped or exited child reopens its native Pi session in its original placement mode; a live child is reused. Never replays an interrupted or uncertain task. Preserves saved prompt, model, and tool restrictions.",
    parameters: Type.Object({
      id: Type.String(),
      message: Type.String({ minLength: 1, maxLength: 65536 }),
    }),
    executionMode: "sequential",
    execute: async (_id, params) =>
      result(await (await active()).resume(params)),
  });
  pi.registerTool({
    name: "agent_stop",
    label: "Stop Rex agent",
    description:
      "Cancel a child and close its verified Rex float, task tab or dedicated task session. Finished idle floats auto-close after ten minutes; native history remains resumable with agent_resume.",
    parameters: Type.Object({ id: Type.String() }),
    executionMode: "sequential",
    execute: async (_id, params) =>
      result(await (await active()).stop(params.id)),
  });
  pi.registerCommand("agents", {
    description: "List Rex child agents",
    handler: async (_args, ctx) => {
      const value = await (await active()).status();
      ctx.ui.notify(JSON.stringify(value, null, 2).slice(0, 12000), "info");
    },
  });
  pi.registerCommand("agent-focus", {
    description: "Restore and focus a Rex child by ID",
    handler: async (id) => {
      if (!id.trim()) throw new Error("Supply a child ID");
      await (await active()).reveal(id.trim());
    },
  });
}
