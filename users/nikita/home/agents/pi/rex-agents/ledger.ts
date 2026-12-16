import { CHILD_ENTRY, TURN_ENTRY, IDLE_ENTRY, VERSION } from "./types.ts";
import type { Bootstrap, ChildState, Identity, Turn } from "./types.ts";
import { object, sameIdentity, text } from "./wire.ts";

export type CommandRecord = {
  version: 1;
  commandId: string;
  hash: string;
  receipt?: { accepted: boolean; turnId?: string };
  error?: string;
  turn?: Turn;
};
const PREVIEW = 256 * 1024;

export function interruptTurn(turn: Turn | undefined, reason: string): boolean {
  if (turn?.status !== "queued" && turn?.status !== "running") return false;
  turn.status = "unknown";
  turn.error = `${reason}; not replayed`;
  delete turn.result;
  return true;
}

function validCommandRecord(data: unknown): data is CommandRecord {
  if (
    !object(data) ||
    data.version !== VERSION ||
    !text(data.commandId, 128) ||
    typeof data.hash !== "string" ||
    !/^[0-9a-f]{64}$/.test(data.hash)
  )
    return false;
  if (data.error !== undefined)
    return (
      text(data.error, PREVIEW) &&
      data.receipt === undefined &&
      data.turn === undefined
    );
  const receipt = data.receipt;
  if (
    receipt !== undefined &&
    (!object(receipt) ||
      typeof receipt.accepted !== "boolean" ||
      (receipt.turnId !== undefined && !text(receipt.turnId)))
  )
    return false;
  if (data.turn === undefined) return true;
  const turn = data.turn;
  return (
    object(turn) &&
    text(turn.id) &&
    turn.commandId === data.commandId &&
    (receipt === undefined ||
      (receipt.accepted === true && receipt.turnId === turn.id)) &&
    [
      "queued",
      "running",
      "completed",
      "failed",
      "cancelled",
      "unknown",
    ].includes(String(turn.status)) &&
    ["result", "error"].every(
      (key) =>
        turn[key] === undefined ||
        (typeof turn[key] === "string" &&
          Buffer.byteLength(turn[key]) <= PREVIEW),
    ) &&
    (turn.truncated === undefined || typeof turn.truncated === "boolean")
  );
}

export function foldManagedBranch(
  entries: readonly unknown[],
  expectedPins: {
    identity: Identity;
    model: string | ChildState["model"];
    tools: readonly string[];
    thinking?: string;
    expectedPrompt?: string;
  },
): {
  bootstrap: Bootstrap | undefined;
  model: ChildState["model"] | undefined;
  commands: Map<string, CommandRecord>;
  idleSince: number | undefined;
} {
  let bootstrap: Bootstrap | undefined;
  let model: ChildState["model"] | undefined;
  const commands = new Map<string, CommandRecord>();
  let idleSince: number | undefined;
  for (const entry of entries) {
    if (!object(entry)) throw new Error("Invalid stored child entry");
    if (entry.type !== "custom") continue;
    const data = entry.data;
    if (entry.customType === CHILD_ENTRY) {
      if (
        !object(data) ||
        data.version !== VERSION ||
        !object(data.bootstrap) ||
        !sameIdentity(data.bootstrap, expectedPins.identity) ||
        !text(data.bootstrap.socketPath, 8192) ||
        !/^\/tmp\/pi-rex-[0-9a-f-]{36}\.sock$/i.test(
          data.bootstrap.socketPath,
        ) ||
        !text(data.bootstrap.systemPrompt, PREVIEW) ||
        (expectedPins.expectedPrompt !== undefined &&
          data.bootstrap.systemPrompt !== expectedPins.expectedPrompt) ||
        (data.bootstrap.name !== undefined && !text(data.bootstrap.name)) ||
        !Array.isArray(data.bootstrap.tools) ||
        data.bootstrap.tools.length > 128 ||
        !data.bootstrap.tools.every((tool: unknown) => text(tool, 128)) ||
        new Set(data.bootstrap.tools).size !== data.bootstrap.tools.length ||
        JSON.stringify(data.bootstrap.tools) !==
          JSON.stringify(expectedPins.tools) ||
        !object(data.model) ||
        !text(data.model.provider) ||
        !text(data.model.id) ||
        (typeof expectedPins.model === "string"
          ? `${data.model.provider}/${data.model.id}` !== expectedPins.model
          : data.model.provider !== expectedPins.model.provider ||
            data.model.id !== expectedPins.model.id) ||
        (data.thinking !== undefined && data.thinking !== expectedPins.thinking)
      )
        throw new Error("Stored child identity or configuration mismatch");
      bootstrap = structuredClone(data.bootstrap) as Bootstrap;
      idleSince = undefined;
      model = { provider: data.model.provider, id: data.model.id };
    } else if (entry.customType === TURN_ENTRY && bootstrap) {
      if (!validCommandRecord(data))
        throw new Error("Invalid stored child turn");
      commands.set(data.commandId, structuredClone(data));
    } else if (entry.customType === IDLE_ENTRY && bootstrap) {
      if (
        !object(data) ||
        data.version !== VERSION ||
        (data.since !== null &&
          (!Number.isSafeInteger(data.since) || (data.since as number) < 0))
      )
        throw new Error("Invalid stored child idle deadline");
      idleSince = data.since === null ? undefined : (data.since as number);
    }
  }
  return { bootstrap, model, commands, idleSince };
}
