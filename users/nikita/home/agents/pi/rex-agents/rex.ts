import { execFile, spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import type { Parent, Pane, Placement, Rex } from "./types.ts";

const execute = promisify(execFile);
const taskWindow = (id: string) => `Pi · ${id.slice(0, 8)}`;
export function findExecutable(name: string, env = process.env): string {
  for (const candidate of isAbsolute(name)
    ? [name]
    : (env.PATH ?? "")
        .split(delimiter)
        .filter(Boolean)
        .map((p) => resolve(p, name))) {
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      /* Try the next executable. */
    }
  }
  throw new Error(`Executable not found: ${name}`);
}

export function createRex(
  options: {
    binary?: string;
    env?: NodeJS.ProcessEnv;
    execute?: any;
    spawn?: any;
  } = {},
): Rex & { resolveParent(): Promise<Parent | undefined> } {
  const env = options.env ?? process.env;
  const binary =
    options.binary ??
    findExecutable(env.REX_BIN_DIR ? join(env.REX_BIN_DIR, "rex") : "rex", env);
  const run = async (
    server: string | undefined,
    args: string[],
    timeout = 15000,
  ) => {
    let result;
    try {
      result = await (options.execute ?? execute)(
        binary,
        ["--autostart=false", ...(server ? ["--server", server] : []), ...args],
        {
          env,
          timeout,
          maxBuffer: 8 * 1024 * 1024,
        },
      );
    } catch (error) {
      const failure = error as NodeJS.ErrnoException & { stderr?: string };
      const reason = String(failure.stderr || failure.code || "request failed")
        .replace(/PI_REX_AGENT=[A-Za-z0-9_-]+/g, "PI_REX_AGENT=[redacted]")
        .slice(0, 1024);
      throw new Error(`Rex ${args[0]} failed: ${reason}`);
    }
    try {
      return result.stdout.trim() ? JSON.parse(result.stdout) : {};
    } catch {
      throw new Error("Rex returned malformed JSON");
    }
  };
  const api = (
    parent: { sessionId: string; server: string },
    method: string,
    args = {},
  ) =>
    run(parent.server, [
      "api",
      "call",
      "-s",
      parent.sessionId,
      method,
      JSON.stringify({ session_id: parent.sessionId, ...args }),
    ]);
  const view = (parent: { sessionId: string; server: string }) =>
    api(parent, "session.view");
  const placed = (
    snapshot: any,
    parent: { sessionId: string; server: string },
  ) => {
    if (!Array.isArray(snapshot.windows))
      throw new Error("Malformed Rex session view");
    return snapshot.windows.flatMap((window: any) => {
      if (!Array.isArray(window.layers))
        throw new Error("Malformed Rex layers");
      return window.layers.flatMap((layer: any) => {
        if (!Array.isArray(layer.blocks))
          throw new Error("Malformed Rex blocks");
        return layer.blocks.map(
          (block: any) =>
            ({
              sessionId: parent.sessionId,
              server: parent.server,
              windowId: window.window_id,
              layerId: layer.layer_id,
              blockId: block.block_id,
              label: block.label,
            }) as Pane,
        );
      });
    });
  };
  const sessions = async (server: string) => {
    const result = await run(server, ["ls", "--json"]);
    if (
      !Array.isArray(result.sessions) ||
      result.sessions.some(
        (session: any) => typeof session.session_id !== "string",
      )
    )
      throw new Error("Malformed Rex session listing");
    return result.sessions as { session_id: string; label: string }[];
  };
  const sessionAbsent = async (pane: { sessionId: string; server: string }) =>
    !(await sessions(pane.server)).some((s) => s.session_id === pane.sessionId);
  const owned = async (pane: Pane, snapshot?: any) => {
    const current = placed(snapshot ?? (await view(pane)), pane).find(
      (p: Pane) => p.blockId === pane.blockId,
    );
    if (!current) return undefined;
    if (
      current.label !== pane.label ||
      current.windowId !== pane.windowId ||
      current.layerId !== pane.layerId
    )
      throw new Error("Rex pane ownership changed");
    return current;
  };
  return {
    async resolveParent() {
      const blockId = env.REX_BLOCK;
      if (!blockId) return;
      const identity = await run(env.REX_SERVER, ["whoami", "--json"], 2000);
      if (
        identity?.block_id !== blockId ||
        typeof identity.session_id !== "string" ||
        !identity.session_id ||
        typeof identity.endpoint !== "string" ||
        !identity.endpoint.startsWith("unix://")
      )
        return;
      return {
        sessionId: identity.session_id,
        blockId,
        server: identity.endpoint,
      };
    },
    async launch({
      parent,
      childId,
      placementId = childId,
      sessionName,
      tabName,
      label: requestedLabel,
      command,
      cwd,
    }) {
      if (!parent.server.startsWith("unix://"))
        throw new Error("Rex agents require a local Unix server endpoint");
      const label = requestedLabel ?? `rex-agent-${childId}`;
      if (
        !label.endsWith(placementId) ||
        Buffer.byteLength(label) > 128 ||
        /[\u0000-\u001f\u007f-\u009f]/.test(label)
      )
        throw new Error("Invalid Rex agent label");
      if (sessionName || tabName) {
        const block = {
          flavor: "com.superlogical.terminal.shell",
          label,
          options: { shell: "none", command, cwd },
        };
        if (tabName) {
          const result = await api(parent, "session.new_window", {
            window_label: tabName,
            idempotency_key: placementId,
            layout: { block },
          });
          const pane = placed(await view(parent), parent).find(
            (p: Pane) =>
              p.windowId === result.window_id &&
              p.blockId === result.block_ids?.[0] &&
              p.label === label,
          );
          if (!pane) throw new Error("Rex task tab not found");
          return { ...pane, placement: "tab" as const };
        }
        const result = await run(parent.server, [
          "api",
          "call",
          "session.create",
          JSON.stringify({
            label: sessionName,
            idempotency_key: placementId,
            initial_windows: [
              { window_label: taskWindow(placementId), layout: { block } },
            ],
          }),
        ]);
        const session = { server: parent.server, sessionId: result.session_id };
        const blockId = result.initial_windows?.[0]?.block_ids?.[0];
        if (
          !session.sessionId ||
          session.sessionId === parent.sessionId ||
          !blockId
        )
          throw new Error("Rex did not create a dedicated task session");
        const pane = placed(await view(session), session).find(
          (p: Pane) => p.blockId === blockId && p.label === label,
        );
        if (!pane) throw new Error("Rex task block not found");
        return { ...pane, placement: "session" as const };
      }
      const result = await run(parent.server, [
        "do",
        "-s",
        parent.sessionId,
        "-b",
        parent.blockId,
        "process_start",
        "--args",
        JSON.stringify({ owner_id: childId, command, cwd, label }),
      ]);
      if (
        !result.window_id ||
        !result.layer_id ||
        result.block_ids?.length !== 1 ||
        !result.block_ids[0]
      )
        throw new Error("Rex launch did not confirm one floating pane");
      return {
        sessionId: parent.sessionId,
        server: parent.server,
        windowId: result.window_id,
        layerId: result.layer_id,
        blockId: result.block_ids[0],
        label,
      };
    },
    async reconcile(
      parent: Parent,
      childId: string,
      label = `rex-agent-${childId}`,
      placement?: Placement,
    ) {
      if (!label.endsWith(childId))
        throw new Error("Rex label does not identify this child");
      if (placement === "session") {
        const matches: Pane[] = [];
        for (const s of await sessions(parent.server)) {
          if (s.session_id === parent.sessionId) continue;
          const session = { server: parent.server, sessionId: s.session_id };
          const snapshot = await view(session);
          for (const p of placed(snapshot, session)) {
            if (p.label !== label) continue;
            const window = snapshot.windows.find(
              (w: any) => w.window_id === p.windowId,
            );
            if (window.label !== taskWindow(childId))
              throw new Error("Rex task window ownership changed");
            matches.push({ ...p, placement });
          }
        }
        if (matches.length > 1) throw new Error("Ambiguous Rex task session");
        return matches[0];
      }
      let snapshot;
      try {
        snapshot = await view(parent);
      } catch (error) {
        try {
          if (await sessionAbsent(parent)) return undefined;
        } catch {
          /* No absence proof. */
        }
        throw error;
      }
      const matches = placed(snapshot, parent).filter(
        (p: Pane) => p.label === label,
      );
      if (matches.length > 1) throw new Error("Ambiguous Rex child ownership");
      if (placement === "tab" && matches[0])
        return { ...matches[0], placement };
      return matches[0];
    },
    async inspect(pane) {
      try {
        if (!(await owned(pane))) return "gone";
        const process = await run(pane.server, [
          "block",
          "call",
          "-s",
          pane.sessionId,
          "-b",
          pane.blockId,
          "process",
        ]);
        if (process.last_exit != null && !process.child) return "gone";
        return "alive";
      } catch {
        try {
          if (await sessionAbsent(pane)) return "gone";
        } catch {
          /* No liveness proof. */
        }
        return "unknown";
      }
    },
    async reveal(pane) {
      if (!(await owned(pane))) throw new Error("Rex pane is gone");
      if (pane.placement === "tab") {
        await api(pane, "session.focus_block", { block_id: pane.blockId });
        return;
      }
      if (pane.placement === "session") {
        const clients = await run(pane.server, [
          "client",
          "ls",
          "-s",
          env.REX_BLOCK!,
          "--json",
        ]);
        const apps = clients.clients.filter((c: any) => c.info?.kind === "app");
        const client =
          env.REX_CLIENT || (apps.length === 1 && apps[0].client_id);
        if (!client) throw new Error("Select the task session in Rex");
        await api(pane, "session.focus_block", { block_id: pane.blockId });
        await run(pane.server, [
          "-C",
          client,
          "do",
          "session.select",
          "session_id=" + pane.sessionId,
          "--json",
        ]);
        return;
      }
      await api(pane, "session.set_layer_state", {
        layer_id: pane.layerId,
        state: "normal",
        focus: true,
      });
    },
    async close(pane) {
      try {
        const snapshot = await view(pane);
        if (!(await owned(pane, snapshot))) {
          // The worker can exit while its Leaf split keeps the task window alive.
          const remains = snapshot.windows.some(
            (w: any) => w.window_id === pane.windowId,
          );
          if (pane.placement === "session") {
            if (!remains)
              throw new Error("Cannot verify Rex task session ownership");
          } else if (pane.placement !== "tab" || !remains) return;
        }
      } catch (error) {
        try {
          if (await sessionAbsent(pane)) return;
        } catch {
          /* Preserve ownership uncertainty. */
        }
        throw error;
      }
      if (pane.placement === "tab") {
        await api(pane, "session.close_window", { window_id: pane.windowId });
        if (
          (await view(pane)).windows.some(
            (w: any) => w.window_id === pane.windowId,
          )
        )
          throw new Error("Rex tab closure was not confirmed");
        return;
      }
      if (pane.placement === "session") {
        await api(pane, "session.destroy");
        if (!(await sessionAbsent(pane)))
          throw new Error("Rex session closure was not confirmed");
        return;
      }
      await api(pane, "block.close", { block_id: pane.blockId });
      if (await owned(pane))
        throw new Error("Rex pane closure was not confirmed");
    },
    subscribe(parent, listener) {
      const child = (options.spawn ?? spawn)(
        binary,
        [
          "--autostart=false",
          "--server",
          parent.server,
          "events",
          "-s",
          parent.sessionId,
          "--json",
        ],
        { env, stdio: ["ignore", "pipe", "pipe"] },
      );
      let buffer = "",
        stopped = false;
      const notify = () => {
        if (!stopped) listener();
      };
      child.on("error", notify);
      child.on("close", notify);
      child.stderr?.resume();
      child.stdout?.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        if (buffer.length > 1024 * 1024) {
          buffer = "";
          notify();
          return;
        }
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          try {
            const event = JSON.parse(line);
            const item =
              event.type === "session_event" ? event.payload?.event : event;
            if (
              ["block_closed", "window_closed", "session_destroyed"].includes(
                item?.type,
              ) ||
              (item?.type === "block_event" &&
                ["child_exited", "process_changed"].includes(
                  item.payload?.name,
                ))
            )
              notify();
          } catch {
            notify();
          }
        }
      });
      return () => {
        stopped = true;
        child.kill();
      };
    },
  };
}
