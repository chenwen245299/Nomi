import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { TextStyle } from "react-native";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { RiFileTextLine, RiPrinterLine } from "@remixicon/react";
import {
  fileNameOf,
  isTauri,
  mimeFromName,
  pdfPageCount,
  pdfRenderPage,
  readExternalFile,
  readToolText,
  writeToolText,
} from "../api";
import {
  DEFAULT_PRINT_CONFIG,
  docPageIndex,
  fullCommand,
  layoutGrid,
  PRINTER_GROUPS,
  printerGroup,
  type BorderStyle,
  type PagesPerSheet,
  type PrintConfig,
  type Sides,
} from "../logic/printer";
import { useToolState } from "../history";
import { MONO, useToolStyles } from "../kit";
import {
  CopyButton,
  DropZone,
  EmptyBlock,
  ErrorNote,
  FieldRow,
  GhostButton,
  Section,
  Segmented,
  Select,
  Spinner,
  Stepper,
} from "../ui";
import { cardShadow, type Theme } from "../../theme";

// Settings that outlive the session: the SoC account and the last printer setup.
const SETTINGS_PATH = "printer.json";
const MAX_PREVIEW_PAGES = 50;
const PREVIEW_DPI = 80;
const FILE_TYPES = /\.(pdf|png|jpe?g|gif|webp|bmp|txt|md|csv)$/i;
const TEXT_TYPES = /\.(txt|md|csv)$/i;

type DocKind = "pdf" | "image" | "text";

interface PrintDocument {
  name: string;
  /** Absolute path when picked through the native dialog; the scp line needs it. */
  path: string;
  kind: DocKind;
  pages: number;
  imageUrl?: string;
  text?: string;
}

const PAGES_PER_SHEET: PagesPerSheet[] = [1, 2, 4, 6, 8, 12, 16];

function makePrinterStyles(theme: Theme) {
  const { t } = theme;
  return StyleSheet.create({
    layout: { flex: 1, flexDirection: "row", minHeight: 0 },
    preview: {
      backgroundColor: "rgba(20,28,40,0.035)",
      borderRightColor: t.separator,
      borderRightWidth: 1,
      flex: 1,
      minWidth: 0,
    },
    previewInner: { alignItems: "center", gap: 28, paddingHorizontal: 24, paddingVertical: 32 },
    previewEmpty: { flex: 1, justifyContent: "center", padding: 24 },
    sheetWrap: { alignItems: "center", gap: 10 },
    sheet: {
      backgroundColor: "#FFFFFF",
      borderColor: t.separator,
      borderWidth: 1,
      boxShadow: "0 8px 24px rgba(20,28,40,0.12)",
    },
    sheetLabel: { color: t.textTertiary, fontSize: 11, fontVariant: ["tabular-nums"] },
    busy: {
      alignItems: "center",
      flexDirection: "row",
      gap: 8,
      justifyContent: "center",
      paddingTop: 4,
    },
    busyText: { color: t.textTertiary, fontSize: 11.5 },
    // RN-web ScrollViews grow by default; keep the settings column at its width.
    settings: { flexGrow: 0, flexShrink: 0, width: 400 },
    settingsInner: { gap: 18, padding: 22 },
    fileCard: {
      alignItems: "center",
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      flexDirection: "row",
      gap: 12,
      padding: 12,
    },
    fileName: { color: t.textPrimary, fontSize: 13, fontWeight: "600" },
    fileMeta: { color: t.textTertiary, fontSize: 11.5 },
    group: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      paddingHorizontal: 14,
      paddingVertical: 6,
    },
    groupDivider: { backgroundColor: t.rowDivider, height: 1 },
    rangeInput: { width: 110 },
    socInput: { width: 170 },
    commandText: {
      color: t.textPrimary,
      fontFamily: MONO,
      fontSize: 11.5,
      lineHeight: 19,
      userSelect: "text",
      whiteSpace: "pre-wrap",
      wordBreak: "break-all",
    } as TextStyle,
    commandComment: { color: t.textTertiary },
  });
}

