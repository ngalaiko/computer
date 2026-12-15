import { readFileSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { findExecutable } from "./rex.ts";
import type { Bootstrap, Profile } from "./types.ts";
import { BOOTSTRAP_ENV } from "./types.ts";

const builtinTools = new Set([
  "read",
  "bash",
  "edit",
  "write",
  "grep",
  "find",
  "ls",
  "powershell",
]);
const thinking = new Set([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);
export type Config = {
  version: 1;
  maxConcurrent: number;
  profiles: Record<string, Profile>;
  providerExtensions: Record<string, string[]>;
};
const paths = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.every((p) => typeof p === "string" && isAbsolute(p));

export function loadConfig(file: string): Config {
  const source = readFileSync(file, "utf8");
  if (Buffer.byteLength(source) > 1024 * 1024)
    throw new Error("Rex agent config is too large");
  const config = JSON.parse(source);
  if (
    config.version !== 1 ||
    !Number.isSafeInteger(config.maxConcurrent) ||
    config.maxConcurrent < 1 ||
    config.maxConcurrent > 32 ||
    !config.profiles ||
    typeof config.profiles !== "object" ||
    Array.isArray(config.profiles) ||
    !config.providerExtensions ||
    typeof config.providerExtensions !== "object" ||
    Array.isArray(config.providerExtensions)
  )
    throw new Error("Invalid Rex agent configuration");
  for (const [name, p] of Object.entries(config.profiles) as [
    string,
    Profile,
  ][]) {
    if (
      !p ||
      name !== p.name ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(name) ||
      typeof p.description !== "string" ||
      typeof p.model !== "string" ||
      !/^[^/\s]+\/\S+$/.test(p.model) ||
      typeof p.systemPrompt !== "string" ||
      Buffer.byteLength(p.systemPrompt) > 32768 ||
      typeof p.skills !== "boolean" ||
      !paths(p.extensions) ||
      (p.thinking !== undefined && !thinking.has(p.thinking))
    )
      throw new Error(`Invalid Rex agent profile: ${name}`);
    if (
      !Array.isArray(p.tools) ||
      !p.tools.length ||
      p.tools.some((t) => !builtinTools.has(t)) ||
      new Set(p.tools).size !== p.tools.length
    )
      throw new Error(`Invalid Rex agent tool list: ${name}`);
  }
  for (const value of Object.values(config.providerExtensions))
    if (!paths(value))
      throw new Error("Provider extensions must be absolute paths");
  return config;
}

export function resolvePiCommand(
  packageDir: string,
  env = process.env,
  runtime = process.execPath,
): string[] {
  if (env.PI_REX_AGENTS_PI_BINARY)
    return [findExecutable(env.PI_REX_AGENTS_PI_BINARY, env)];
  const manifest = JSON.parse(
    readFileSync(join(packageDir, "package.json"), "utf8"),
  );
  const entry =
    typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.pi;
  if (typeof entry !== "string" || !isAbsolute(runtime))
    throw new Error("Cannot locate the running Pi installation");
  const path = resolve(packageDir, entry);
  if (!statSync(path).isFile()) throw new Error("Pi entrypoint is not a file");
  return [runtime, path];
}

export function buildLaunchCommand(
  profile: Profile,
  bootstrap: Bootstrap,
  options: { model: string; thinking?: string; sessionFile?: string },
  runtime: {
    agentDir: string;
    pi: string | string[];
    extension: string;
    providerExtensions: Record<string, string[]>;
    env?: NodeJS.ProcessEnv;
  },
): string[] {
  if (
    !(Array.isArray(runtime.pi)
      ? runtime.pi.length > 0 && runtime.pi.every(isAbsolute)
      : isAbsolute(runtime.pi)) ||
    !isAbsolute(runtime.agentDir) ||
    !isAbsolute(runtime.extension)
  )
    throw new Error("Native Pi launch paths must be absolute");
  const slash = options.model.indexOf("/");
  const provider = options.model.slice(0, slash),
    model = options.model.slice(slash + 1);
  if (
    slash < 1 ||
    !model ||
    /\s/.test(options.model) ||
    options.model.includes("\0")
  )
    throw new Error("Model must be provider/model");
  if (options.thinking !== undefined && !thinking.has(options.thinking))
    throw new Error("Invalid thinking level");
  if (options.sessionFile !== undefined && !isAbsolute(options.sessionFile))
    throw new Error("Saved Pi session path must be absolute");
  const encoded = Buffer.from(JSON.stringify(bootstrap)).toString("base64url");
  if (encoded.length > 65536)
    throw new Error("Rex agent bootstrap is too large");
  const extensions = [
    ...new Set([
      // Prompt policies run before the bridge renders its forced prompt.
      ...profile.extensions,
      runtime.extension,
      ...(runtime.providerExtensions[provider] ?? []),
    ]),
  ];
  const path = (runtime.env ?? process.env).PATH;
  return [
    "/usr/bin/env",
    ...(path === undefined ? [] : [`PATH=${path}`]),
    `${BOOTSTRAP_ENV}=${encoded}`,
    `PI_CODING_AGENT_DIR=${runtime.agentDir}`,
    ...(Array.isArray(runtime.pi) ? runtime.pi : [runtime.pi]),
    "--no-extensions",
    "--no-mcp",
    "--no-prompt-templates",
    "--no-approve",
    "--session-dir",
    join(runtime.agentDir, "sessions", "rex-agents"),
    ...(options.sessionFile
      ? ["--session", options.sessionFile]
      : ["--session-id", bootstrap.childSessionId]),
    "--provider",
    provider,
    "--model",
    model,
    "--tools",
    profile.tools.join(","),
    "--name",
    bootstrap.name ?? `Agent ${bootstrap.childId.slice(0, 8)}`,
    ...(options.thinking ? ["--thinking", options.thinking] : []),
    ...(!profile.skills ? ["--no-skills"] : []),
    ...extensions.flatMap((path) => ["-e", path]),
  ];
}
