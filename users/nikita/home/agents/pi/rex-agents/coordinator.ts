import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { ENTRY, SELF_PROFILE, VERSION } from "./types.ts";
import type {
  Bootstrap,
  ChildClient,
  ChildState,
  Parent,
  PaneState,
  Placement,
  Profile,
  RecordState,
  Rex,
} from "./types.ts";

export type Context = {
  cwd: string;
  sessionManager: {
    getSessionId(): string;
    getLeafId(): string | null;
    getBranch(): ReadonlyArray<{
      id: string;
      type: string;
      customType?: string;
      details?: unknown;
      data?: unknown;
      message?: { role: string; customType?: string; details?: unknown };
    }>;
    getSessionFile(): string | undefined;
  };
  isIdle(): boolean;
  hasPendingMessages(): boolean;
  ui: { getEditorText(): string };
};
export type Dependencies = {
  pi: {
    appendEntry(type: string, data: RecordState): void;
    sendMessage(
      message: {
        customType: string;
        content: string;
        display: boolean;
        details: unknown;
      },
      options: { triggerTurn: boolean; deliverAs: "followUp" },
    ): void;
  };
  profiles: Map<string, Profile>;
  copyDefaults?: Omit<Profile, "model" | "thinking">;
  rex: Rex;
  connectChild(input: {
    socketPath: string;
    identity: RecordState["identity"];
    timeoutMs?: number;
  }): Promise<ChildClient>;
  recoverChild?(
    record: RecordState,
  ): Promise<{ state: ChildState; bootstrap: Bootstrap }>;
  launchCommand(
    profile: Profile,
    bootstrap: Bootstrap,
    options: { model: string; thinking?: string; sessionFile?: string },
  ): string[];
  parent: Parent;
  maxConcurrent?: number;
  startupTimeoutMs?: number;
  reconcileIntervalMs?: number;
};
type Live = { client: ChildClient; unsubscribe: () => void };
type PaneEvent = NonNullable<RecordState["events"]>[number];
type Notice = RecordState["turns"][number] | PaneEvent;

