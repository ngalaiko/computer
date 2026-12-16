import { readFileSync, readdirSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { findExecutable } from "./rex.ts";
import type { Bootstrap, Profile } from "./types.ts";
import { BOOTSTRAP_ENV, SELF_PROFILE } from "./types.ts";

export const builtinTools = new Set([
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
  providerExtensions: Record<string, string[]>;
};
const paths = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.every((p) => typeof p === "string" && isAbsolute(p));

function missing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

export function loadConfig(file: string): Config {
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch (error) {
    if (missing(error))
      return { version: 1, maxConcurrent: 4, providerExtensions: {} };
    throw error;
  }
  if (Buffer.byteLength(source) > 1024 * 1024)
    throw new Error("Rex agent config is too large");
  const config = JSON.parse(source);
  if (
    !config ||
    config.version !== 1 ||
    !Number.isSafeInteger(config.maxConcurrent) ||
    config.maxConcurrent < 1 ||
    config.maxConcurrent > 32 ||
    !config.providerExtensions ||
    typeof config.providerExtensions !== "object" ||
    Array.isArray(config.providerExtensions)
  )
    throw new Error("Invalid Rex agent configuration");
  for (const value of Object.values(config.providerExtensions))
    if (!paths(value))
      throw new Error("Provider extensions must be absolute paths");
  return {
    version: config.version,
    maxConcurrent: config.maxConcurrent,
    providerExtensions: config.providerExtensions,
  };
}

export function loadProfiles(
  dir: string,
  parseFrontmatter: (source: string) => {
    frontmatter: Record<string, unknown>;
    body: string;
  },
  defaults: { instructions?: string; extensions: string[] },
): Map<string, Profile> {
  const profiles = new Map<string, Profile>();
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch (error) {
    if (missing(error)) return profiles;
    throw error;
  }
  for (const file of files.sort()) {
    if (!file.endsWith(".md")) continue;
    const path = join(dir, file);
    const stat = statSync(path);
    if (!stat.isFile()) continue;
    const name = file.slice(0, -3);
    const invalid = () => new Error(`Invalid Rex agent profile: ${file}`);
    if (
      name === SELF_PROFILE ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(name) ||
      stat.size > 64 * 1024
    )
      throw invalid();
    let parsed: ReturnType<typeof parseFrontmatter>;
    try {
      parsed = parseFrontmatter(readFileSync(path, "utf8"));
    } catch {
      throw invalid();
    }
    const { frontmatter, body } = parsed;
    const {
      description,
      model,
      tools,
      thinking: effort,
      skills = true,
    } = frontmatter;
    const systemPrompt = [defaults.instructions, body]
      .filter(Boolean)
      .join("\n\n");
    if (
      typeof description !== "string" ||
      !description.trim() ||
      typeof model !== "string" ||
      !/^[^/\s]+\/\S+$/.test(model) ||
      !body.trim() ||
      Buffer.byteLength(systemPrompt) > 32768 ||
      typeof skills !== "boolean" ||
      (effort !== undefined &&
        (typeof effort !== "string" || !thinking.has(effort)))
    )
      throw invalid();
    if (
      !Array.isArray(tools) ||
      !tools.length ||
      tools.some((tool) => !builtinTools.has(tool)) ||
      new Set(tools).size !== tools.length
    )
      throw new Error(`Invalid Rex agent tool list: ${file}`);
    profiles.set(name, {
      name,
      description,
      model,
      thinking: effort,
      tools,
      systemPrompt,
      skills,
      extensions: [...defaults.extensions],
    });
  }
  return profiles;
}

export function resolvePiCommand(
  packageDir: string,
  env = process.env,
  runtime = process.execPath,
): string[] {
  if (env.PI_REX_AGENTS_PI_BINARY)
    return [findExecutable(env.PI_REX_AGENTS_PI_BINARY, env)];
  // Standalone releases ship the executable instead of the npm entrypoint.
  if (isAbsolute(runtime) && runtime === join(packageDir, "pi"))
    return [runtime];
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
    ...(profile.tools.length
      ? ["--tools", profile.tools.join(",")]
      : ["--no-tools"]),
    "--name",
    bootstrap.name ?? `Agent ${bootstrap.childId.slice(0, 8)}`,
    ...(options.thinking ? ["--thinking", options.thinking] : []),
    ...(!profile.skills ? ["--no-skills"] : []),
    ...extensions.flatMap((path) => ["-e", path]),
  ];
}
