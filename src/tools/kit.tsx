import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { StyleSheet } from "react-native";
import type { TextStyle } from "react-native";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { accentFor, cardShadow, useTheme } from "../theme";
import type { Accent, Theme } from "../theme";
import { fileNameOf, isTauri, mimeFromName, readExternalFile } from "./api";

// Non-component helpers for the tool pages (styles, hooks, constants). They
// live apart from ui.tsx so that file exports only components (fast refresh).

export type PressState = { pressed: boolean; hovered?: boolean; focused?: boolean };

export const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

export function makeToolStyles(theme: Theme, accent: Accent) {
  const { t } = theme;
  return StyleSheet.create({
    page: { gap: 20, marginHorizontal: "auto", maxWidth: 1080, padding: 24, width: "100%" },
    pageScroll: { flex: 1, minHeight: 0 },
    section: { gap: 10 },
    sectionHeader: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      justifyContent: "space-between",
      minHeight: 28,
    },
    sectionTitleRow: { alignItems: "center", flexDirection: "row", gap: 8, flexShrink: 1 },
    sectionTitle: { color: t.textSecondary, fontSize: 12, fontWeight: "600" },
    sectionHint: { color: t.textTertiary, fontSize: 11 },
    sectionActions: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 6 },
    heading: { gap: 3 },
    headingTitle: { color: t.textPrimary, fontSize: 14, fontWeight: "600", letterSpacing: -0.1 },
    headingText: { color: t.textSecondary, fontSize: 12, lineHeight: 18 },
    card: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 14,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      padding: 16,
    },
    cardFlat: {
      backgroundColor: t.cardSurfaceAlt,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      padding: 14,
    },
    textArea: {
      backgroundColor: t.cardSurface,
      borderColor: t.controlBorder,
      borderRadius: 12,
      borderWidth: 1,
      color: t.textPrimary,
      fontSize: 13,
      lineHeight: 20,
      outlineStyle: "none",
      paddingHorizontal: 14,
      paddingVertical: 12,
      textAlignVertical: "top",
    } as unknown as TextStyle,
    textAreaFocused: {
      borderColor: `rgba(${accent.rgb},0.55)`,
      boxShadow: `0 0 0 3px rgba(${accent.rgb},0.14)`,
    } as TextStyle,
    mono: { fontFamily: MONO, fontSize: 12.5 },
    input: {
      backgroundColor: t.cardSurface,
      borderColor: t.controlBorder,
      borderRadius: 9,
      borderWidth: 1,
      color: t.textPrimary,
      fontSize: 12.5,
      height: 34,
      outlineStyle: "none",
      paddingHorizontal: 10,
    } as unknown as TextStyle,
    outputBox: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      minHeight: 72,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    outputText: {
      color: t.textPrimary,
      fontSize: 13.5,
      lineHeight: 21,
      userSelect: "text",
    } as TextStyle,
    placeholder: { color: t.textTertiary, fontSize: 12.5, fontStyle: "italic" },
    segmented: {
      alignSelf: "flex-start",
      backgroundColor: t.controlIdle,
      borderRadius: 9,
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 2,
      padding: 3,
    },
    segmentButton: {
      alignItems: "center",
      borderRadius: 7,
      flexDirection: "row",
      gap: 5,
      justifyContent: "center",
      minHeight: 28,
      paddingHorizontal: 11,
    },
    segmentButtonHover: { backgroundColor: t.controlHover },
    segmentActive: { backgroundColor: t.cardSurface, boxShadow: "0 1px 3px rgba(20,28,40,.10)" },
    segmentText: { color: t.textSecondary, fontSize: 12, fontWeight: "600" },
    segmentTextActive: { color: accent.accentText },
    ghostButton: {
      alignItems: "center",
      borderRadius: 8,
      flexDirection: "row",
      gap: 5,
      height: 28,
      paddingHorizontal: 9,
    },
    ghostButtonHover: { backgroundColor: t.controlHover },
    ghostText: { color: t.textSecondary, fontSize: 12, fontWeight: "600" },
    successFill: { backgroundColor: t.statusGreenFill },
    successText: { color: t.statusGreenText },
    dangerText: { color: t.errorText },
    primaryButton: {
      alignItems: "center",
      backgroundColor: accent.accent,
      borderRadius: 9,
      boxShadow: `0 4px 12px rgba(${accent.rgb},0.24)`,
      flexDirection: "row",
      gap: 6,
      height: 34,
      justifyContent: "center",
      paddingHorizontal: 14,
    },
    primaryText: { color: t.onAccent, fontSize: 12.5, fontWeight: "600" },
    secondaryButton: {
      alignItems: "center",
      backgroundColor: t.controlIdle,
      borderColor: t.controlBorder,
      borderRadius: 9,
      borderWidth: 1,
      flexDirection: "row",
      gap: 6,
      height: 34,
      justifyContent: "center",
      paddingHorizontal: 12,
    },
    secondaryText: { color: t.textPrimary, fontSize: 12.5, fontWeight: "600" },
    disabled: { opacity: 0.45 },
    pressed: { opacity: 0.85 },
    pill: {
      alignItems: "center",
      alignSelf: "flex-start",
      backgroundColor: accent.iconBadge,
      borderRadius: 999,
      flexDirection: "row",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    pillText: { color: accent.accentText, fontSize: 11, fontWeight: "600" },
    neutralPill: { backgroundColor: t.controlIdle },
    neutralPillText: { color: t.textSecondary },
    iconBadge: {
      alignItems: "center",
      backgroundColor: accent.iconBadge,
      borderRadius: 9,
      height: 30,
      justifyContent: "center",
      width: 30,
    },
    row: { alignItems: "center", flexDirection: "row", gap: 8 },
    wrapRow: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8 },
    grow: { flex: 1, minWidth: 0 },
    errorBox: {
      backgroundColor: "rgba(178,77,77,0.08)",
      borderColor: "rgba(178,77,77,0.20)",
      borderRadius: 10,
      borderWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    errorText: { color: t.errorText, fontSize: 12, lineHeight: 18 },
    emptyBlock: {
      alignItems: "center",
      gap: 10,
      justifyContent: "center",
      paddingHorizontal: 20,
      paddingVertical: 36,
    },
    emptyIcon: {
      alignItems: "center",
      backgroundColor: accent.iconBadge,
      borderRadius: 14,
      height: 48,
      justifyContent: "center",
      width: 48,
    },
    emptyTitle: { color: t.textPrimary, fontSize: 13, fontWeight: "600" },
    emptyText: { color: t.textTertiary, fontSize: 11.5, lineHeight: 17, textAlign: "center" },
    stepper: {
      alignItems: "center",
      backgroundColor: t.controlIdle,
      borderColor: t.controlBorder,
      borderRadius: 9,
      borderWidth: 1,
      flexDirection: "row",
      gap: 4,
      height: 34,
      paddingHorizontal: 6,
    },
    stepperLabel: {
      color: t.textSecondary,
      fontSize: 11.5,
      fontWeight: "600",
      marginHorizontal: 4,
    },
    stepperValue: {
      color: t.textPrimary,
      fontFamily: MONO,
      fontSize: 12.5,
      fontWeight: "600",
      minWidth: 20,
      textAlign: "center",
    },
    stepperButton: {
      alignItems: "center",
      borderRadius: 6,
      height: 24,
      justifyContent: "center",
      width: 24,
    },
    toggle: {
      alignItems: "center",
      backgroundColor: t.controlIdle,
      borderColor: t.controlBorder,
      borderRadius: 9,
      borderWidth: 1,
      flexDirection: "row",
      gap: 8,
      height: 34,
      paddingHorizontal: 10,
    },
    toggleTrack: {
      backgroundColor: t.progressTrack,
      borderRadius: 999,
      height: 16,
      padding: 2,
      width: 28,
    },
    toggleTrackOn: { backgroundColor: accent.accent },
    toggleKnob: {
      backgroundColor: "#FFFFFF",
      borderRadius: 999,
      boxShadow: "0 1px 2px rgba(20,28,40,0.25)",
      height: 12,
      width: 12,
    },
    toggleKnobOn: { transform: [{ translateX: 12 }] },
    toggleText: { color: t.textSecondary, fontSize: 12, fontWeight: "600" },
    dropZone: {
      alignItems: "center",
      backgroundColor: t.cardSurfaceAlt,
      borderColor: t.separatorStrong,
      borderRadius: 14,
      borderStyle: "dashed",
      borderWidth: 1.5,
      gap: 8,
      justifyContent: "center",
      minHeight: 220,
      overflow: "hidden",
      padding: 18,
    },
    dropZoneActive: {
      backgroundColor: accent.wash,
      borderColor: `rgba(${accent.rgb},0.55)`,
    },
    dropTitle: { color: t.textPrimary, fontSize: 13, fontWeight: "600" },
    dropText: { color: t.textTertiary, fontSize: 11.5, textAlign: "center" },
    fieldRow: {
      alignItems: "center",
      flexDirection: "row",
      gap: 12,
      justifyContent: "space-between",
      minHeight: 40,
    },
    fieldLabel: { color: t.textSecondary, fontSize: 12.5 },
    divider: { backgroundColor: t.rowDivider, height: 1 },
    codeBlock: {
      backgroundColor: t.cardSurfaceAlt,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      minHeight: 160,
      padding: 14,
    },
    codeText: {
      color: t.textPrimary,
      fontFamily: MONO,
      fontSize: 12,
      lineHeight: 19,
      userSelect: "text",
      whiteSpace: "pre",
    } as TextStyle,
  });
}

