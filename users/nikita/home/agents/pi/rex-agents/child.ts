import { createServer } from "node:net";
import { createHash, randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import type { Server, Socket } from "node:net";
import { chmod, link, lstat, unlink } from "node:fs/promises";
import type {
  ExtensionAPI,
  ExtensionContext,
  formatSkillsForPrompt as formatNativeSkills,
} from "@earendil-works/pi-coding-agent";
import {
  BOOTSTRAP_ENV,
  CHILD_ENTRY,
  TURN_ENTRY,
  IDLE_ENTRY,
  VERSION,
} from "./types.ts";
import type { Bootstrap, ChildState, Identity } from "./types.ts";
import { foldManagedBranch } from "./ledger.ts";
import type { CommandRecord } from "./ledger.ts";
import {
  channel,
  MAX_FRAME,
  object,
  sameIdentity,
  text,
  TIMEOUT,
} from "./wire.ts";

type Receipt = NonNullable<CommandRecord["receipt"]>;
const PREVIEW = 256 * 1024;
const START_TIMEOUT = 10_000;
const IDLE_TIMEOUT = 10 * 60_000;
function preview(
  value: string,
  limit = PREVIEW,
): { text: string; truncated: boolean } {
  const bytes = Buffer.from(value);
  if (bytes.length <= limit) return { text: value, truncated: false };
  let end = limit;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  return { text: bytes.subarray(0, end).toString("utf8"), truncated: true };
}

const cacheKey = Symbol.for("rex-agents.child-bootstrap");
const processCache = globalThis as typeof globalThis & {
  [key: symbol]: Bootstrap | undefined;
};
export function isChildProcess(): boolean {
  return !!(process.env[BOOTSTRAP_ENV] || processCache[cacheKey]);
}
function bootstrap(): Bootstrap | undefined {
  const encoded = process.env[BOOTSTRAP_ENV];
  if (!encoded) return processCache[cacheKey];
  delete process.env[BOOTSTRAP_ENV];
  try {
    if (encoded.length > 512 * 1024) throw new Error();
    const value = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    );
    const id = object(value.identity) ? value.identity : value;
    if (
      !["childId", "parentSessionId", "childSessionId", "token"].every((key) =>
        text(id[key]),
      ) ||
      !/^\/tmp\/pi-rex-[0-9a-f-]{36}\.sock$/i.test(value.socketPath) ||
      !text(value.systemPrompt, 256 * 1024) ||
      !Array.isArray(value.tools) ||
      value.tools.length > 128 ||
      !value.tools.every((t: unknown) => text(t, 128))
    )
      throw new Error();
    const boot = {
      ...id,
      placement: value.placement,
      socketPath: value.socketPath,
      systemPrompt: value.systemPrompt,
      tools: value.tools,
    } as Bootstrap;
    processCache[cacheKey] = boot;
    return boot;
  } catch {
    throw new Error("Invalid child bootstrap");
  }
}

