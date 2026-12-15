import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { chmod, lstat, unlink } from "node:fs/promises";
import register from "./rex-agents/index.ts";
import { channel } from "./rex-agents/wire.ts";

// Opt-in native-Pi test controller; not deployed by Home Manager.
export default async function (pi: ExtensionAPI) {
  const path = process.env.PI_REX_AGENTS_TEST_SOCKET;
  if (!path?.startsWith("/tmp/pi-rex-e2e-"))
    throw new Error("Missing E2E controller socket");
  const tools = new Map<string, any>();
  const wrapped = new Proxy(pi, {
    get(target, key) {
      if (key === "registerTool")
        return (tool: any) => {
          tools.set(tool.name, tool);
          target.registerTool(tool);
        };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  await register(wrapped);
  const instanceId = randomUUID();
  let treeEvents = 0;
  pi.registerCommand("rex-e2e-tree", {
    description: "Exercise parent tree navigation",
    handler: async (_args, ctx) => {
      const leaf = ctx.sessionManager.getLeafId();
      if (!leaf) throw new Error("Missing native leaf");
      pi.appendEntry("rex-e2e-marker", {});
      if ((await ctx.navigateTree(leaf, { summarize: false })).cancelled)
        throw new Error("Tree navigation cancelled");
    },
  });
  pi.on("session_tree", (_event, ctx) => {
    context = ctx;
    treeEvents++;
  });
  let context: ExtensionContext,
    owner: { dev: number; ino: number } | undefined;
  const sockets = new Set<import("node:net").Socket>();
  let stopped = false;
  const server = createServer((socket) => {
    sockets.add(socket);
    const wire = channel(
      socket,
      (frame) => {
        void (async () => {
          try {
            if (stopped) throw new Error("Controller stopped");
            if (frame.method === "ping") {
              const messages = context.sessionManager
                .getBranch()
                .filter((e) => e.type === "message")
                .map((e: any) => e.message);
              wire.send({
                id: frame.id,
                result: {
                  instanceId,
                  treeEvents,
                  mode: context.mode,
                  sessionId: context.sessionManager.getSessionId(),
                  idle: context.isIdle(),
                  completions: context.sessionManager
                    .getBranch()
                    .filter(
                      (e) =>
                        e.type === "custom_message" &&
                        e.customType === "rex-agent-completed",
                    )
                    .map((e: any) => e.details),
                  lifecycle: context.sessionManager
                    .getBranch()
                    .filter(
                      (e) =>
                        e.type === "custom_message" &&
                        e.customType === "rex-agent-lifecycle",
                    )
                    .map((e: any) => e.details),
                  answers: messages
                    .filter((m) => m.role === "assistant")
                    .map((m) =>
                      m.content
                        .filter((p: any) => p.type === "text")
                        .map((p: any) => p.text)
                        .join(""),
                    ),
                },
              });
            } else {
              const tool = tools.get(String(frame.method));
              if (!tool) throw new Error("Unknown test operation");
              const result = await tool.execute(
                String(frame.id),
                frame.params ?? {},
                new AbortController().signal,
                () => {},
                context,
              );
              wire.send({ id: frame.id, result: result.details });
            }
          } catch (error) {
            wire.send({
              id: frame.id,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        })();
      },
      () => sockets.delete(socket),
    );
  });
  pi.on("session_start", async (_event, ctx) => {
    context = ctx;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(path, () => resolve());
    });
    await chmod(path, 0o600);
    owner = await lstat(path);
  });
  pi.on("session_shutdown", async () => {
    stopped = true;
    for (const socket of sockets) socket.destroy();
    if (owner) {
      try {
        const stat = await lstat(path);
        if (stat.dev === owner.dev && stat.ino === owner.ino)
          await unlink(path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    if (server.listening)
      await new Promise<void>((resolve) => server.close(() => resolve()));
  });
}
