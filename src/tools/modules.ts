import { useEffect, useState } from "react";
import type { ComponentType } from "react";
import type { HistoryBase } from "./history";
import type { ToolId } from "./registry";
import type { ToolViewProps } from "./types";

// Each tool view is its own chunk, loaded the first time it is opened, so KaTeX,
// the QR renderer and the background-removal runtime stay out of startup.

export type ToolView = ComponentType<ToolViewProps<HistoryBase>>;

/** Views are typed by their own record; the shell only passes records through. */
const view = <R extends HistoryBase>(module: { default: ComponentType<ToolViewProps<R>> }) =>
  module.default as unknown as ToolView;

const LOADERS: Record<ToolId, () => Promise<ToolView>> = {
  case: () => import("./views/CaseConverter").then(view),
  diff: () => import("./views/DiffViewer").then(view),
  stats: () => import("./views/TextStats").then(view),
  bibtex: () => import("./views/BibtexConverter").then(view),
  format: () => import("./views/FormatConverter").then(view),
  color: () => import("./views/ColorScheme").then(view),
  latex: () => import("./views/LatexToPng").then(view),
  table: () => import("./views/TableGenerator").then(view),
  removebg: () => import("./views/RemoveBg").then(view),
  printer: () => import("./views/Printer").then(view),
  qrcode: () => import("./views/QrCode").then(view),
};

const loaded = new Map<ToolId, ToolView>();
const pending = new Map<ToolId, Promise<ToolView>>();

function loadToolView(id: ToolId): Promise<ToolView> {
  const ready = loaded.get(id);
  if (ready) return Promise.resolve(ready);
  let promise = pending.get(id);
  if (!promise) {
    promise = LOADERS[id]()
      .then((component) => {
        loaded.set(id, component);
        return component;
      })
      .finally(() => pending.delete(id));
    pending.set(id, promise);
  }
  return promise;
}

/** The view for `id`, or null while its chunk loads (with the error if it failed). */
export function useToolView(id: ToolId): { View: ToolView | null; error: string | null } {
  // Bumped when a load settles; the views themselves live in `loaded`.
  const [, setSettled] = useState(0);
  const [errors, setErrors] = useState<Partial<Record<ToolId, string>>>({});

  useEffect(() => {
    if (loaded.has(id)) return;
    let alive = true;
    loadToolView(id)
      .then(() => {
        if (alive) setSettled((count) => count + 1);
      })
      .catch((error: unknown) => {
        if (alive) setErrors((current) => ({ ...current, [id]: String(error) }));
      });
    return () => {
      alive = false;
    };
  }, [id]);

  return { View: loaded.get(id) ?? null, error: errors[id] ?? null };
}
