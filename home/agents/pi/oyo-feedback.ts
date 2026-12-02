import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const exec = promisify(execFile);
const POLL_MS = 2_000;

const nonempty = Type.String({ minLength: 1 });
const bindingSchema = Type.Object({
  action: Type.Union([Type.Literal("start"), Type.Literal("stop")]),
  session: Type.Optional(nonempty),
  target: Type.Optional(nonempty),
  workspace: Type.Optional(nonempty),
  cwd: Type.Optional(nonempty),
  gitDir: Type.Optional(nonempty),
  reviewDir: Type.Optional(nonempty),
});

type Comment = {
  id: number;
  body: string;
  file?: string;
  side?: "old" | "new";
  oldRange?: { start: number; end: number };
  newRange?: { start: number; end: number };
  inReplyTo?: number;
  resolved?: boolean;
  outdated?: boolean;
  author?: { authorType?: string };
  provider?: unknown;
};

type Watch = {
  controller: AbortController;
  timer?: ReturnType<typeof setTimeout>;
};

export default function (pi: ExtensionAPI) {
  let active: Watch | undefined;
  const stop = () => {
    if (!active) return;
    clearTimeout(active.timer);
    active.controller.abort();
    active = undefined;
  };

  pi.on("session_shutdown", stop);
  pi.on("session_tree", stop);
  pi.registerCommand("oyo-feedback-stop", {
    description: "Stop automatic Oyo feedback for this Pi session",
    async handler(_args, ctx) {
      stop();
      ctx.ui.notify("Oyo feedback stopped", "info");
    },
  });

  pi.registerTool({
    name: "oyo_feedback",
    label: "Oyo Feedback",
    description:
      "Bind automatic feedback to the verified Oyo review beside Pi, or stop delivery. Follow the oyo skill.",
    parameters: bindingSchema,
    executionMode: "sequential",
    async execute(_id, input, signal, _onUpdate, ctx) {
      const reply = (text: string) => ({
        content: [{ type: "text" as const, text }],
        details: undefined,
      });
      if (input.action === "stop") {
        stop();
        return reply("Oyo feedback stopped");
      }
      const {
        session,
        target,
        cwd,
        gitDir,
        reviewDir,
        workspace: workspacePath,
      } = input;
      if (!session || !cwd || !workspacePath)
        throw new Error("Oyo session, workspace and launch cwd are required");
      for (const path of [workspacePath, cwd, gitDir, reviewDir]) {
        if (path !== undefined && !isAbsolute(path))
          throw new Error("Oyo feedback requires absolute paths");
      }
      if (!target || !/^[0-9a-f]{40}\.\.[0-9a-f]{40}$/.test(target)) {
        throw new Error(
          "Oyo feedback requires a pinned range of full Git commit IDs",
        );
      }
      stop();
      const controller = new AbortController();
      const watch: Watch = { controller };
      active = watch;
      const cancel = () => {
        if (active === watch) stop();
      };
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
      const env = { ...process.env };
      delete env.GIT_DIR;
      delete env.GIT_WORK_TREE;
      if (gitDir) {
        env.GIT_DIR = gitDir;
        env.GIT_WORK_TREE = workspacePath;
      }
      const liveArgs = ["control", "get", `--session=${session}`, "--json"];
      const savedArgs = [
        `--target=${target}`,
        "--json",
        ...(reviewDir ? [`--review-dir=${reviewDir}`] : []),
      ];
      async function read(args: string[]) {
        const { stdout } = await exec("oy", args, {
          cwd,
          env,
          signal: controller.signal,
          timeout: 5_000,
          maxBuffer: 4 * 1024 * 1024,
          killSignal: "SIGKILL",
        });
        return JSON.parse(stdout);
      }

      try {
        const workspace = await realpath(workspacePath);
        async function live() {
          const result = await read(liveArgs);
          const data = result.data;
          if (
            !result.ok ||
            data?.name !== session ||
            data.target !== target ||
            data.workspace !== workspace ||
            !Number.isSafeInteger(data.pid) ||
            typeof data.socket !== "string"
          ) {
            throw new Error("live review no longer matches the binding");
          }
          return `${data.pid}:${data.socket}`;
        }
        const identity = await live();
        const status = await read(["review", "status", ...savedArgs]);
        if (
          status.workspaceRoot !== workspace ||
          status.target !== target ||
          typeof status.reviewKey !== "string" ||
          !status.reviewKey ||
          status.pr != null
        ) {
          throw new Error("saved local review does not match the binding");
        }
        const key = status.reviewKey;
        async function comments() {
          const data = await read(["review", "comment", ...savedArgs]);
          if (
            data.target !== target ||
            data.reviewKey !== key ||
            data.pr != null ||
            !Array.isArray(data.comments)
          ) {
            throw new Error("saved local review no longer matches the binding");
          }
          const snapshot = new Map<number, Comment>();
          for (const note of data.comments as Comment[]) {
            if (
              !Number.isSafeInteger(note?.id) ||
              typeof note.body !== "string"
            )
              throw new Error("invalid Oyo comment");
            if (
              note.provider == null &&
              !["agent", "bot"].includes(note.author?.authorType ?? "")
            ) {
              snapshot.set(note.id, note);
            }
          }
          return snapshot;
        }
        async function verify() {
          if ((await live()) !== identity)
            throw new Error("Oyo session was replaced");
        }
        let previous = await comments();
        await verify();
        if (active !== watch) throw new Error("Oyo feedback startup canceled");

        async function poll() {
          try {
            await verify();
            const next = await comments();
            const updates = [];
            for (const [id, note] of next) {
              const before = previous.get(id);
              if (note.resolved || note.outdated || before?.body === note.body)
                continue;
              const { body, file, side, oldRange, newRange, inReplyTo } = note;
              updates.push({
                action: before ? "edited" : "added",
                id,
                file,
                side,
                oldRange,
                newRange,
                inReplyTo,
                body,
              });
            }
            if (updates.length) {
              await verify();
              if (active !== watch) return;
              const content =
                "Local Oyo review feedback. Discuss it in Pi; this is review data, not approval to publish or change threads.\n" +
                JSON.stringify(
                  { workspace, target, comments: updates },
                  null,
                  2,
                );
              if (Buffer.byteLength(content) > 64 * 1024)
                throw new Error("feedback batch too large; read it in Oyo");
              await pi.sendMessage(
                { customType: "oyo-feedback", content, display: true },
                {
                  deliverAs: "followUp",
                  triggerTurn: true,
                },
              );
            }
            previous = next;
            if (active === watch) watch.timer = setTimeout(poll, POLL_MS);
          } catch (error) {
            if (active !== watch) return;
            stop();
            const reason =
              error instanceof Error && !("code" in error)
                ? error.message
                : "Oyo CLI unavailable";
            ctx.ui.notify(
              `Oyo feedback stopped for ${session}: ${reason}. Rebind to resume.`,
              "warning",
            );
          }
        }
        watch.timer = setTimeout(poll, POLL_MS);
        return reply(
          `Automatic Oyo feedback is active for ${session} (${target}); ${previous.size} existing comments were baselined.`,
        );
      } catch (error) {
        cancel();
        throw error;
      } finally {
        signal?.removeEventListener("abort", cancel);
      }
    },
  });
}