/** Paper mock-up size: A3 is drawn a bit larger than A4, landscape swaps sides. */
function paperSize(config: PrintConfig) {
  const base = config.paperSize === "A3" ? 330 : 290;
  const long = Math.round(base * 1.414);
  return config.orientation === "landscape"
    ? { width: long, height: base }
    : { width: base, height: long };
}

function CommandText({ text, s }: { text: string; s: ReturnType<typeof makePrinterStyles> }) {
  return (
    <Text selectable style={s.commandText}>
      {text.split("\n").map((line, index, all) => (
        <Text key={index} style={line.startsWith("#") ? s.commandComment : undefined}>
          {line}
          {index < all.length - 1 ? "\n" : ""}
        </Text>
      ))}
    </Text>
  );
}

export default function PrinterView() {
  const { styles, theme, accent } = useToolStyles();
  const s = useMemo(() => makePrinterStyles(theme), [theme]);
  const [config, setConfig] = useToolState<PrintConfig>("printer.config", DEFAULT_PRINT_CONFIG);
  const [socId, setSocId] = useToolState("printer.socId", "");
  const [doc, setDoc] = useToolState<PrintDocument | null>("printer.doc", null);
  const [pageImages, setPageImages] = useToolState<Record<number, string>>("printer.pages", {});
  const [rendering, setRendering] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const settingsLoaded = useRef(false);
  const generation = useRef(0);
  const fileInput = useRef<HTMLInputElement | null>(null);

  // Load the remembered SoC ID / printer once, then write changes back.
  useEffect(() => {
    let alive = true;
    void readToolText(SETTINGS_PATH)
      .then((raw) => {
        if (!alive || !raw) return;
        const saved = JSON.parse(raw) as { socId?: string; config?: Partial<PrintConfig> };
        if (typeof saved.socId === "string") setSocId((current) => current || saved.socId!);
        if (saved.config) {
          const group = printerGroup(
            saved.config.printerGroupId ?? DEFAULT_PRINT_CONFIG.printerGroupId,
          );
          const queue = group.queues.includes(saved.config.printerQueue ?? "")
            ? saved.config.printerQueue!
            : group.queues[0];
          setConfig((current) =>
            current === DEFAULT_PRINT_CONFIG
              ? {
                  ...DEFAULT_PRINT_CONFIG,
                  ...saved.config,
                  printerGroupId: group.id,
                  printerQueue: queue,
                }
              : current,
          );
        }
      })
      .catch(() => undefined)
      .finally(() => {
        settingsLoaded.current = true;
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!settingsLoaded.current) return;
    const timer = window.setTimeout(() => {
      // Page ranges belong to one document; don't carry them to the next.
      const persisted = { ...config, pageRangeType: "all", customRange: "" };
      void writeToolText(SETTINGS_PATH, JSON.stringify({ socId, config: persisted }, null, 2));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [socId, config]);

  const patch = (next: Partial<PrintConfig>) => setConfig((current) => ({ ...current, ...next }));

  async function renderPdf(path: string, pages: number, token: number) {
    setRendering(true);
    try {
      for (let page = 1; page <= Math.min(pages, MAX_PREVIEW_PAGES); page += 1) {
        const blob = await pdfRenderPage(path, page, PREVIEW_DPI);
        if (generation.current !== token) return;
        const url = URL.createObjectURL(blob);
        setPageImages((current) => ({ ...current, [page]: url }));
      }
    } catch (renderError) {
      if (generation.current === token) setError(`PDF 预览失败：${String(renderError)}`);
    } finally {
      if (generation.current === token) setRendering(false);
    }
  }

  function releasePreview() {
    Object.values(pageImages).forEach((url) => URL.revokeObjectURL(url));
    if (doc?.imageUrl) URL.revokeObjectURL(doc.imageUrl);
  }

  async function loadPath(path: string) {
    const name = fileNameOf(path);
    if (!FILE_TYPES.test(name)) {
      setError("仅支持 PDF、图片与文本（txt / md / csv）文件。");
      return;
    }
    const token = ++generation.current;
    releasePreview();
    setPageImages({});
    setError(null);
    setLoadingFile(true);
    try {
      if (/\.pdf$/i.test(name)) {
        const pages = await pdfPageCount(path);
        if (generation.current !== token) return;
        setDoc({ name, path, kind: "pdf", pages });
        void renderPdf(path, pages, token);
      } else {
        const bytes = await readExternalFile(path);
        if (generation.current !== token) return;
        if (TEXT_TYPES.test(name)) {
          setDoc({ name, path, kind: "text", pages: 1, text: new TextDecoder().decode(bytes) });
        } else {
          const url = URL.createObjectURL(new Blob([bytes], { type: mimeFromName(name) }));
          setDoc({ name, path, kind: "image", pages: 1, imageUrl: url });
        }
      }
    } catch (loadError) {
      setError(`无法读取文件：${String(loadError)}`);
    } finally {
      if (generation.current === token) setLoadingFile(false);
    }
  }

  // Browser preview only: no paths, so the scp line keeps the bare file name.
  async function loadBrowserFile(file: File) {
    generation.current += 1;
    releasePreview();
    setPageImages({});
    setError(null);
    if (TEXT_TYPES.test(file.name)) {
      setDoc({ name: file.name, path: file.name, kind: "text", pages: 1, text: await file.text() });
    } else if (file.type.startsWith("image/")) {
      setDoc({
        name: file.name,
        path: file.name,
        kind: "image",
        pages: 1,
        imageUrl: URL.createObjectURL(file),
      });
    } else {
      setError("网页预览模式下无法渲染 PDF，请在 Nomi 应用中使用。");
    }
  }

  async function pick() {
    if (!isTauri()) {
      fileInput.current?.click();
      return;
    }
    const selected = await openDialog({
      multiple: false,
      directory: false,
      filters: [
        {
          name: "可打印文件",
          extensions: ["pdf", "png", "jpg", "jpeg", "gif", "webp", "bmp", "txt", "md", "csv"],
        },
      ],
    });
    if (typeof selected === "string") await loadPath(selected);
  }

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "over") setDragging(true);
        else if (event.payload.type === "leave") setDragging(false);
        else if (event.payload.type === "drop") {
          setDragging(false);
          const path = event.payload.paths.find((item) => FILE_TYPES.test(item));
          if (path) void loadPath(path);
        }
      })
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const group = printerGroup(config.printerGroupId);
  const landscape = config.orientation === "landscape";
  const { cols, rows } = layoutGrid(config.pagesPerSheet, landscape);
  const perSheet = config.pagesPerSheet;
  const totalSheets = doc ? Math.ceil(doc.pages / perSheet) : 0;
  const shownSheets = Math.min(totalSheets, Math.ceil(MAX_PREVIEW_PAGES / perSheet));
  const paper = paperSize(config);
  const bordered = config.border !== "none";
  const command = fullCommand(config, socId, doc?.path ?? "", doc?.name ?? "");
  const grayscale = config.color === "monochrome" ? "grayscale(100%)" : undefined;

  const cellBorder =
    config.border === "single"
      ? "1px solid #9AA3AE"
      : config.border === "thick"
        ? "2px solid #2B3440"
        : perSheet > 1
          ? "1px dashed rgba(20,28,40,0.12)"
          : "none";

  const renderCell = (sheet: number, cell: number) => {
    const page = docPageIndex(config, sheet, cell);
    const inRange = doc && page <= doc.pages;
    let content: ReactNode = null;
    if (inRange && doc) {
      if (doc.kind === "text") {
        content = (
          <div
            style={{
              color: "#4A5260",
              fontFamily: MONO,
              fontSize: 6,
              height: "100%",
              lineHeight: 1.25,
              overflow: "hidden",
              padding: 6,
              whiteSpace: "pre-wrap",
              width: "100%",
            }}
          >
            {doc.text}
          </div>
        );
      } else {
        const src = doc.kind === "pdf" ? pageImages[page] : doc.imageUrl;
        content = src ? (
          <img
            alt=""
            src={src}
            style={{ height: "100%", objectFit: "contain", width: "100%", filter: grayscale }}
          />
        ) : (
          <span style={{ color: "#B5BCC6", fontSize: 10 }}>{page}</span>
        );
      }
    }
    return (
      <div
        key={cell}
        style={{
          alignItems: "center",
          border: cellBorder,
          boxSizing: "border-box",
          display: "flex",
          justifyContent: "center",
          minHeight: 0,
          minWidth: 0,
          overflow: "hidden",
        }}
      >
        {content}
      </div>
    );
  };

  return (
    <View style={s.layout}>
      <input
        accept=".pdf,image/*,.txt,.md,.csv"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void loadBrowserFile(file);
          event.target.value = "";
        }}
        ref={fileInput}
        style={{ display: "none" }}
        type="file"
      />

      <View style={s.preview}>
        {!doc ? (
          <View style={s.previewEmpty}>
            {loadingFile ? (
              <View style={s.busy}>
                <Spinner color={accent.accentText} />
                <Text style={s.busyText}>正在读取文件…</Text>
              </View>
            ) : (
              <DropZone dragging={dragging} onPress={() => void pick()} title="选择要打印的文档">
                <EmptyBlock
                  icon={RiPrinterLine}
                  text="点击选择文件，或直接拖入窗口。支持 PDF、图片与 txt / md / csv。"
                  title={dragging ? "松开以添加文件" : "选择要打印的文档"}
                />
              </DropZone>
            )}
          </View>
        ) : (
          <ScrollView contentContainerStyle={s.previewInner}>
            {Array.from({ length: shownSheets }, (_, index) => index + 1).map((sheet) => (
              <View key={sheet} style={s.sheetWrap}>
                <View style={[s.sheet, { height: paper.height, width: paper.width }]}>
                  <div
                    style={{
                      boxSizing: "border-box",
                      display: "grid",
                      gap: bordered ? 0 : 8,
                      gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                      gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
                      height: "100%",
                      padding: bordered ? 16 : 20,
                      width: "100%",
                    }}
                  >
                    {Array.from({ length: perSheet }, (_, index) => renderCell(sheet, index + 1))}
                  </div>
                </View>
                <Text style={s.sheetLabel}>
                  第 {sheet} 张 / 共 {totalSheets} 张
                </Text>
              </View>
            ))}
            {rendering ? (
              <View style={s.busy}>
                <Spinner color={accent.accentText} />
                <Text style={s.busyText}>正在生成预览…</Text>
              </View>
            ) : null}
            {doc.kind === "pdf" && totalSheets > shownSheets ? (
              <Text style={s.busyText}>预览仅显示前 {MAX_PREVIEW_PAGES} 页</Text>
            ) : null}
          </ScrollView>
        )}
      </View>

      <ScrollView style={s.settings} contentContainerStyle={s.settingsInner}>
        {doc ? (
          <View style={s.fileCard}>
            <View style={styles.iconBadge}>
              <RiFileTextLine color={accent.accentText} size={16} />
            </View>
            <View style={styles.grow}>
              <Text numberOfLines={1} style={s.fileName}>
                {doc.name}
              </Text>
              <Text style={s.fileMeta}>
                {doc.kind === "pdf"
                  ? `PDF · ${doc.pages} 页`
                  : doc.kind === "image"
                    ? "图片"
                    : "文本"}
              </Text>
            </View>
            <GhostButton label="更换" onPress={() => void pick()} />
          </View>
        ) : null}
        {error ? <ErrorNote message={error} /> : null}

        <Section title="打印机">
          <View style={s.group}>
            <FieldRow label="打印机">
              <Select
                label="打印机"
                onChange={(id) =>
                  patch({ printerGroupId: id, printerQueue: printerGroup(id).queues[0] })
                }
                options={PRINTER_GROUPS.map((item) => ({
                  value: item.id,
                  label: `${item.base} 系列（${item.location}）`,
                }))}
                value={group.id}
                width={220}
              />
            </FieldRow>
            <View style={s.groupDivider} />
            <FieldRow label="队列">
              <Select
                label="队列"
                onChange={(queue) => patch({ printerQueue: queue })}
                options={group.queues.map((queue) => ({ value: queue, label: queue }))}
                value={config.printerQueue}
                width={220}
              />
            </FieldRow>
            <View style={s.groupDivider} />
            <FieldRow label="SoC ID">
              <TextInput
                accessibilityLabel="SoC ID"
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setSocId}
                placeholder="例如 e0123456"
                placeholderTextColor={theme.t.textTertiary}
                style={[styles.input, s.socInput]}
                value={socId}
              />
            </FieldRow>
          </View>
        </Section>

        <Section title="纸张与页面">
          <View style={s.group}>
            <FieldRow label="份数">
              <Stepper
                label="份"
                max={99}
                min={1}
                onChange={(copies) => patch({ copies })}
                value={config.copies}
              />
            </FieldRow>
            <View style={s.groupDivider} />
            <FieldRow label="页码">
              <View style={styles.row}>
                <Segmented
                  onChange={(pageRangeType) => patch({ pageRangeType })}
                  options={[
                    { value: "all", label: doc ? `全部 ${doc.pages} 页` : "全部" },
                    { value: "custom", label: "自定义" },
                  ]}
                  value={config.pageRangeType}
                />
              </View>
            </FieldRow>
            {config.pageRangeType === "custom" ? (
              <FieldRow label="页码范围">
                <TextInput
                  accessibilityLabel="页码范围"
                  onChangeText={(customRange) => patch({ customRange })}
                  placeholder="例如 1-5,8"
                  placeholderTextColor={theme.t.textTertiary}
                  style={[styles.input, s.rangeInput]}
                  value={config.customRange}
                />
              </FieldRow>
            ) : null}
            <View style={s.groupDivider} />
            <FieldRow label="纸张大小">
              <Segmented
                onChange={(paperSize) => patch({ paperSize })}
                options={[
                  { value: "A4", label: "A4" },
                  { value: "A3", label: "A3" },
                ]}
                value={config.paperSize}
              />
            </FieldRow>
            <View style={s.groupDivider} />
            <FieldRow label="方向">
              <Segmented
                onChange={(orientation) => patch({ orientation })}
                options={[
                  { value: "portrait", label: "纵向" },
                  { value: "landscape", label: "横向" },
                ]}
                value={config.orientation}
              />
            </FieldRow>
            <View style={s.groupDivider} />
            <FieldRow label="色彩">
              <Segmented
                onChange={(color) => patch({ color })}
                options={[
                  { value: "monochrome", label: "黑白" },
                  { value: "color", label: "彩色" },
                ]}
                value={config.color}
              />
            </FieldRow>
          </View>
        </Section>

        <Section title="布局">
          <View style={s.group}>
            <FieldRow label="每张页数">
              <Select
                label="每张页数"
                onChange={(pagesPerSheet) => patch({ pagesPerSheet })}
                options={PAGES_PER_SHEET.map((count) => ({ value: count, label: String(count) }))}
                value={config.pagesPerSheet}
                width={90}
              />
            </FieldRow>
            {config.pagesPerSheet !== 1 ? (
              <>
                <View style={s.groupDivider} />
                <FieldRow label="排列顺序">
                  <Segmented
                    onChange={(layoutDirection) => patch({ layoutDirection })}
                    options={[
                      { value: "lrtb", label: "先行后列" },
                      { value: "tblr", label: "先列后行" },
                    ]}
                    value={config.layoutDirection}
                  />
                </FieldRow>
              </>
            ) : null}
            <View style={s.groupDivider} />
            <FieldRow label="边框">
              <Segmented<BorderStyle>
                onChange={(border) => patch({ border })}
                options={[
                  { value: "none", label: "无" },
                  { value: "single", label: "细线" },
                  { value: "thick", label: "粗线" },
                ]}
                value={config.border}
              />
            </FieldRow>
            <View style={s.groupDivider} />
            <FieldRow label="双面打印">
              <Select<Sides>
                label="双面打印"
                onChange={(sides) => patch({ sides })}
                options={[
                  { value: "one-sided", label: "关闭（单面）" },
                  { value: "two-sided-long-edge", label: "长边翻转" },
                  { value: "two-sided-short-edge", label: "短边翻转" },
                ]}
                value={config.sides}
                width={150}
              />
            </FieldRow>
          </View>
        </Section>

        <Section
          actions={<CopyButton disabled={!doc} label="复制命令" text={command} />}
          hint="scp → ssh → lp"
          title="生成的 Linux 命令"
        >
          <View style={[styles.codeBlock, { minHeight: 0 }]}>
            <CommandText s={s} text={command} />
          </View>
        </Section>
      </ScrollView>
    </View>
  );
}
