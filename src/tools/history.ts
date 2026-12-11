import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Dispatch, SetStateAction } from "react";
import { newRecordId, readToolText, removeToolFiles, writeToolBytes, writeToolText } from "./api";

// ── Per-tool history ─────────────────────────────────────────────────────────
// Each tool keeps a `{ version: 1, records: [...] }` index (newest first) under
// `tools/history/`, with Muse's file names so old Muse history can be copied in.
// Image tools also write files next to their index; a record lists them via
// `filesOf` so deleting / trimming a record removes its images too.

export const HISTORY_MAX_RECORDS = 100;

export interface HistoryBase {
  id: string;
  timestamp: string; // ISO 8601
}

export interface HistoryFileWrite {
  /** Relative to `tools/`. */
  path: string;
  data: Blob | ArrayBuffer | Uint8Array;
}

export interface HistoryConfig<R extends HistoryBase> {
  /** Index file, relative to `tools/` (e.g. `history/text_converter_history.json`). */
  indexPath: string;
  /** Extra files a record owns, relative to `tools/`. */
  filesOf?: (record: R) => string[];
  /** Records with the same key collapse into one (the newest wins). */
  dedupeKey?: (record: R) => string;
}

export interface ToolHistory<R extends HistoryBase> {
  records: R[];
  loaded: boolean;
  add: (
    fields: Omit<R, "id" | "timestamp">,
    files?: (id: string) => HistoryFileWrite[],
    extra?: (id: string) => Partial<R>,
  ) => Promise<R | null>;
  remove: (id: string) => Promise<void>;
  clear: () => Promise<void>;
}

type Store = {
  records: HistoryBase[];
  loaded: boolean;
  loading: Promise<void> | null;
  listeners: Set<() => void>;
  snapshot: { records: HistoryBase[]; loaded: boolean };
};

const stores = new Map<string, Store>();

function storeFor(path: string): Store {
  let store = stores.get(path);
  if (!store) {
    store = {
      records: [],
      loaded: false,
      loading: null,
      listeners: new Set(),
      snapshot: { records: [], loaded: false },
    };
    stores.set(path, store);
  }
  return store;
}

function publish(store: Store, records: HistoryBase[], loaded = store.loaded) {
  store.records = records;
  store.loaded = loaded;
  store.snapshot = { records, loaded };
  for (const listener of store.listeners) listener();
}

function ensureLoaded(path: string): void {
  const store = storeFor(path);
  if (store.loaded || store.loading) return;
  store.loading = (async () => {
    try {
      const raw = await readToolText(path);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      const records =
        parsed &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { records?: unknown }).records)
          ? ((parsed as { records: HistoryBase[] }).records.filter(
              (record) => record && typeof record.id === "string",
            ) as HistoryBase[])
          : [];
      publish(store, records, true);
    } catch {
      publish(store, [], true);
    } finally {
      store.loading = null;
    }
  })();
}

async function persist(path: string, records: HistoryBase[]): Promise<void> {
  await writeToolText(path, JSON.stringify({ version: 1, records }, null, 2));
}

const EMPTY_CONFIG: HistoryConfig<HistoryBase> = { indexPath: "" };

/** Shared, persisted history for one tool. Pass `null` for tools without one. */
export function useToolHistory<R extends HistoryBase>(
  config: HistoryConfig<R> | null,
): ToolHistory<R> | null {
  const active = config ?? (EMPTY_CONFIG as unknown as HistoryConfig<R>);
  const path = active.indexPath;
  const store = path ? storeFor(path) : null;

  useEffect(() => {
    if (path) ensureLoaded(path);
  }, [path]);

  const snapshot = useSyncExternalStore(
    (listener) => {
      if (!store) return () => undefined;
      store.listeners.add(listener);
      return () => store.listeners.delete(listener);
    },
    () => store?.snapshot ?? null,
  );

  return useMemo(() => {
    if (!store || !snapshot) return null;
    const filesOf = (record: HistoryBase) => active.filesOf?.(record as R) ?? ([] as string[]);

    return {
      records: snapshot.records as R[],
      loaded: snapshot.loaded,
      async add(fields, files, extra) {
        if (store.loading) await store.loading;
        const id = newRecordId();
        try {
          for (const file of files?.(id) ?? []) await writeToolBytes(file.path, file.data);
        } catch (error) {
          console.error("tools: failed to write history files", error);
          return null;
        }
        const record = {
          id,
          timestamp: new Date().toISOString(),
          ...fields,
          ...(extra?.(id) ?? {}),
        } as R;
        const key = active.dedupeKey;
        const duplicates = key
          ? store.records.filter((item) => key(item as R) === key(record))
          : [];
        const kept = store.records.filter((item) => !duplicates.includes(item));
        const next = [record, ...kept];
        const overflow = next.slice(HISTORY_MAX_RECORDS);
        publish(store, next.slice(0, HISTORY_MAX_RECORDS));
        try {
          await persist(path, store.records);
          await removeToolFiles([...duplicates, ...overflow].flatMap(filesOf));
        } catch (error) {
          console.error("tools: failed to save history", error);
        }
        return record;
      },
      async remove(id) {
        const record = store.records.find((item) => item.id === id);
        publish(
          store,
          store.records.filter((item) => item.id !== id),
        );
        try {
          await persist(path, store.records);
          if (record) await removeToolFiles(filesOf(record));
        } catch (error) {
          console.error("tools: failed to delete history record", error);
        }
      },
      async clear() {
        const all = store.records;
        publish(store, []);
        try {
          await persist(path, []);
          await removeToolFiles(all.flatMap(filesOf));
        } catch (error) {
          console.error("tools: failed to clear history", error);
        }
      },
    } satisfies ToolHistory<R>;
  }, [store, snapshot, path, active]);
}

// ── In-memory tool state ─────────────────────────────────────────────────────
// Switching tools (or tabs) unmounts the tool view; keep what the user typed so
// coming back finds it where they left it. Session-only, never written to disk.

const memory = new Map<string, unknown>();

export function useToolState<T>(
  key: string,
  initial: T | (() => T),
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() =>
    memory.has(key)
      ? (memory.get(key) as T)
      : typeof initial === "function"
        ? (initial as () => T)()
        : initial,
  );
  useEffect(() => {
    memory.set(key, value);
  }, [key, value]);
  return [value, setValue];
}

/** Read a remembered value outside React (e.g. to release an object URL). */
export function peekToolState<T>(key: string): T | undefined {
  return memory.get(key) as T | undefined;
}