export function createCoordinator(deps: Dependencies) {
  let ctx: Context | undefined;
  let generation = 0;
  let queue: Promise<unknown> = Promise.resolve();
  const records = new Map<string, RecordState>();
  const live = new Map<string, Live>();
  const states = new Map<string, ChildState>();
  const liveness = new Map<string, PaneState>();
  const recovered = new Map<string, Bootstrap>();
  const recoveryAttempted = new Set<string>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let unwatch: (() => void) | undefined;
  let notificationPending = false;
  const timeoutMs = Math.max(1, deps.startupTimeoutMs ?? 10_000);

  function active(g: number) {
    if (!ctx || g !== generation)
      throw new Error("Coordinator session changed");
    return ctx;
  }
  function enqueue<T>(work: (g: number) => Promise<T>): Promise<T> {
    const g = generation;
    const result = queue.then(() => {
      active(g);
      return work(g);
    });
    queue = result.catch(() => {});
    return result;
  }
  async function bounded<T>(promise: Promise<T>): Promise<T> {
    let timeout: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error("Operation timed out")),
            timeoutMs,
          );
        }),
      ]);
    } finally {
      clearTimeout(timeout!);
    }
  }
  function taskSession(record: RecordState) {
    return record.placement === "session" ? record.name : undefined;
  }
  function placement(record: RecordState) {
    return (
      /^\/tmp\/pi-rex-([0-9a-f-]{36})\.sock$/i.exec(record.socketPath)?.[1] ??
      record.identity.childId
    );
  }
  function scope(record: RecordState) {
    return (
      !!ctx &&
      ctx.sessionManager.getSessionId() === record.identity.parentSessionId &&
      (record.origin === null ||
        ctx.sessionManager
          .getBranch()
          .some((entry) => entry.id === record.origin))
    );
  }
  function owns(record: RecordState) {
    return (
      scope(record) &&
      ctx!.sessionManager.getBranch().some((entry) => {
        const snapshot = entry.data as RecordState | undefined;
        return (
          entry.type === "custom" &&
          entry.customType === ENTRY &&
          snapshot?.identity?.childId === record.identity.childId &&
          snapshot.identity.parentSessionId === record.identity.parentSessionId
        );
      })
    );
  }
  function save(record: RecordState, g: number, initial = false) {
    active(g);
    if (!(initial ? scope(record) : owns(record)))
      throw new Error("Child belongs to another branch or session");
    deps.pi.appendEntry(ENTRY, structuredClone(record));
  }
  function get(id: string) {
    const record = records.get(id);
    if (!record || !owns(record)) throw new Error("Unknown child");
    return record;
  }
  function busy(id: string) {
    return live.has(id) ? states.get(id)?.busy : undefined;
  }
  function capacity() {
    const count = [...records.values()].filter(
      (record) =>
        owns(record) &&
        (record.status === "starting" ||
          record.status === "unknown" ||
          (record.status === "ready" &&
            (busy(record.identity.childId) ?? true))),
    ).length;
    if (count >= Math.min(32, Math.max(1, deps.maxConcurrent ?? 4)))
      throw new Error("Maximum concurrent children reached");
  }
  function safe(record: RecordState, text: string | undefined, limit = 8192) {
    return text
      ?.replaceAll(record.identity.token, "[secret]")
      .replaceAll(record.socketPath, "[socket]")
      .slice(0, limit);
  }
  function view(record: RecordState) {
    const connection = live.get(record.identity.childId);
    const state = states.get(record.identity.childId);
    return {
      id: record.identity.childId,
      name: record.name ?? record.profile,
      placement: record.placement ?? "float",
      rexSessionId: record.pane?.sessionId,
      rexBlockId: record.pane?.blockId,
      profile: record.profile,
      cwd: record.cwd,
      state: record.status === "ready" && state?.busy ? "busy" : record.status,
      model: record.model,
      thinking: record.thinking,
      requestedThinking: record.requestedThinking,
      thinkingAdjusted:
        record.requestedThinking !== undefined &&
        record.requestedThinking !== record.thinking,
      tools: [...record.tools],
      sessionFile: record.sessionFile,
      connection: connection ? "connected" : "disconnected",
      resumable:
        !!record.sessionFile &&
        (recovered.get(record.identity.childId)?.socketPath ===
          record.socketPath ||
          !!connection),
      liveness: liveness.get(record.identity.childId) ?? "unknown",
      events: structuredClone(record.events?.slice(-32) ?? []),
      error: safe(record, record.error, 1024),
      turns: record.turns.slice(-32).map((turn) => {
        const outcome = state?.turns.find(
          (item) => item.commandId === turn.commandId,
        );
        return {
          ...turn,
          status: outcome?.status ?? "unknown",
          result: safe(record, outcome?.result),
          error: safe(record, outcome?.error, 1024),
          truncated:
            outcome?.truncated || (outcome?.result?.length ?? 0) > 8192,
        };
      }),
    };
  }
  function verify(record: RecordState, state: ChildState, first = false) {
    const expected = record.identity;
    if (
      state.childId !== expected.childId ||
      state.parentSessionId !== expected.parentSessionId ||
      state.childSessionId !== expected.childSessionId ||
      state.token !== expected.token ||
      (record.sessionFile !== undefined &&
        resolve(state.sessionFile) !== resolve(record.sessionFile)) ||
      `${state.model.provider}/${state.model.id}` !== record.model ||
      (!first && state.thinking !== record.thinking) ||
      [...state.tools].sort().join("\0") !== [...record.tools].sort().join("\0")
    )
      throw new Error("Child identity or configuration mismatch");
  }
  function confirm(record: RecordState, state: ChildState, g: number) {
    verify(record, state);
    states.set(record.identity.childId, structuredClone(state));
    if (record.status === "stopped" || record.status === "exited") return;
    const uncertain = record.turns.some((turn) => {
      const outcome = state.turns.find(
        (item) => item.commandId === turn.commandId,
      );
      return !outcome || outcome.status === "unknown";
    });
    const status = "ready";
    const error = uncertain
      ? "Task acceptance or outcome is unknown"
      : undefined;
    if (record.status !== status || record.error !== error) {
      record.status = status;
      record.error = error;
      save(record, g);
    }
  }
  function confirmDelivery(record: RecordState, notice: Notice, g: number) {
    if (notice.delivery !== "pending" || !owns(record)) return;
    const task = "commandId" in notice;
    const found = active(g)
      .sessionManager.getBranch()
      .some((entry) => {
        const details = entry.details as
          | {
              id?: string;
              turnId?: string;
              commandId?: string;
              eventId?: string;
              incarnation?: string;
              event?: string;
              uncertainCommands?: unknown;
            }
          | undefined;
        return (
          entry.type === "custom_message" &&
          details?.id === record.identity.childId &&
          (task
            ? entry.customType === "rex-agent-completed" &&
              details.turnId === notice.turnId &&
              details.commandId === notice.commandId
            : entry.customType === "rex-agent-lifecycle" &&
              details.eventId === notice.id &&
              details.incarnation === notice.incarnation &&
              details.event === notice.event &&
              JSON.stringify(details.uncertainCommands) ===
                JSON.stringify(notice.uncertainCommands))
        );
      });
    if (!found) return;
    notice.delivery = "delivered";
    if (!task) {
      for (const turn of record.turns) {
        if (
          turn.delivery === "pending" &&
          notice.uncertainCommands.includes(turn.commandId)
        )
          turn.delivery = "delivered";
      }
    }
    save(record, g);
  }
  async function deliver(record: RecordState, g: number) {
    const notices: Notice[] = [...(record.events ?? []), ...record.turns];
    for (const notice of notices) confirmDelivery(record, notice, g);
    for (const notice of notices) {
      const context = active(g);
      if (
        !owns(record) ||
        notificationPending ||
        !context.isIdle() ||
        context.hasPendingMessages() ||
        context.ui.getEditorText()
      )
        return;
      if (notice.delivery) continue;
      let details: object, customType: string;
      if ("commandId" in notice) {
        const outcome = states
          .get(record.identity.childId)
          ?.turns.find((item) => item.commandId === notice.commandId);
        if (
          !outcome ||
          !["completed", "failed", "cancelled", "unknown"].includes(
            outcome.status,
          )
        )
          continue;
        notice.turnId = outcome.id;
        customType = "rex-agent-completed";
        details = {
          id: record.identity.childId,
          name: record.name ?? record.profile,
          turnId: outcome.id,
          commandId: notice.commandId,
          status: outcome.status,
          sessionFile: record.sessionFile,
          result: safe(record, outcome.result),
          error: safe(record, outcome.error, 1024),
          truncated: outcome.truncated || (outcome.result?.length ?? 0) > 8192,
        };
      } else {
        customType = "rex-agent-lifecycle";
        details = {
          id: record.identity.childId,
          name: record.name ?? record.profile,
          eventId: notice.id,
          event: notice.event,
          incarnation: notice.incarnation,
          currentIncarnation: placement(record),
          currentState: view(record).state,
          sessionFile: record.sessionFile,
          uncertainCommands: notice.uncertainCommands,
          message:
            "Child pane closed or process exited. Listed commands have unknown outcomes; do not replay them automatically.",
        };
        for (const turn of record.turns) {
          if (
            !turn.delivery &&
            notice.uncertainCommands.includes(turn.commandId)
          )
            turn.delivery = "pending";
        }
      }
      notice.delivery = "pending";
      save(record, g);
      notificationPending = true;
      await deps.pi.sendMessage(
        {
          customType,
          content: JSON.stringify(details),
          display: true,
          details,
        },
        { triggerTurn: true, deliverAs: "followUp" },
      );
      active(g);
      confirmDelivery(record, notice, g);
    }
  }
  async function connect(record: RecordState, g: number) {
    const existing = live.get(record.identity.childId);
    if (existing) {
      try {
        const state = await bounded(existing.client.status());
        active(g);
        confirm(record, state, g);
        return;
      } catch (error) {
        existing.unsubscribe();
        existing.client.close();
        if (live.get(record.identity.childId) === existing)
          live.delete(record.identity.childId);
        throw error;
      }
    }
    const promise = deps.connectChild({
      identity: structuredClone(record.identity),
      socketPath: record.socketPath,
      timeoutMs,
    });
    let abandoned = false;
    promise.then(
      (client) => {
        if (abandoned || g !== generation) client.close();
      },
      () => {},
    );
    let client: ChildClient;
    try {
      client = await bounded(promise);
    } catch (error) {
      abandoned = true;
      throw error;
    }
    try {
      active(g);
      const state = await bounded(client.status());
      active(g);
      const first = record.sessionFile === undefined;
      verify(record, state, first);
      const unsubscribe = client.subscribe((event) => {
        if (g !== generation) return;
        void enqueue(async () => {
          if (
            !owns(record) ||
            live.get(record.identity.childId)?.client !== client
          )
            return;
          if (event.type === "disconnected") {
            live.get(record.identity.childId)?.unsubscribe();
            live.delete(record.identity.childId);
            if (record.status !== "stopped" && record.status !== "exited") {
              record.status = "unknown";
              record.error = "Child disconnected";
              save(record, g);
            }
          } else {
            confirm(record, event.state, g);
            await deliver(record, g);
          }
        }).catch(() => {});
      });
      live.set(record.identity.childId, {
        client,
        unsubscribe,
      });
      record.sessionFile = state.sessionFile;
      if (first) record.thinking = state.thinking;
      confirm(record, state, g);
      save(record, g);
    } catch (error) {
      client.close();
      throw error;
    }
  }
  async function submit(
    record: RecordState,
    method: "prompt" | "steer" | "followUp",
    message: string,
    g: number,
  ) {
    const connection = live.get(record.identity.childId);
    if (!connection || record.status !== "ready")
      throw new Error("Child is not connected and ready");
    const commandId = randomUUID();
    const turn = method === "steer" ? undefined : { commandId, method };
    try {
      const before = await bounded(connection.client.status());
      active(g);
      confirm(record, before, g);
      if (method !== "steer" && !before.busy) capacity();
      if (turn) {
        record.turns.push(turn);
        save(record, g);
      }
      const receipt = await bounded(
        connection.client.command(method, message, commandId),
      );
      active(g);
      if (turn) Object.assign(turn, { turnId: receipt.turnId });
      const state = await bounded(connection.client.status());
      active(g);
      confirm(record, state, g);
      save(record, g);
      return { ...view(record), turn: { commandId, ...receipt } };
    } catch (error) {
      active(g);
      record.status = "unknown";
      record.error = safe(
        record,
        error instanceof Error ? error.message : String(error),
        1024,
      );
      save(record, g);
      throw new Error(record.error);
    }
  }
  async function launchTask(
    record: RecordState,
    profile: Profile,
    method: "prompt" | "followUp",
    message: string,
    g: number,
  ) {
    const id = record.identity.childId,
      commandCount = record.turns.length;
    const bootstrap: Bootstrap = {
      ...record.identity,
      name: record.name,
      placement: record.placement,
      socketPath: record.socketPath,
      systemPrompt: profile.systemPrompt,
      tools: [...record.tools],
    };
    try {
      const pane = await bounded(
        deps.rex.launch({
          parent: record.parent,
          childId: id,
          placementId: placement(record),
          sessionName: taskSession(record),
          label: record.label,
          cwd: record.cwd,
          command: deps.launchCommand(profile, bootstrap, {
            model: record.model,
            thinking: record.thinking,
            ...(record.sessionFile ? { sessionFile: record.sessionFile } : {}),
          }),
        }),
      );
      active(g);
      record.pane = pane;
      liveness.set(id, "alive");
      save(record, g);
      await connect(record, g);
      return await submit(record, method, message, g);
    } catch (error) {
      active(g);
      if (!owns(record))
        throw new Error("Child belongs to another branch or session");
      record.status = "unknown";
      record.error = safe(
        record,
        error instanceof Error ? error.message : String(error),
        1024,
      );
      save(record, g);
      if (record.pane && record.turns.length === commandCount) {
        try {
          await bounded(deps.rex.close(record.pane));
          active(g);
          const connection = live.get(id);
          connection?.unsubscribe();
          connection?.client.close();
          live.delete(id);
          record.status = "stopped";
          liveness.set(id, "gone");
          save(record, g);
        } catch {
          active(g);
        }
      }
      throw new Error(record.error);
    }
  }
  async function restore(record: RecordState, g: number, force = false) {
    const id = record.identity.childId;
    if (!deps.recoverChild || !record.sessionFile) return undefined;
    if (!force && recoveryAttempted.has(id)) return recovered.get(id);
    recoveryAttempted.add(id);
    recovered.delete(id);
    const result = await bounded(deps.recoverChild(structuredClone(record)));
    active(g);
    if (!owns(record))
      throw new Error("Child belongs to another branch or session");
    verify(record, result.state);
    states.set(id, structuredClone(result.state));
    recovered.set(id, structuredClone(result.bootstrap));
    if (record.error?.startsWith("Saved child session:")) {
      record.error = undefined;
      save(record, g);
    }
    return recovered.get(id);
  }
  async function restoreOffline(record: RecordState, g: number, force = false) {
    try {
      return await restore(record, g, force);
    } catch (error) {
      active(g);
      const message = `Saved child session: ${safe(record, error instanceof Error ? error.message : String(error), 1024)}`;
      if (owns(record) && record.error !== message) {
        record.error = message;
        save(record, g);
      }
      return undefined;
    }
  }
  function recordExit(record: RecordState, g: number) {
    const state = states.get(record.identity.childId);
    if (state) {
      state.busy = false;
      for (const turn of state.turns) {
        if (turn.status === "queued" || turn.status === "running") {
          turn.status = "unknown";
          turn.error = "Child pane closed or process exited; not replayed";
          delete turn.result;
        }
      }
    }
    const incarnation = placement(record);
    if (
      record.events?.some(
        (event) =>
          event.incarnation === incarnation && event.event === "exited",
      )
    )
      return;
    const uncertainCommands = record.turns
      .filter((turn) => {
        if (turn.delivery === "delivered") return false;
        const outcome = state?.turns.find(
          (item) => item.commandId === turn.commandId,
        );
        return !outcome || outcome.status === "unknown";
      })
      .map((turn) => turn.commandId);
    (record.events ??= []).push({
      id: randomUUID(),
      event: "exited",
      incarnation,
      uncertainCommands,
    });
    save(record, g);
  }
  async function reconcile(g: number) {
    for (const record of records.values()) {
      active(g);
      if (!owns(record)) continue;
      if (
        (record.status === "stopped" || record.status === "exited") &&
        !live.has(record.identity.childId)
      ) {
        await restoreOffline(record, g);
        if (record.status === "exited") recordExit(record, g);
        await deliver(record, g);
        continue;
      }
      try {
        if (
          !record.pane &&
          record.status !== "stopped" &&
          record.status !== "exited"
        ) {
          const pane = await bounded(
            deps.rex.reconcile(
              record.parent,
              placement(record),
              record.label,
              taskSession(record),
            ),
          );
          active(g);
          if (pane) {
            record.pane = pane;
            save(record, g);
          }
        }
        if (record.pane) {
          const state = await bounded(deps.rex.inspect(record.pane));
          active(g);
          liveness.set(record.identity.childId, state);
          if (
            state === "gone" &&
            record.status !== "stopped" &&
            record.status !== "exited"
          ) {
            record.status = "exited";
            save(record, g);
          }
          if (state === "gone") {
            const stale = live.get(record.identity.childId);
            if (stale) {
              try {
                confirm(record, stale.client.state, g);
              } catch {
                /* Retain the last verified outcome. */
              }
              stale.unsubscribe();
              stale.client.close();
              live.delete(record.identity.childId);
            }
            await restoreOffline(record, g);
            if (record.status === "exited") recordExit(record, g);
          }
        }
        if (record.status === "stopped") continue;
        const connection = live.get(record.identity.childId);
        if (connection) {
          const state = await bounded(connection.client.status());
          active(g);
          confirm(record, state, g);
        } else if (
          record.pane &&
          liveness.get(record.identity.childId) !== "gone"
        ) {
          await connect(record, g);
        }
        await deliver(record, g);
      } catch (error) {
        active(g);
        if (!owns(record)) continue;
        const message = safe(
          record,
          error instanceof Error ? error.message : String(error),
          1024,
        );
        if (record.status !== "unknown" || record.error !== message) {
          record.status = "unknown";
          record.error = message;
          save(record, g);
        }
      }
    }
  }
  let scheduled = false;
  function schedule() {
    if (scheduled || !ctx) return;
    scheduled = true;
    const g = generation;
    void enqueue(reconcile)
      .catch(() => {})
      .finally(() => {
        if (g === generation) scheduled = false;
      });
  }
  function close() {
    generation++;
    ctx = undefined;
    clearInterval(timer);
    timer = undefined;
    unwatch?.();
    unwatch = undefined;
    for (const connection of live.values()) {
      connection.unsubscribe();
      connection.client.close();
    }
    live.clear();
    states.clear();
    records.clear();
    liveness.clear();
    recovered.clear();
    recoveryAttempted.clear();
    queue = Promise.resolve();
    scheduled = false;
    notificationPending = false;
  }
  return {
    async start(context: Context) {
      close();
      ctx = context;
      const g = generation;
      try {
        for (const entry of context.sessionManager.getBranch()) {
          if (entry.type !== "custom" || entry.customType !== ENTRY) continue;
          const record = entry.data as RecordState;
          if (
            record?.version === VERSION &&
            record.identity?.parentSessionId ===
              context.sessionManager.getSessionId() &&
            Array.isArray(record.turns)
          )
            records.set(record.identity.childId, structuredClone(record));
        }
        await enqueue(reconcile);
        active(g);
        unwatch = deps.rex.subscribe(deps.parent, () => {
          if (g === generation) schedule();
        });
        timer = setInterval(
          schedule,
          Math.min(60_000, Math.max(100, deps.reconcileIntervalMs ?? 5000)),
        );
        timer.unref?.();
      } catch (error) {
        if (g !== generation) return;
        close();
        throw error;
      }
    },
    spawn(
      input: {
        profile?: string;
        placement?: Placement;
        task: string;
        name?: string;
        cwd?: string;
        model?: string;
        thinking?: string;
      },
      parent?: { model?: string; thinking: string; tools: string[] },
    ) {
      return enqueue(async (g) => {
        const context = active(g);
        const profileName = input.profile ?? SELF_PROFILE;
        const copy = profileName === SELF_PROFILE;
        const named = deps.profiles.get(profileName);
        const configured = copy ? deps.copyDefaults : named;
        if (!configured) throw new Error("Unknown profile");
        if (copy && !parent)
          throw new Error("Parent configuration is unavailable");
        if (!input.task?.trim()) throw new Error("Task is required");
        const cwd = input.cwd ?? context.cwd;
        if (!isAbsolute(cwd) || !(await stat(cwd)).isDirectory())
          throw new Error("cwd must be an existing absolute directory");
        active(g);
        capacity();
        const inherited = copy ? parent : named;
        const model = input.model ?? inherited?.model;
        if (!model || !/^[^/]+\/.+/.test(model))
          throw new Error("Explicit provider/model is required");
        const thinking = input.thinking ?? inherited?.thinking;
        const profile: Profile = {
          ...configured,
          model,
          thinking,
          tools: copy
            ? configured.tools.filter((tool) => parent?.tools.includes(tool))
            : configured.tools,
        };
        const identity = {
          childId: randomUUID(),
          childSessionId: randomUUID(),
          parentSessionId: context.sessionManager.getSessionId(),
          token: randomUUID(),
        };
        const summary = (input.name ?? input.task)
          .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        let name = "";
        for (const character of summary) {
          if (Buffer.byteLength(name + character) > 64) break;
          name += character;
        }
        name ||= "Untitled task";
        const record: RecordState = {
          version: VERSION,
          name,
          placement: input.placement,
          label: `${name} · ${identity.childId}`,
          identity,
          socketPath: `/tmp/pi-rex-${identity.childId}.sock`,
          parent: structuredClone(deps.parent),
          origin: context.sessionManager.getLeafId(),
          profile: profileName,
          profileSnapshot: structuredClone(profile),
          cwd,
          model,
          thinking,
          requestedThinking: thinking,
          tools: [...profile.tools],
          status: "starting",
          turns: [],
        };
        records.set(identity.childId, record);
        save(record, g, true);
        return launchTask(record, profile, "prompt", input.task, g);
      });
    },
    resume(input: { id: string; message: string }) {
      return enqueue(async (g) => {
        const record = get(input.id);
        if (!input.message?.trim())
          throw new Error("A new resume message is required");
        const connected = live.get(input.id);
        if (connected && record.status === "ready") {
          if (!busy(input.id)) capacity();
          return submit(record, "followUp", input.message, g);
        }
        if (!record.sessionFile)
          throw new Error("Child has no saved native session");
        const configured =
          record.profile === SELF_PROFILE
            ? deps.copyDefaults
            : deps.profiles.get(record.profile);
        if (!configured) throw new Error("Child profile is no longer enabled");
        if (record.tools.some((tool) => !configured.tools.includes(tool)))
          throw new Error("Current profile no longer permits the saved tools");
        let discovered: RecordState["pane"];
        const parents = [record.parent];
        if (
          record.parent.server !== deps.parent.server ||
          record.parent.sessionId !== deps.parent.sessionId
        )
          parents.push(deps.parent);
        for (const parent of parents) {
          if (record.placement === "session" && record.pane) break;
          const found = await bounded(
            deps.rex.reconcile(
              parent,
              placement(record),
              record.label,
              taskSession(record),
            ),
          );
          active(g);
          if (!found) continue;
          const expected = record.pane ?? discovered;
          if (
            expected &&
            (found.server !== expected.server ||
              found.sessionId !== expected.sessionId ||
              found.blockId !== expected.blockId)
          )
            throw new Error(
              "Another child incarnation is present; use its owning parent branch",
            );
          discovered = found;
        }
        const previous = record.pane ?? discovered;
        if (
          !previous &&
          record.status !== "stopped" &&
          record.status !== "exited"
        )
          throw new Error(
            "Child placement or liveness is unknown; refusing a second process",
          );
        if (previous) {
          const state = await bounded(deps.rex.inspect(previous));
          active(g);
          liveness.set(input.id, state);
          if (state === "unknown")
            throw new Error(
              "Child liveness is unknown; refusing a second process",
            );
          if (state === "alive") {
            record.pane = previous;
            record.status = "unknown";
            save(record, g);
            await connect(record, g);
            if (!busy(input.id)) capacity();
            return submit(record, "followUp", input.message, g);
          }
        }
        const saved = await restore(record, g, true);
        if (!saved)
          throw new Error("Saved native session recovery is unavailable");
        if (saved.socketPath !== record.socketPath)
          throw new Error(
            "Native child incarnation advanced on another parent branch",
          );
        if (!(await stat(record.cwd)).isDirectory())
          throw new Error("Saved working directory is unavailable");
        active(g);
        const snapshot = record.profileSnapshot ?? configured;
        if (
          snapshot.extensions.some(
            (path) => !configured.extensions.includes(path),
          )
        )
          throw new Error("Saved profile extensions are no longer enabled");
        const profile: Profile = {
          ...structuredClone(snapshot),
          model: record.model,
          thinking: record.thinking,
          tools: [...record.tools],
          systemPrompt: saved.systemPrompt,
          extensions: [...configured.extensions],
          skills: snapshot.skills && configured.skills,
        };
        if (record.status !== "stopped" && record.status !== "exited") {
          record.status = "exited";
          save(record, g);
        }
        capacity();
        if (previous) {
          await bounded(deps.rex.close(previous));
          active(g);
        }
        record.parent = structuredClone(deps.parent);
        const incarnation = randomUUID();
        record.socketPath = `/tmp/pi-rex-${incarnation}.sock`;
        const suffix = ` · ${record.identity.childId}/${incarnation}`;
        let title = "";
        for (const character of record.name ?? record.profile) {
          if (Buffer.byteLength(title + character + suffix) > 128) break;
          title += character;
        }
        record.label = title + suffix;
        record.pane = undefined;
        record.status = "starting";
        record.error = undefined;
        record.profileSnapshot = structuredClone(profile);
        save(record, g);
        recovered.delete(input.id);
        recoveryAttempted.delete(input.id);
        return launchTask(record, profile, "followUp", input.message, g);
      });
    },
    send(input: { id: string; message: string; mode: "steer" | "followUp" }) {
      return enqueue(async (g) => {
        const record = get(input.id);
        if (!input.message?.trim()) throw new Error("Message is required");
        if (input.mode !== "steer" && input.mode !== "followUp")
          throw new Error("Invalid send mode");
        if (input.mode === "steer" && !busy(input.id))
          throw new Error("Steer requires an active child");
        if (input.mode === "followUp" && !busy(input.id)) capacity();
        return submit(record, input.mode, input.message, g);
      });
    },
    stop(id: string) {
      return enqueue(async (g) => {
        const record = get(id);
        if (record.status === "stopped") return view(record);
        let failure: unknown;
        const connection = live.get(id);
        if (connection) {
          try {
            const receipt = await bounded(
              connection.client.command("abort", undefined, randomUUID()),
            );
            if (!receipt.accepted) throw new Error("Abort rejected");
          } catch (error) {
            failure = error;
          }
          active(g);
        }
        try {
          if (!record.pane) {
            const pane = await bounded(
              deps.rex.reconcile(
                record.parent,
                placement(record),
                record.label,
                taskSession(record),
              ),
            );
            active(g);
            record.pane = pane;
            save(record, g);
          }
          if (!record.pane) throw new Error("Owned pane cannot be verified");
          await bounded(deps.rex.close(record.pane));
          active(g);
          connection?.unsubscribe();
          connection?.client.close();
          live.delete(id);
          liveness.set(id, "gone");
        } catch (error) {
          active(g);
          failure ??= error;
        }
        record.status = failure ? "unknown" : "stopped";
        record.error = failure
          ? safe(
              record,
              failure instanceof Error ? failure.message : String(failure),
              1024,
            )
          : undefined;
        save(record, g);
        if (failure) throw new Error(record.error);
        return view(record);
      });
    },
    reveal(id: string) {
      return enqueue(async (g) => {
        const record = get(id);
        if (!record.pane) throw new Error("Owned pane cannot be verified");
        await bounded(deps.rex.reveal(record.pane));
        active(g);
        return view(record);
      });
    },
    status(id?: string) {
      return enqueue(async (g) => {
        if (!id) return [...records.values()].filter(owns).map(view);
        const record = get(id);
        if (
          (record.status === "stopped" || record.status === "exited") &&
          !live.has(id)
        )
          await restoreOffline(record, g, true);
        return view(record);
      });
    },
    settled() {
      notificationPending = false;
      schedule();
    },
    close,
  };
}
