import { createConnection } from "node:net";
import { randomUUID } from "node:crypto";
import { VERSION } from "./types.ts";
import type {
  ChildClient,
  ChildState,
  ClientEvent,
  Command,
  Identity,
} from "./types.ts";
import {
  channel,
  MAX_PENDING,
  object,
  text,
  TIMEOUT,
  validState,
} from "./wire.ts";

export async function connectChild(input: {
  socketPath: string;
  identity: Identity;
  timeoutMs?: number;
}): Promise<ChildClient> {
  const timeout = input.timeoutMs ?? TIMEOUT;
  if (!Number.isFinite(timeout) || timeout <= 0)
    throw new Error("Invalid timeout");
  const deadline = Date.now() + timeout;
  for (;;) {
    try {
      return await connect(
        input.socketPath,
        input.identity,
        Math.max(1, deadline - Date.now()),
        timeout,
      );
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !["ENOENT", "ECONNREFUSED"].includes(
          String((error as NodeJS.ErrnoException).code),
        ) ||
        Date.now() >= deadline
      )
        throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(25, Math.max(1, deadline - Date.now()))),
      );
    }
  }
}

function connect(
  path: string,
  identity: Identity,
  startupTimeout: number,
  requestTimeout: number,
): Promise<ChildClient> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path);
    let state: ChildState;
    let ready = false;
    let disconnected = false;
    const listeners = new Set<(event: ClientEvent) => void>();
    const pending = new Map<
      string,
      {
        resolve: (value: unknown) => void;
        reject: (error: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >();
    const notify = (event: ClientEvent) => {
      for (const listener of listeners) {
        try {
          listener(event);
        } catch {
          /* Isolate subscribers. */
        }
      }
    };
    const timer = setTimeout(
      () => wire.fail("Child readiness timeout"),
      startupTimeout,
    );
    socket.once("error", (error) => {
      if (!ready) reject(error);
    });
    const wire = channel(
      socket,
      (frame) => {
        if (!ready) {
          if (
            frame.type !== "ready" ||
            frame.version !== VERSION ||
            !validState(frame.state, identity)
          )
            return wire.fail("Invalid child readiness");
          state = frame.state;
          ready = true;
          clearTimeout(timer);
          resolve(client);
          return;
        }
        if (frame.type === "state" && validState(frame.state, identity)) {
          state = frame.state;
          notify({ type: "state", state: structuredClone(state) });
        } else if (
          frame.type === "response" &&
          text(frame.id) &&
          typeof frame.ok === "boolean"
        ) {
          const request = pending.get(frame.id);
          if (!request) return wire.fail("Unexpected response");
          clearTimeout(request.timer);
          pending.delete(frame.id);
          if (frame.ok) request.resolve(frame.result);
          else
            request.reject(
              new Error(
                text(frame.error) ? frame.error : "Child request rejected",
              ),
            );
        } else wire.fail("Invalid child frame");
      },
      (error) => {
        disconnected = true;
        clearTimeout(timer);
        if (!ready) reject(error);
        for (const request of pending.values()) {
          clearTimeout(request.timer);
          request.reject(error);
        }
        pending.clear();
        notify({ type: "disconnected", error: error.message });
      },
    );
    function request(
      method: string,
      message?: string,
      commandId?: string,
    ): Promise<unknown> {
      if (socket.destroyed || disconnected)
        return Promise.reject(new Error("Child disconnected"));
      if (pending.size >= MAX_PENDING)
        return Promise.reject(new Error("Too many pending requests"));
      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => wire.fail("Child request timeout"),
          requestTimeout,
        );
        pending.set(id, { resolve, reject, timer });
        wire.send({ type: "request", id, method, message, commandId });
      });
    }
    const client: ChildClient = {
      get state() {
        return structuredClone(state);
      },
      async status() {
        const result = await request("status");
        if (!validState(result, identity)) {
          wire.fail("Invalid status");
          throw new Error("Invalid status");
        }
        state = result;
        return structuredClone(state);
      },
      async command(method: Command, message: string | undefined, id: string) {
        const result = await request(method, message, id);
        if (
          !object(result) ||
          typeof result.accepted !== "boolean" ||
          (result.turnId !== undefined && !text(result.turnId))
        ) {
          wire.fail("Invalid command receipt");
          throw new Error("Invalid command receipt");
        }
        return result as { accepted: boolean; turnId?: string };
      },
      subscribe(listener) {
        listeners.add(listener);
        if (disconnected)
          listener({ type: "disconnected", error: "Child disconnected" });
        return () => listeners.delete(listener);
      },
      close() {
        socket.destroy();
      },
    };
    socket.once("connect", () =>
      wire.send({ type: "hello", version: VERSION, identity }),
    );
  });
}
