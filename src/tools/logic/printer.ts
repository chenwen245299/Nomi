// NUS SoC network-printing helper, ported from Muse's Printer view: build the
// `scp` → `ssh` → `lp` command sequence and lay out N-up print previews.

export interface PrinterGroup {
  id: string;
  base: string;
  location: string;
  model: string;
  queues: string[];
}

export const PRINTER_GROUPS: PrinterGroup[] = [
  {
    id: "group_psc008",
    base: "psc008",
    location: "COM1, Basement",
    model: "LEXMARK MS821DN",
    queues: ["psc008", "psc008-sx", "psc008-nb"],
  },
  {
    id: "group_psc011",
    base: "psc011",
    location: "COM1, Basement",
    model: "LEXMARK MS821DN",
    queues: ["psc011", "psc011-sx", "psc011-nb"],
  },
  {
    id: "group_psts",
    base: "psts",
    location: "COM1, Level 1",
    model: "LEXMARK MS821DN",
    queues: ["psts", "psts-sx", "psts-nb"],
  },
  {
    id: "group_pstsb",
    base: "pstsb",
    location: "COM1, Level 1",
    model: "LEXMARK MS821DN",
    queues: ["pstsb", "pstsb-sx", "pstsb-nb"],
  },
  {
    id: "group_pstsc",
    base: "pstsc",
    location: "COM1, Level 1",
    model: "LEXMARK MS821DN",
    queues: ["pstsc", "pstsc-sx", "pstsc-nb"],
  },
  {
    id: "group_cptsc",
    base: "cptsc",
    location: "COM1-01-06",
    model: "LEXMARK CS921DE",
    queues: ["cptsc", "cptsc-dx"],
  },
  {
    id: "group_cptsc_a3",
    base: "cptsc-a3",
    location: "COM1-01-06",
    model: "LEXMARK CS921DE",
    queues: ["cptsc-a3", "cptsc-a3-dx"],
  },
  {
    id: "group_pse124",
    base: "pse124",
    location: "COM3-01-24",
    model: "LEXMARK MS810",
    queues: ["pse124", "pse124-sx"],
  },
  {
    id: "group_psf204",
    base: "psf204",
    location: "COM4, Level 2",
    model: "LEXMARK MS810",
    queues: ["psf204", "psf204-sx"],
  },
];

export type PagesPerSheet = 1 | 2 | 4 | 6 | 8 | 12 | 16;
export type LayoutDirection = "lrtb" | "tblr";
export type BorderStyle = "none" | "single" | "thick";
export type Sides = "one-sided" | "two-sided-long-edge" | "two-sided-short-edge";

export interface PrintConfig {
  printerGroupId: string;
  printerQueue: string;
  copies: number;
  pageRangeType: "all" | "custom";
  customRange: string;
  paperSize: "A4" | "A3";
  orientation: "portrait" | "landscape";
  color: "monochrome" | "color";
  pagesPerSheet: PagesPerSheet;
  layoutDirection: LayoutDirection;
  border: BorderStyle;
  sides: Sides;
}

export const DEFAULT_PRINT_CONFIG: PrintConfig = {
  printerGroupId: "group_psts",
  printerQueue: "psts",
  copies: 1,
  pageRangeType: "all",
  customRange: "",
  paperSize: "A4",
  orientation: "portrait",
  color: "monochrome",
  pagesPerSheet: 4,
  layoutDirection: "lrtb",
  border: "none",
  sides: "one-sided",
};

export function printerGroup(id: string): PrinterGroup {
  return PRINTER_GROUPS.find((group) => group.id === id) ?? PRINTER_GROUPS[2];
}

export function layoutGrid(
  pagesPerSheet: number,
  landscape: boolean,
): { cols: number; rows: number } {
  switch (pagesPerSheet) {
    case 2:
      return landscape ? { cols: 2, rows: 1 } : { cols: 1, rows: 2 };
    case 4:
      return { cols: 2, rows: 2 };
    case 6:
      return landscape ? { cols: 3, rows: 2 } : { cols: 2, rows: 3 };
    case 8:
      return landscape ? { cols: 4, rows: 2 } : { cols: 2, rows: 4 };
    case 12:
      return landscape ? { cols: 4, rows: 3 } : { cols: 3, rows: 4 };
    case 16:
      return { cols: 4, rows: 4 };
    default:
      return { cols: 1, rows: 1 };
  }
}

/** Which 1-based document page lands in a 1-based cell of a 1-based sheet. */
export function docPageIndex(config: PrintConfig, sheetIndex: number, cellIndex: number): number {
  const perSheet = config.pagesPerSheet;
  const base = (sheetIndex - 1) * perSheet;
  let visual = cellIndex - 1;
  if (config.layoutDirection === "tblr") {
    const { cols, rows } = layoutGrid(perSheet, config.orientation === "landscape");
    const col = visual % cols;
    const row = Math.floor(visual / cols);
    visual = col * rows + row;
  }
  return base + visual + 1;
}

export function lpCommand(config: PrintConfig, fileName: string): string {
  let cmd = "lp";
  if (config.printerQueue) cmd += ` -d ${config.printerQueue}`;
  if (config.copies > 1) cmd += ` -n ${config.copies}`;
  if (config.pageRangeType === "custom" && config.customRange.trim()) {
    cmd += ` -P ${config.customRange.trim()}`;
  }
  if (config.paperSize !== "A4") cmd += ` -o media=${config.paperSize}`;
  if (config.orientation === "landscape") cmd += " -o landscape";
  cmd += config.color === "monochrome" ? " -o ColorModel=Gray" : " -o ColorModel=Color";
  cmd += ` -o sides=${config.sides}`;
  if (config.pagesPerSheet !== 1) {
    cmd += ` -o number-up=${config.pagesPerSheet}`;
    if (config.layoutDirection !== "lrtb") cmd += ` -o number-up-layout=${config.layoutDirection}`;
  }
  if (config.border === "single") cmd += " -o page-border=single";
  else if (config.border === "thick") cmd += " -o page-border=single-thick";
  cmd += ` ${fileName ? `"${fileName}"` : '"[File]"'}`;
  return cmd;
}

export function fullCommand(
  config: PrintConfig,
  socId: string,
  filePath: string,
  fileName: string,
): string {
  const user = socId.trim() || "STUDENTNAME";
  const path = filePath ? `"${filePath}"` : '"[File_Path]"';
  return [
    "# 1. 传文件到内网",
    `scp ${path} ${user}@stu.comp.nus.edu.sg:~`,
    "",
    "# 2. 登录内网",
    `ssh ${user}@stu.comp.nus.edu.sg`,
    "",
    "# 3. 执行打印",
    lpCommand(config, fileName),
  ].join("\n");
}