export type ToolStyles = ReturnType<typeof makeToolStyles>;

export const TOOLS_ACCENT = accentFor("tools");

export function useToolStyles(): { styles: ToolStyles; theme: Theme; accent: Accent } {
  const theme = useTheme();
  const accent = TOOLS_ACCENT;
  const styles = useMemo(() => makeToolStyles(theme, accent), [theme, accent]);
  return { styles, theme, accent };
}

/** Flash a confirmation for `ms`, restarting on repeated triggers. */
export function useFlash(ms = 2000): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    on,
    () => {
      window.clearTimeout(timer.current);
      setOn(true);
      timer.current = window.setTimeout(() => setOn(false), ms);
    },
  ];
}

/** Checkerboard backdrop for transparent images. */
export const CHECKERBOARD: CSSProperties = {
  backgroundColor: "#FFFFFF",
  backgroundImage:
    "linear-gradient(45deg,#EEF1F4 25%,transparent 25%),linear-gradient(-45deg,#EEF1F4 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#EEF1F4 75%),linear-gradient(-45deg,transparent 75%,#EEF1F4 75%)",
  backgroundPosition: "0 0,0 10px,10px -10px,-10px 0",
  backgroundSize: "20px 20px",
};

// ── Image intake: click / paste / drop ───────────────────────────────────────

