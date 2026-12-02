import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";

type QuotaWindow = {
  id: string;
  usedPercent: number | null;
  resetsAt: string | null;
  windowSeconds: number | null;
};
type Report = {
  providers: { family: string; note?: string | null; windows: QuotaWindow[] }[];
};

function windowLabel(id: string) {
  return id === "weekly" ? "7d" : id;
}

function secondsToReset(window: QuotaWindow, now: number) {
  return window.resetsAt ? (Date.parse(window.resetsAt) - now) / 1000 : NaN;
}

function paceDelta(window: QuotaWindow, now: number): number | undefined {
  const { id, usedPercent } = window;
  const remaining = secondsToReset(window, now);
  const length =
    window.windowSeconds ??
    (id === "5h" ? 18_000 : id === "weekly" ? 604_800 : 0);
  if (
    usedPercent === null ||
    !Number.isFinite(usedPercent) ||
    !Number.isFinite(remaining) ||
    !Number.isFinite(length) ||
    remaining <= 0 ||
    remaining > length
  )
    return undefined;
  return Math.round(usedPercent - 100 * (1 - remaining / length));
}

export function formatWindow(window: QuotaWindow, now: number): string {
  const { id, usedPercent } = window;
  const label = windowLabel(id);
  if (usedPercent === null || !Number.isFinite(usedPercent))
    return `${label} unavailable`;

  const usage = `${label} ${Math.round(usedPercent)}% used`;
  const remaining = secondsToReset(window, now);
  if (!Number.isFinite(remaining) || remaining <= 0) return usage;

  const minutes = Math.ceil(remaining / 60);
  const reset =
    minutes >= 1440
      ? `${Math.floor(minutes / 1440)}d ${Math.floor(minutes / 60) % 24}h`
      : minutes >= 60
        ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
        : `${minutes}m`;
  const delta = paceDelta(window, now);
  if (delta === undefined) return `${usage} · resets in ${reset}`;
  const pace =
    delta === 0
      ? "on pace"
      : `${Math.abs(delta)}pp ${delta > 0 ? "ahead" : "behind"}`;
  return `${usage} (${pace}) · resets in ${reset}`;
}

export default function (pi: ExtensionAPI) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const controller = new AbortController();
  const { signal } = controller;
  let pending: Promise<string | undefined> | undefined;

  async function query(ctx: ExtensionContext, force: boolean) {
    try {
      const args = [
        "@piquota@",
        "claude",
        "codex",
        "--json",
        "--timeout",
        "8000",
      ];
      if (force) args.push("--force");
      const result = await pi.exec("@node@", args, {
        signal,
        timeout: 22_000,
        maxBuffer: 256 * 1024,
      });
      if (signal.aborted) return;
      if (result.code !== 0) throw new Error("Quota query failed");
      const { providers } = JSON.parse(result.stdout) as Report;
      const now = Date.now();
      const statuses: string[] = [];
      // Nerd Fonts: cod-sparkle and cod-terminal.
      const rows = [
        ["claude", "Claude", "\uec10"],
        ["codex", "Codex", "\uea85"],
      ].map(([family, label, icon]) => {
        const provider = providers.find(
          (provider) => provider.family === family,
        );
        if (provider?.note?.startsWith("last known values"))
          return `${label}: usage unavailable (last update failed)`;
        const windows = provider?.windows ?? [];
        const indicators = windows.flatMap((window) => {
          const delta = paceDelta(window, now);
          return delta
            ? [`${windowLabel(window.id)}${delta > 0 ? "+" : "−"}`]
            : [];
        });
        if (indicators.length) statuses.push(`${icon} ${indicators.join(" ")}`);
        return `${label}: ${windows.map((window) => formatWindow(window, now)).join(" | ") || "usage unavailable"}`;
      });
      ctx.ui.setStatus("quota", statuses.join(" · ") || undefined);
      return rows.join("\n");
    } catch {
      if (signal.aborted) return;
      ctx.ui.setStatus("quota", undefined);
      return "Claude/Codex usage unavailable";
    }
  }

  function refresh(ctx: ExtensionContext, force = false) {
    return (pending ??= query(ctx, force).finally(() => {
      pending = undefined;
    }));
  }

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    void refresh(ctx);
    timer = setInterval(() => void refresh(ctx), 120_000);
    timer.unref();
  });
  pi.on("session_shutdown", () => {
    clearInterval(timer);
    controller.abort();
  });
  pi.registerCommand("usage", {
    description: "Refresh and show Claude and Codex quota details",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") return;
      const details = await refresh(ctx, true);
      if (details && !signal.aborted) ctx.ui.notify(details, "info");
    },
  });
}
