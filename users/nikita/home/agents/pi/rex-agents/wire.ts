import { timingSafeEqual } from "node:crypto";
import type { Socket } from "node:net";
import type { ChildState, Identity } from "./types.ts";

export const MAX_FRAME = 1024 * 1024;
export const TIMEOUT = 3000;
export const MAX_PENDING = 64;
export type Frame = Record<string, unknown>;
export const object = (value: unknown): value is Frame =>
  !!value && typeof value === "object" && !Array.isArray(value);
export const text = (value: unknown, max = 512): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  Buffer.byteLength(value) <= max;
export function sameIdentity(value: unknown, expected: Identity): boolean {
  if (!object(value)) return false;
  return (
    ["childId", "parentSessionId", "childSessionId", "token"] as const
  ).every((key) => {
    if (!text(value[key])) return false;
    const a = Buffer.from(value[key]);
    const b = Buffer.from(expected[key]);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}
export function validState(
  value: unknown,
  identity: Identity,
): value is ChildState {
  return (
    object(value) &&
    sameIdentity(value, identity) &&
    text(value.sessionFile, 8192) &&
    object(value.model) &&
    text(value.model.provider) &&
    text(value.model.id) &&
    Array.isArray(value.tools) &&
    value.tools.every((t) => text(t)) &&
    typeof value.busy === "boolean" &&
    Array.isArray(value.turns) &&
    value.turns.every(
      (t) =>
        object(t) &&
        text(t.id) &&
        text(t.commandId) &&
        [
          "queued",
          "running",
          "completed",
          "failed",
          "cancelled",
          "unknown",
        ].includes(String(t.status)) &&
        (t.result === undefined || typeof t.result === "string") &&
        (t.error === undefined || typeof t.error === "string") &&
        (t.truncated === undefined || typeof t.truncated === "boolean"),
    )
  );
}

// Newline-delimited UTF-8 JSON; both buffered input and pending output are bounded.
export function channel(
  socket: Socket,
  receive: (frame: Frame) => void,
  closed: (error: Error) => void,
) {
  let pending = Buffer.alloc(0);
  let ended = false;
  let reason = new Error("Child disconnected");
  function fail(message: string) {
    reason = new Error(message);
    socket.destroy();
  }
  socket.on("error", () => {
    reason = new Error("Socket error");
  });
  socket.on("close", () => {
    if (!ended) {
      ended = true;
      closed(reason);
    }
  });
  socket.on("data", (chunk: Buffer) => {
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] !== 10) continue;
      const part = chunk.subarray(start, i);
      if (pending.length + part.length > MAX_FRAME)
        return fail("Frame too large");
      const data = pending.length ? Buffer.concat([pending, part]) : part;
      pending = Buffer.alloc(0);
      start = i + 1;
      try {
        const frame: unknown = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(data),
        );
        if (!object(frame)) return fail("Invalid frame");
        receive(frame);
      } catch {
        return fail("Invalid frame");
      }
      if (socket.destroyed) return;
    }
    const tail = chunk.subarray(start);
    if (pending.length + tail.length > MAX_FRAME)
      return fail("Frame too large");
    if (tail.length) pending = Buffer.concat([pending, tail]);
  });
  return {
    send(frame: Frame) {
      if (socket.destroyed) return false;
      const data = JSON.stringify(frame) + "\n";
      const size = Buffer.byteLength(data);
      if (size > MAX_FRAME || socket.writableLength + size > 2 * MAX_FRAME) {
        fail("Write queue exceeded");
        return false;
      }
      socket.write(data);
      return true;
    },
    fail,
  };
}
