import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { foldManagedBranch } from "./ledger.ts";
import type { Bootstrap, ChildState, RecordState } from "./types.ts";
import { object, text } from "./wire.ts";

export type NativeSession = {
  getSessionId(): string;
  getCwd(): string;
  getBranch(): readonly any[];
};
export type NativeSessionFactory = (
  cwd: string,
  entries: unknown[],
) => NativeSession;

const MAX_FILE = 64 * 1024 * 1024;
const MAX_LINE = 8 * 1024 * 1024;

async function sameDirectory(left: string, right: string) {
  if (resolve(left) === resolve(right)) return true;
  return (await realpath(left)) === (await realpath(right));
}

async function readEntries(path: string): Promise<unknown[]> {
  if (!isAbsolute(path)) throw new Error();
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_FILE)
      throw new Error();
    const chunks: Buffer[] = [];
    let size = 0;
    while (true) {
      const chunk = Buffer.alloc(Math.min(64 * 1024, MAX_FILE + 1 - size));
      const { bytesRead } = await file.read(chunk);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > MAX_FILE) throw new Error();
      chunks.push(chunk.subarray(0, bytesRead));
    }
    const bytes = Buffer.concat(chunks);
    const entries: unknown[] = [];
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for (let start = 0; start < bytes.length; ) {
      const end = bytes.indexOf(10, start);
      const next = end === -1 ? bytes.length : end;
      if (next - start > MAX_LINE) throw new Error();
      const value: unknown = JSON.parse(
        decoder.decode(bytes.subarray(start, next)),
      );
      if (!object(value)) throw new Error();
      entries.push(value);
      start = next + 1;
    }
    return entries;
  } finally {
    await file.close();
  }
}

export function createRecovery(
  openMemory: NativeSessionFactory,
): (
  record: RecordState,
) => Promise<{ state: ChildState; bootstrap: Bootstrap }> {
  return async (record) => {
    try {
      if (!record.sessionFile) throw new Error();
      const entries = await readEntries(record.sessionFile);
      const header = entries[0];
      if (
        !object(header) ||
        header.type !== "session" ||
        header.version !== 3 ||
        header.id !== record.identity.childSessionId ||
        !text(header.cwd, 8192) ||
        !isAbsolute(header.cwd) ||
        !(await sameDirectory(header.cwd, record.cwd))
      )
        throw new Error();
      const ids = new Set<string>();
      for (const entry of entries.slice(1)) {
        if (
          !object(entry) ||
          !text(entry.type) ||
          entry.type === "session" ||
          !text(entry.id) ||
          ids.has(entry.id) ||
          !text(entry.timestamp) ||
          (entry.parentId !== null &&
            (!text(entry.parentId) || !ids.has(entry.parentId)))
        )
          throw new Error();
        ids.add(entry.id);
      }
      const session = openMemory(record.cwd, entries);
      if (
        session.getSessionId() !== record.identity.childSessionId ||
        resolve(session.getCwd()) !== resolve(record.cwd)
      )
        throw new Error();
      const { bootstrap, model, commands } = foldManagedBranch(
        session.getBranch(),
        record,
      );
      if (!bootstrap || !model) throw new Error();
      const turns = [...commands.values()].flatMap((command) =>
        command.turn ? [command.turn] : [],
      );
      for (const turn of turns) {
        if (turn.status === "queued" || turn.status === "running") {
          turn.status = "unknown";
          turn.error = "Child execution interrupted; not replayed";
          delete turn.result;
        }
      }
      return {
        bootstrap,
        state: {
          ...record.identity,
          sessionFile: record.sessionFile,
          model,
          thinking: record.thinking,
          tools: [...bootstrap.tools],
          turns,
          busy: false,
        },
      };
    } catch {
      throw new Error("Native child session recovery rejected");
    }
  };
}
