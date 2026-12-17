import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  async function rex(...args: string[]) {
    const dir = process.env.REX_BIN_DIR;
    const { code, stdout, stderr } = await pi.exec(
      dir ? join(dir, "rex") : "rex",
      args,
    );
    if (code !== 0) throw new Error(stderr.trim() || `rex exited with ${code}`);
    return stdout;
  }

  pi.registerCommand("fork-rex", {
    description: "Fork this conversation in the next Rex tab",
    async handler(_args, ctx) {
      const block = process.env.REX_BLOCK;
      if (!block) return ctx.ui.notify("Run /fork-rex inside Rex.", "error");

      await ctx.waitForIdle();
      const file = ctx.sessionManager.getSessionFile();
      if (!file || !existsSync(file)) {
        return ctx.ui.notify("Nothing saved to fork yet.", "warning");
      }

      const source = JSON.parse(await rex("whoami", "--json"));
      if (source.block_id !== block || !source.window_id) {
        return ctx.ui.notify("Could not locate this pane in Rex.", "error");
      }

      const tab = JSON.parse(
        await rex(
          "run",
          "-s",
          block,
          "-c",
          ctx.cwd,
          "--json",
          "--",
          "pi",
          "--fork",
          file,
        ),
      );
      try {
        await rex("window", "move", tab.window_id, "--after", source.window_id);
      } catch (error) {
        ctx.ui.notify(
          `Fork tab opened but could not be moved: ${error}`,
          "warning",
        );
      }
    },
  });
}