export function registerChild(
  pi: ExtensionAPI,
  formatSkillsForPrompt: typeof formatNativeSkills,
  agentDir: string,
): void {
  const boot = bootstrap();
  if (!boot) return;
  const personalContextDir = resolve(agentDir);
  const identity: Identity = {
    childId: boot.childId,
    parentSessionId: boot.parentSessionId,
    childSessionId: boot.childSessionId,
    token: boot.token,
  };
  let ctx: ExtensionContext;
  let state: ChildState;
  let server: Server | undefined;
  let owner: { dev: number; ino: number } | undefined;
  let active: Socket | undefined;
  const sockets = new Set<Socket>();
  const peers = new Map<Socket, ReturnType<typeof channel>>();
  let stopped = false;
  const records = new Map<string, CommandRecord>();
  let task: CommandRecord | undefined;
  const queue: Array<{ record: CommandRecord; message: string }> = [];
  let cancelled = false;
  let manual = false;
  let dispatchTimer: ReturnType<typeof setImmediate> | undefined;
  let startTimer: ReturnType<typeof setTimeout> | undefined;
  let uncertain = false,
    expiring = false;
  let idleSince: number | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let final:
    | {
        content: Array<{ type: string; text?: string }>;
        stopReason: string;
        errorMessage?: string;
      }
    | undefined;
  function persist(record: CommandRecord) {
    pi.appendEntry(TURN_ENTRY, structuredClone(record));
  }
  function stopIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = undefined;
  }
  function resetIdle() {
    stopIdleTimer();
    if (idleSince === undefined) return;
    idleSince = undefined;
    pi.appendEntry(IDLE_ENTRY, { version: VERSION, since: null });
  }
  function eligibleForExpiry() {
    const last = [...records.values()].findLast((record) => record.turn)?.turn;
    return (
      !stopped &&
      boot.placement !== "session" &&
      !expiring &&
      !uncertain &&
      !task &&
      !queue.length &&
      ctx.isIdle() &&
      !ctx.hasPendingMessages() &&
      !!last &&
      ["completed", "failed", "cancelled"].includes(last.status)
    );
  }
  function scheduleIdle() {
    stopIdleTimer();
    if (!eligibleForExpiry()) return;
    if (idleSince === undefined) {
      idleSince = Date.now();
      pi.appendEntry(IDLE_ENTRY, { version: VERSION, since: idleSince });
    }
    idleTimer = setTimeout(
      () => {
        idleTimer = undefined;
        if (!eligibleForExpiry()) {
          resetIdle();
          return;
        }
        if (ctx.ui.getEditorText?.()) {
          resetIdle();
          scheduleIdle();
          return;
        }
        try {
          verify();
          expiring = true;
          ctx.shutdown();
        } catch {
          expiring = false;
          resetIdle();
        }
      },
      Math.max(
        0,
        Math.min(IDLE_TIMEOUT, IDLE_TIMEOUT - (Date.now() - idleSince)),
      ),
    );
    idleTimer.unref?.();
  }
  function snapshot(): ChildState {
    const turns = [...records.values()].flatMap((r) =>
      r.turn ? [structuredClone(r.turn)] : [],
    );
    const result = {
      ...state,
      model: ctx.model
        ? { provider: ctx.model.provider, id: ctx.model.id }
        : state.model,
      tools: pi.getActiveTools(),
      thinking: pi.getThinkingLevel(),
      busy: !!task || queue.length > 0 || !ctx.isIdle(),
      turns,
    };
    const fields = turns.map((turn) => ({
      result: turn.result,
      error: turn.error,
    }));
    for (const turn of turns) {
      delete turn.result;
      delete turn.error;
    }
    let budget = Math.min(
      PREVIEW + 32,
      Math.max(0, MAX_FRAME - 4096 - Buffer.byteLength(JSON.stringify(result))),
    );
    for (let i = turns.length - 1; i >= 0; i--) {
      for (const key of ["error", "result"] as const) {
        const value = fields[i][key];
        if (value === undefined) continue;
        const size = Buffer.byteLength(JSON.stringify(value)) + 16;
        const bounded =
          size <= budget
            ? { text: value, truncated: false }
            : preview(value, Math.max(0, Math.floor((budget - 32) / 6)));
        turns[i][key] = bounded.text;
        if (bounded.truncated) turns[i].truncated = true;
        budget = Math.max(
          0,
          budget - Buffer.byteLength(JSON.stringify(bounded.text)) - 16,
        );
      }
    }
    return result;
  }
  function broadcast() {
    if (active) peers.get(active)?.send({ type: "state", state: snapshot() });
  }
  function command(
    method: unknown,
    message: unknown,
    commandId: unknown,
  ): Receipt {
    if (
      !text(commandId, 128) ||
      !["prompt", "followUp", "steer", "abort"].includes(String(method)) ||
      (method === "abort" ? message !== undefined : !text(message, 256 * 1024))
    )
      throw new Error("Invalid command");
    const hash = createHash("sha256")
      .update(JSON.stringify([method, message]))
      .digest("hex");
    const existing = records.get(commandId);
    if (existing) {
      if (existing.hash !== hash)
        throw new Error("Command ID reused with different input");
      if (existing.error) throw new Error(existing.error);
      return existing.receipt!;
    }
    if (expiring)
      throw new Error("Child idle session is shutting down; resume after exit");
    if (records.size >= 1024)
      throw new Error("Child command limit reached; start another child");
    const record: CommandRecord = { version: 1, commandId, hash };
    records.set(commandId, record);
    const reject = (error: string): never => {
      record.error = error;
      persist(record);
      throw new Error(error);
    };
    verify();
    if (uncertain && method !== "abort")
      return reject("Child execution uncertain; reload before delegating");
    if (method === "steer") {
      if (!task || cancelled) return reject("Steer requires an active task");
      resetIdle();
      record.receipt = { accepted: true, turnId: task.turn!.id };
      persist(record);
      pi.sendUserMessage(message as string, {
        deliverAs: "steer",
        expandPromptTemplates: false,
      });
    } else if (method === "abort") {
      resetIdle();
      record.receipt = { accepted: true };
      persist(record);
      for (const item of queue.splice(0)) {
        item.record.turn!.status = "cancelled";
        persist(item.record);
      }
      cancelled = !!task;
      ctx.abort();
      broadcast();
      scheduleIdle();
    } else {
      if (method === "prompt" && (task || queue.length || !ctx.isIdle()))
        return reject("Child is busy");
      if (queue.length >= 32) return reject("FollowUp queue is full");
      resetIdle();
      record.turn = { id: randomUUID(), commandId, status: "queued" };
      record.receipt = { accepted: true, turnId: record.turn.id };
      persist(record);
      queue.push({ record, message: message as string });
      dispatch();
      broadcast();
    }
    return record.receipt;
  }
  function dispatch() {
    if (stopped || uncertain || task || !ctx.isIdle()) return;
    const next = queue.shift();
    if (!next) return;
    try {
      verify();
    } catch {
      for (const item of [next, ...queue.splice(0)]) {
        item.record.turn!.status = "failed";
        item.record.turn!.error = "Child configuration changed before dispatch";
        persist(item.record);
      }
      broadcast();
      return;
    }
    task = next.record;
    task.turn!.status = "running";
    cancelled = false;
    manual = false;
    final = undefined;
    persist(task);
    const dispatched = task;
    startTimer = setTimeout(() => {
      startTimer = undefined;
      if (stopped || task !== dispatched) return;
      uncertain = true;
      task = undefined;
      final = undefined;
      for (const record of [
        dispatched,
        ...queue.splice(0).map((item) => item.record),
      ]) {
        record.turn!.status = "unknown";
        record.turn!.error =
          "Native prompt start acknowledgement timed out; execution uncertain, not replayed";
        persist(record);
      }
      try {
        ctx.abort();
      } catch {
        // Execution remains uncertain.
      }
      broadcast();
    }, START_TIMEOUT);
    pi.sendUserMessage(next.message, { expandPromptTemplates: false });
  }
  function acknowledgeStart() {
    if (startTimer) clearTimeout(startTimer);
    startTimer = undefined;
  }
  pi.on("agent_start", () => {
    resetIdle();
    acknowledgeStart();
  });
  const keepSession = async () => ({ cancel: true });
  pi.on("session_before_switch", keepSession);
  pi.on("session_before_fork", keepSession);
  pi.on("session_before_tree", keepSession);
  pi.on("tool_call", (event, context) => {
    ctx = context;
    try {
      verify();
    } catch {
      return { block: true, reason: "Managed child configuration changed" };
    }
    if (!boot.tools.includes(event.toolName))
      return { block: true, reason: "Tool outside child allowlist" };
  });
  pi.on("before_agent_start", (event, context) => {
    ctx = context;
    resetIdle();
    acknowledgeStart();
    const options = event.systemPromptOptions;
    if (options) {
      // Personal rules belong to the pinned profile prompt.
      options.contextFiles = options.contextFiles.filter(
        (file) => dirname(resolve(file.path)) !== personalContextDir,
      );
    }
    const reader = boot.tools.includes("read")
      ? "read"
      : boot.tools.includes("bash")
        ? "bash"
        : "indirect";
    let catalog = options?.skills
      ? formatSkillsForPrompt(options.skills, reader)
      : "";
    if (!options?.skills || (catalog && reader === "indirect"))
      catalog =
        "\n\nNative skills catalog unavailable with this tool allowlist.";
    const projectContext = options?.contextFiles?.length
      ? "\n\nProject-specific instructions and guidelines:\n\n" +
        options.contextFiles
          .map(
            ({ path, content }) =>
              `<project_instructions path="${path}">\n${content}\n</project_instructions>`,
          )
          .join("\n\n")
      : "";
    const systemPrompt = boot.systemPrompt + projectContext + catalog;
    if (options) {
      options.appendSystemPrompt = "";
      options.sections = {};
      options.promptGuidelines = [];
      options.customPrompt = boot.systemPrompt;
      options.forceSystemPrompt = systemPrompt;
    }
    return { systemPrompt };
  });
  pi.on("input", (event) => {
    if (expiring) return { action: "handled" as const };
    resetIdle();
    scheduleIdle();
    if (
      task &&
      event.source !== "extension" &&
      event.streamingBehavior !== "steer"
    )
      manual = true;
  });
  pi.on("message_end", (event) => {
    if (!stopped && task && event.message.role === "assistant")
      final = event.message;
  });
  pi.on("agent_settled", (event) => {
    if (stopped) return;
    if (!task?.turn) {
      dispatchTimer = setImmediate(() => {
        dispatch();
        broadcast();
        scheduleIdle();
      });
      return;
    }
    acknowledgeStart();
    const turn = task.turn;
    if (manual) {
      turn.status = "unknown";
      turn.error = "Manual input joined the run; delegated outcome unavailable";
    } else if (cancelled || event.aborted || final?.stopReason === "aborted")
      turn.status = "cancelled";
    else if (
      !final ||
      final.stopReason === "error" ||
      final.stopReason === "length"
    ) {
      turn.status = "failed";
      turn.error =
        final?.errorMessage ||
        (final?.stopReason === "length"
          ? "Response length limit"
          : "No final assistant response");
    } else {
      turn.status = "completed";
      turn.result = final.content
        .filter((p) => p.type === "text")
        .map((p) => p.text ?? "")
        .join("\n");
      if (!turn.result) {
        turn.status = "failed";
        turn.error = "Empty assistant response";
      }
    }
    for (const key of ["result", "error"] as const) {
      if (turn[key] !== undefined) {
        const bounded = preview(turn[key]!);
        turn[key] = bounded.text;
        if (bounded.truncated) turn.truncated = true;
      }
    }
    persist(task);
    task = undefined;
    final = undefined;
    broadcast();
    dispatchTimer = setImmediate(() => {
      dispatch();
      broadcast();
      scheduleIdle();
    });
  });
  function verify() {
    if (ctx.mode !== "tui") throw new Error("Managed child requires tui");
    if (ctx.sessionManager.getSessionId() !== identity.childSessionId)
      throw new Error("Child session identity mismatch");
    if (!ctx.model?.provider || !ctx.model.id)
      throw new Error("Child model unavailable");
    if (
      state &&
      (state.model.provider !== ctx.model.provider ||
        state.model.id !== ctx.model.id)
    )
      throw new Error("Child model changed");
    if (state && state.thinking !== pi.getThinkingLevel())
      throw new Error("Child thinking effort changed");
    const tools = pi.getActiveTools();
    if (
      new Set(tools).size !== tools.length ||
      [...tools].sort().join("\0") !== [...boot!.tools].sort().join("\0")
    )
      throw new Error("Child tools mismatch");
  }
  pi.on("session_start", async (_event, context) => {
    ctx = context;
    verify();
    state = {
      ...identity,
      model: { provider: ctx.model!.provider, id: ctx.model!.id },
      sessionFile: ctx.sessionManager.getSessionFile() ?? "",
      tools: pi.getActiveTools(),
      thinking: pi.getThinkingLevel(),
      turns: [],
      busy: !ctx.isIdle(),
    };
    if (!state.sessionFile) throw new Error("Native child session required");
    const restored = foldManagedBranch(ctx.sessionManager.getBranch(), {
      identity,
      model: state.model,
      tools: boot.tools,
      thinking: state.thinking,
      expectedPrompt: boot.systemPrompt,
    });
    idleSince =
      restored.bootstrap?.socketPath === boot.socketPath
        ? restored.idleSince
        : undefined;
    for (const [commandId, record] of restored.commands)
      records.set(commandId, record);
    if (restored.bootstrap?.socketPath !== boot.socketPath)
      pi.appendEntry(CHILD_ENTRY, {
        version: VERSION,
        bootstrap: boot,
        model: state.model,
        thinking: state.thinking,
      });
    for (const record of records.values()) {
      if (
        record.turn?.status === "queued" ||
        record.turn?.status === "running"
      ) {
        record.turn.status = "unknown";
        record.turn.error = "Child runtime replaced; not replayed";
        persist(record);
      }
    }
    server = createServer((socket) => {
      if (stopped || sockets.size >= 8) {
        socket.destroy();
        return;
      }
      sockets.add(socket);
      let authenticated = false;
      const timer = setTimeout(
        () => wire.fail("Authentication timeout"),
        TIMEOUT,
      );
      const wire = channel(
        socket,
        (frame) => {
          if (!authenticated) {
            if (
              frame.type !== "hello" ||
              frame.version !== VERSION ||
              !sameIdentity(frame.identity, identity)
            )
              return wire.fail("Authentication failed");
            try {
              verify();
            } catch {
              return wire.fail("Child readiness rejected");
            }
            if (active && !active.destroyed)
              return wire.fail("Parent already connected");
            authenticated = true;
            active = socket;
            clearTimeout(timer);
            wire.send({ type: "ready", version: VERSION, state: snapshot() });
          } else if (frame.type === "request" && text(frame.id)) {
            try {
              if (frame.method !== "status") verify();
              const result =
                frame.method === "status"
                  ? snapshot()
                  : command(frame.method, frame.message, frame.commandId);
              wire.send({ type: "response", id: frame.id, ok: true, result });
            } catch (error) {
              wire.send({
                type: "response",
                id: frame.id,
                ok: false,
                error:
                  error instanceof Error ? error.message : "Command failed",
              });
            }
          } else wire.fail("Invalid request");
        },
        () => {
          clearTimeout(timer);
          sockets.delete(socket);
          peers.delete(socket);
          if (active === socket) active = undefined;
        },
      );
      peers.set(socket, wire);
    });
    // libuv unlinks its bind path on close, without checking inode ownership.
    const staging = `/tmp/pi-rex-${randomUUID()}.sock`;
    await new Promise<void>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(staging, () => resolve());
    });
    try {
      await chmod(staging, 0o600);
      const stat = await lstat(staging);
      await link(staging, boot.socketPath);
      owner = stat;
    } catch (error) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      throw error;
    } finally {
      await unlink(staging).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    scheduleIdle();
  });
  pi.on("session_shutdown", async () => {
    if (stopped) return;
    stopped = true;
    stopIdleTimer();
    if (dispatchTimer) clearImmediate(dispatchTimer);
    acknowledgeStart();
    for (const record of records.values()) {
      if (
        record.turn?.status === "running" ||
        record.turn?.status === "queued"
      ) {
        record.turn.status = "unknown";
        record.turn.error = "Child runtime stopped; not replayed";
        persist(record);
      }
    }
    queue.length = 0;
    task = undefined;
    broadcast();
    for (const socket of sockets) socket.destroy();
    if (owner) {
      try {
        const stat = await lstat(boot.socketPath);
        if (stat.dev === owner.dev && stat.ino === owner.ino && stat.isSocket())
          await unlink(boot.socketPath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    if (server?.listening)
      await new Promise<void>((resolve) => server!.close(() => resolve()));
  });
}
