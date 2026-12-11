import {
  RiBarChart2Line,
  RiDoubleQuotesL,
  RiEraserLine,
  RiExchangeLine,
  RiFileTextLine,
  RiFontSize2,
  RiFunctions,
  RiGitMergeLine,
  RiGraduationCapLine,
  RiImageLine,
  RiPaletteLine,
  RiPrinterLine,
  RiQrCodeLine,
  RiTable2,
  RiToolsLine,
} from "@remixicon/react";

export type ToolIcon = typeof RiToolsLine;

export type ToolId =
  | "case"
  | "diff"
  | "stats"
  | "bibtex"
  | "format"
  | "color"
  | "latex"
  | "table"
  | "removebg"
  | "printer"
  | "qrcode";

export type ToolGroupId = "text" | "paper" | "math" | "media" | "misc";

export interface ToolGroup {
  id: ToolGroupId;
  label: string;
  icon: ToolIcon;
}

export interface ToolMeta {
  id: ToolId;
  group: ToolGroupId;
  label: string;
  description: string;
  icon: ToolIcon;
}

export const TOOL_GROUPS: ToolGroup[] = [
  { id: "text", label: "文本处理", icon: RiFileTextLine },
  { id: "paper", label: "论文工具", icon: RiGraduationCapLine },
  { id: "math", label: "数学工具", icon: RiFunctions },
  { id: "media", label: "媒体处理", icon: RiImageLine },
  { id: "misc", label: "杂项", icon: RiToolsLine },
];

export const TOOLS: ToolMeta[] = [
  {
    id: "case",
    group: "text",
    label: "大小写转换",
    description: "大小写、驼峰、蛇形等命名格式互转。",
    icon: RiFontSize2,
  },
  {
    id: "diff",
    group: "text",
    label: "文本对比",
    description: "逐行对比两段文本，支持合并与分栏视图。",
    icon: RiGitMergeLine,
  },
  {
    id: "stats",
    group: "text",
    label: "文本统计",
    description: "字数、句段、阅读时间与高频词分析。",
    icon: RiBarChart2Line,
  },
  {
    id: "bibtex",
    group: "paper",
    label: "BibTeX 转换",
    description: "把 BibTeX 条目格式化为 IEEE、APA、GB/T 7714 引用。",
    icon: RiDoubleQuotesL,
  },
  {
    id: "format",
    group: "paper",
    label: "格式转换",
    description: "LaTeX、Markdown 与纯文本互相转换。",
    icon: RiExchangeLine,
  },
  {
    id: "color",
    group: "paper",
    label: "论文配色",
    description: "按色彩理论生成配色，或选用文化风格色板。",
    icon: RiPaletteLine,
  },
  {
    id: "latex",
    group: "math",
    label: "LaTeX 转图片",
    description: "实时渲染数学公式，并导出透明背景 PNG。",
    icon: RiFunctions,
  },
  {
    id: "table",
    group: "math",
    label: "表格生成器",
    description: "可视化编辑表格，生成 LaTeX 与 Markdown 代码。",
    icon: RiTable2,
  },
  {
    id: "removebg",
    group: "media",
    label: "背景消除",
    description: "本地 AI 模型一键去除图片背景。",
    icon: RiEraserLine,
  },
  {
    id: "printer",
    group: "misc",
    label: "打印助手",
    description: "预览排版并生成 NUS SoC 内网打印命令。",
    icon: RiPrinterLine,
  },
  {
    id: "qrcode",
    group: "misc",
    label: "二维码",
    description: "生成带样式与 Logo 的二维码，或从图片识别。",
    icon: RiQrCodeLine,
  },
];

export const TOOL_IDS: readonly ToolId[] = TOOLS.map((tool) => tool.id);

export function toolMeta(id: ToolId): ToolMeta {
  return TOOLS.find((tool) => tool.id === id) ?? TOOLS[0];
}

export function isToolId(raw: unknown): raw is ToolId {
  return typeof raw === "string" && (TOOL_IDS as readonly string[]).includes(raw);
}
