import type { CitationFormat } from "./logic/bibtex";
import type { ConversionMode } from "./logic/caseConverter";
import type { ConversionFormat } from "./logic/formatConverter";
import type { TableSnapshot } from "./logic/table";
import type { HistoryBase } from "./history";
import type { ToolId } from "./registry";
import { firstLine, type ToolHistorySpec } from "./types";

// What each tool records in its history, and how the history panel lists it.
// Kept apart from the (lazily loaded) views so the panel and the header's
// record count work before a tool's code has arrived. Shapes and file names
// match Muse's, so Muse history can be copied into `<data>/tools/history/`.

// ── Record shapes ────────────────────────────────────────────────────────────

export interface CaseRecord extends HistoryBase {
  inputText: string;
  outputText: string;
  mode: string;
}

export interface DiffRecord extends HistoryBase {
  oldText: string;
  newText: string;
  added: number;
  removed: number;
  unchanged: number;
}

export interface StatsRecord extends HistoryBase {
  inputText: string;
  charCount: number;
  wordCount: number;
  sentences: number;
  paragraphs: number;
  readingTimeStr: string;
}

export interface BibtexRecord extends HistoryBase {
  inputText: string;
  outputText: string;
  format: CitationFormat;
}

export interface FormatRecord extends HistoryBase {
  fromFormat: ConversionFormat;
  toFormat: ConversionFormat;
  inputText: string;
  outputText: string;
}

export interface LatexRecord extends HistoryBase {
  latex: string;
  resolution: number;
}

export type TableRecord = HistoryBase & TableSnapshot;

export type RemoveBgModel = "isnet" | "medium" | "small";

export interface RemoveBgRecord extends HistoryBase {
  originalName: string;
  /** Relative to REMOVEBG_HISTORY_DIR. */
  originalPath: string;
  processedPath: string;
  model: RemoveBgModel;
  exportScale: number;
  processingTime: string | null;
}

export type QrMode = "generate" | "decode";

export interface QrRecord extends HistoryBase {
  type: QrMode;
  /** Relative to QR_HISTORY_DIR. */
  imagePath: string;
  content?: string;
  dotStyle?: string;
  cornerSquareStyle?: string;
  fgColor?: string;
  bgColor?: string;
  hasLogo?: boolean;
  decodedText?: string;
  originalName?: string;
}

// ── Labels shared by views and history items ─────────────────────────────────

export const CASE_MODES: { value: ConversionMode; label: string }[] = [
  { value: "uppercase", label: "全大写" },
  { value: "lowercase", label: "全小写" },
  { value: "firstUpper", label: "首字母大写" },
  { value: "firstLower", label: "首字母小写" },
  { value: "Camel", label: "大驼峰" },
  { value: "camel", label: "小驼峰" },
  { value: "snake", label: "蛇形" },
];

export const CITATION_FORMATS: { value: CitationFormat; label: string }[] = [
  { value: "ieee", label: "IEEE" },
  { value: "apa", label: "APA" },
  { value: "gb7714", label: "GB/T 7714" },
];

export const TEXT_FORMATS: { value: ConversionFormat; label: string }[] = [
  { value: "latex", label: "LaTeX" },
  { value: "markdown", label: "Markdown" },
  { value: "plaintext", label: "纯文本" },
];

export const REMOVEBG_MODELS: { value: RemoveBgModel; label: string }[] = [
  { value: "isnet", label: "超精度" },
  { value: "medium", label: "高精度" },
  { value: "small", label: "极速版" },
];

export const REMOVEBG_HISTORY_DIR = "history/removebg_history";
export const QR_HISTORY_DIR = "history/qrcode_history";

const labelOf = <T extends string>(options: { value: T; label: string }[], value: string) =>
  options.find((item) => item.value === value)?.label ?? value;

/** The BibTeX formatter marks titles with `<em>`; plain text drops the tags. */
export const stripTags = (html: string) => html.replace(/<[^>]+>/g, "");

// ── Specs ────────────────────────────────────────────────────────────────────

const caseSpec: ToolHistorySpec<CaseRecord> = {
  config: {
    indexPath: "history/text_converter_history.json",
    dedupeKey: (record) => `${record.mode}\u0000${record.inputText}`,
  },
  emptyHint: "复制转换结果后，记录会自动保存在这里。",
  describe: (record) => ({
    title: firstLine(record.outputText) || "（空）",
    detail: firstLine(record.inputText),
    badges: [labelOf(CASE_MODES, record.mode)],
  }),
};

const diffSpec: ToolHistorySpec<DiffRecord> = {
  config: {
    indexPath: "history/diff_viewer_history.json",
    dedupeKey: (record) => `${record.oldText}\u0000${record.newText}`,
  },
  emptyHint: "停止输入 10 秒后，对比内容会自动保存在这里。",
  describe: (record) => ({
    title: firstLine(record.newText) || firstLine(record.oldText) || "（空）",
    detail: firstLine(record.oldText),
    badges: [`+${record.added}`, `−${record.removed}`],
    mono: true,
  }),
};

