import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";

// Toolbox storage. Every path here is relative to `<data folder>/tools/`; the
// backend refuses anything that would escape it. In the browser preview (no
// Tauri) text lives in localStorage and bytes in memory, so the UI still works.

const PATH_HEADER = "x-nomi-tools-path";
const PREVIEW_PREFIX = "nomi.toolsPreview.";
const previewBytes = new Map<string, Blob>();

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Same ASCII-safe header encoding the notes image pipeline uses. */
function encodeHeader(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function toArrayBuffer(data: Blob | ArrayBuffer | Uint8Array): Promise<ArrayBuffer> {
  if (data instanceof Blob) return data.arrayBuffer();
  if (data instanceof Uint8Array) {
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  }
  return data;
}

export async function readToolText(path: string): Promise<string | null> {
  if (isTauri()) return invoke<string | null>("tools_read_text", { path });
  try {
    return window.localStorage.getItem(PREVIEW_PREFIX + path);
  } catch {
    return null;
  }
}

export async function writeToolText(path: string, content: string): Promise<void> {
  if (isTauri()) {
    await invoke("tools_write_text", { path, content });
    return;
  }
  try {
    window.localStorage.setItem(PREVIEW_PREFIX + path, content);
  } catch {
    // Preview-only persistence; quota errors are not worth surfacing.
  }
}

export async function readToolBytes(path: string, mime: string): Promise<Blob | null> {
  if (!isTauri()) return previewBytes.get(path) ?? null;
  try {
    const bytes = await invoke<ArrayBuffer>("tools_read_bytes", { path });
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export async function writeToolBytes(
  path: string,
  data: Blob | ArrayBuffer | Uint8Array,
): Promise<void> {
  if (!isTauri()) {
    previewBytes.set(path, data instanceof Blob ? data : new Blob([await toArrayBuffer(data)]));
    return;
  }
  await invoke("tools_write_bytes", await toArrayBuffer(data), {
    headers: { [PATH_HEADER]: encodeHeader(path) },
  });
}

export async function removeToolFiles(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  if (!isTauri()) {
    for (const path of paths) previewBytes.delete(path);
    return;
  }
  await invoke("tools_remove", { paths });
}

/** Open a folder under `tools/` in Finder / Explorer (created if missing). */
export async function revealToolDir(path: string): Promise<void> {
  if (!isTauri()) return;
  const absolute = await invoke<string>("tools_dir_path", { path });
  await revealItemInDir(absolute);
}

/**
 * Let the user pick where an exported file goes, then write it there. Returns
 * false if they cancelled. The browser preview falls back to a download link.
 */
export async function saveBlobAs(
  blob: Blob,
  defaultName: string,
  filter: { name: string; extensions: string[] },
): Promise<boolean> {
  if (!isTauri()) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = defaultName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
    return true;
  }
  const dest = await save({ defaultPath: defaultName, filters: [filter] });
  if (!dest) return false;
  await invoke("tools_save_file", await blob.arrayBuffer(), {
    headers: { [PATH_HEADER]: encodeHeader(dest) },
  });
  return true;
}

/** Read a document the user picked (print helper / dropped image). */
export async function readExternalFile(path: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("tools_read_file", { path });
}

export async function pdfPageCount(path: string): Promise<number> {
  return invoke<number>("tools_pdf_page_count", { path });
}

export async function pdfRenderPage(path: string, page: number, dpi: number): Promise<Blob> {
  const bytes = await invoke<ArrayBuffer>("tools_pdf_render_page", { path, page, dpi });
  return new Blob([bytes], { type: "image/png" });
}

export async function removeBgModelsReady(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    return await invoke<boolean>("tools_removebg_models_ready");
  } catch {
    return false;
  }
}

/** Base URL the background-removal worker fetches local model chunks from. */
export function localModelBaseUrl(): string {
  const url = convertFileSrc("", "nomitools");
  return url.endsWith("/") ? url : `${url}/`;
}

export function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function mimeFromName(name: string): string {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  const table: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    bmp: "image/bmp",
    svg: "image/svg+xml",
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/markdown",
    csv: "text/csv",
  };
  return table[ext] ?? "application/octet-stream";
}

export function newRecordId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