const IMAGE_PATH = /\.(png|jpe?g|gif|webp|bmp)$/i;

/**
 * Feed image files into a tool from the picker, the clipboard and window drops.
 * Tauri intercepts drops before the webview, so dropped files arrive as paths
 * and are read back through the backend.
 */
export function useImageIntake(onFile: (file: File) => void, enabled = true) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const deliver = useEffectEvent((file: File) => onFile(file));

  useEffect(() => {
    if (!enabled) return;
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      for (const item of Array.from(event.clipboardData?.items ?? [])) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            deliver(file);
          }
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "over") setDragging(true);
        else if (event.payload.type === "leave") setDragging(false);
        else if (event.payload.type === "drop") {
          setDragging(false);
          const path = event.payload.paths.find((item) => IMAGE_PATH.test(item));
          if (!path) return;
          void readExternalFile(path)
            .then((bytes) => {
              const name = fileNameOf(path);
              deliver(new File([bytes], name, { type: mimeFromName(name) }));
            })
            .catch((error) => console.error("tools: failed to read dropped file", error));
        }
      })
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => {
        /* drag-drop is a convenience; paste and the picker still work */
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [enabled]);

  const picker = (
    <input
      accept="image/*"
      onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) onFile(file);
        event.target.value = "";
      }}
      ref={inputRef}
      style={{ display: "none" }}
      type="file"
    />
  );

  return { dragging, picker, pick: () => inputRef.current?.click() };
}

export const PASTE_HINT =
  typeof navigator !== "undefined" && /Mac/i.test(navigator.platform) ? "⌘V" : "Ctrl+V";