const statsSpec: ToolHistorySpec<StatsRecord> = {
  config: {
    indexPath: "history/text_stats_history.json",
    dedupeKey: (record) => record.inputText,
  },
  emptyHint: "停止输入 10 秒后，统计内容会自动保存在这里。",
  describe: (record) => ({
    title: firstLine(record.inputText) || "（空）",
    badges: [`${record.charCount} 字符`, `${record.wordCount} 词`],
  }),
};

const bibtexSpec: ToolHistorySpec<BibtexRecord> = {
  config: {
    indexPath: "history/bibtex_converter_history.json",
    dedupeKey: (record) => `${record.format}\u0000${record.inputText}`,
  },
  emptyHint: "复制转换结果后，记录会自动保存在这里。",
  describe: (record) => ({
    title: firstLine(stripTags(record.outputText)) || "（空）",
    detail: firstLine(record.inputText),
    badges: [labelOf(CITATION_FORMATS, record.format)],
  }),
};

const formatSpec: ToolHistorySpec<FormatRecord> = {
  config: {
    indexPath: "history/latex_converter_history.json",
    dedupeKey: (record) => `${record.fromFormat}>${record.toFormat}\u0000${record.inputText}`,
  },
  emptyHint: "复制转换结果后，记录会自动保存在这里。",
  describe: (record) => ({
    title: firstLine(record.outputText) || "（空）",
    detail: firstLine(record.inputText),
    badges: [
      `${labelOf(TEXT_FORMATS, record.fromFormat)} → ${labelOf(TEXT_FORMATS, record.toFormat)}`,
    ],
    mono: true,
  }),
};

const latexSpec: ToolHistorySpec<LatexRecord> = {
  config: {
    indexPath: "history/latex2png_history.json",
    dedupeKey: (record) => record.latex,
  },
  emptyHint: "复制源码或下载 PNG 后，公式会自动保存在这里。",
  describe: (record) => ({
    title: record.latex.trim() || "（空）",
    badges: [`${record.resolution}x`],
    mono: true,
  }),
};

const tableSpec: ToolHistorySpec<TableRecord> = {
  config: {
    indexPath: "history/table_generator_history.json",
    dedupeKey: (record) =>
      JSON.stringify([record.tableData, record.colAligns, record.hasHeader, record.latexStyle]),
  },
  emptyHint: "复制 LaTeX 或 Markdown 代码后，表格会自动保存在这里。",
  describe: (record) => {
    const rows = record.tableData?.length ?? 0;
    const cols = record.tableData?.[0]?.length ?? 0;
    const header = (record.tableData?.[0] ?? []).filter(Boolean).join(" · ");
    return {
      title: header || "未命名表格",
      badges: [`${rows}×${cols}`, record.latexStyle === "booktabs" ? "Booktabs" : "Basic"],
    };
  },
};

const removeBgSpec: ToolHistorySpec<RemoveBgRecord> = {
  config: {
    indexPath: `${REMOVEBG_HISTORY_DIR}/index.json`,
    filesOf: (record) => [
      `${REMOVEBG_HISTORY_DIR}/${record.originalPath}`,
      `${REMOVEBG_HISTORY_DIR}/${record.processedPath}`,
    ],
  },
  emptyHint: "每次消除背景成功后，原图和结果会自动保存在这里。",
  describe: (record) => ({
    title: record.originalName,
    badges: [labelOf(REMOVEBG_MODELS, record.model), record.processingTime ?? ""].filter(Boolean),
    thumbnail: {
      path: `${REMOVEBG_HISTORY_DIR}/${record.processedPath}`,
      mime: "image/png",
      checker: true,
    },
  }),
};

const qrSpec: ToolHistorySpec<QrRecord> = {
  config: {
    indexPath: `${QR_HISTORY_DIR}/index.json`,
    filesOf: (record) => (record.imagePath ? [`${QR_HISTORY_DIR}/${record.imagePath}`] : []),
  },
  emptyHint: "下载生成的二维码或识别图片后，记录会自动保存在这里。",
  describe: (record) => ({
    title:
      firstLine(record.type === "generate" ? (record.content ?? "") : (record.decodedText ?? "")) ||
      "（空）",
    detail: record.type === "decode" ? record.originalName : undefined,
    badges: [record.type === "generate" ? "生成" : "识别"],
    thumbnail: record.imagePath
      ? { path: `${QR_HISTORY_DIR}/${record.imagePath}`, mime: "image/png" }
      : undefined,
  }),
};

/** The shell handles every spec as plain records; each view knows its own shape. */
const erase = <R extends HistoryBase>(spec: ToolHistorySpec<R>) =>
  spec as unknown as ToolHistorySpec<HistoryBase>;

/** Tools without an entry (color scheme, printer) keep no history. */
export const HISTORY_SPECS: Partial<Record<ToolId, ToolHistorySpec<HistoryBase>>> = {
  case: erase(caseSpec),
  diff: erase(diffSpec),
  stats: erase(statsSpec),
  bibtex: erase(bibtexSpec),
  format: erase(formatSpec),
  latex: erase(latexSpec),
  table: erase(tableSpec),
  removebg: erase(removeBgSpec),
  qrcode: erase(qrSpec),
};
