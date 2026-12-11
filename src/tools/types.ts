import { useEffect, useEffectEvent, useRef } from "react";
import type { HistoryBase, HistoryConfig, ToolHistory } from "./history";

export interface RestoreRequest<R> {
  record: R;
  nonce: number;
}

export interface ToolViewProps<R extends HistoryBase = HistoryBase> {
  history: ToolHistory<R> | null;
  restore: RestoreRequest<R> | null;
}

export interface HistoryItemView {
  title: string;
  detail?: string;
  badges?: string[];
  mono?: boolean;
  /** An image the record owns, relative to `tools/`. */
  thumbnail?: { path: string; mime: string; checker?: boolean };
}

export interface ToolHistorySpec<R extends HistoryBase> {
  config: HistoryConfig<R>;
  /** Shown when the history is empty: when records get saved. */
  emptyHint: string;
  describe: (record: R) => HistoryItemView;
}

/** Apply a history record once per restore request (keyed by its nonce). */
export function useRestore<R>(restore: RestoreRequest<R> | null, apply: (record: R) => void) {
  const applied = useRef<number | null>(null);
  const onRestore = useEffectEvent(apply);
  useEffect(() => {
    if (!restore || applied.current === restore.nonce) return;
    applied.current = restore.nonce;
    onRestore(restore.record);
  }, [restore]);
}

/** First non-empty line, trimmed and shortened for list titles. */
export function firstLine(text: string, max = 80): string {
  const line =
    text
      .split("\n")
      .find((item) => item.trim())
      ?.trim() ?? "";
  return line.length > max ? `${line.slice(0, max)}…` : line;
}
