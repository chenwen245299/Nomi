// LaTeX / Markdown table generation, ported from Muse's TableGenerator view.

export type ColumnAlign = "l" | "c" | "r";
export type LatexTableStyle = "basic" | "booktabs";

export interface TableSnapshot {
  tableData: string[][];
  colAligns: ColumnAlign[];
  hasHeader: boolean;
  latexStyle: LatexTableStyle;
}

export const TABLE_LIMITS = { minRows: 1, maxRows: 20, minCols: 1, maxCols: 10 } as const;
export const INITIAL_ROWS = 3;
export const INITIAL_COLS = 3;

export function emptyTable(rows = INITIAL_ROWS, cols = INITIAL_COLS): TableSnapshot {
  return {
    tableData: Array.from({ length: rows }, () => Array.from({ length: cols }, () => "")),
    colAligns: Array.from({ length: cols }, () => "l"),
    hasHeader: true,
    latexStyle: "booktabs",
  };
}

const LATEX_ESCAPES: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "&": "\\&",
  "%": "\\%",
  $: "\\$",
  "#": "\\#",
  _: "\\_",
  "^": "\\^{}",
  "~": "\\~{}",
  "{": "\\{",
  "}": "\\}",
};

function escapeLatex(s: string): string {
  return s.replace(/[\\&%$#_^~{}]/g, (ch) => LATEX_ESCAPES[ch] ?? ch);
}

export function toLatex({ tableData, colAligns, hasHeader, latexStyle }: TableSnapshot): string {
  const cols = tableData[0]?.length ?? 0;
  if (!tableData.length || !cols) return "";
  const aligns = colAligns.slice(0, cols);
  const formatRow = (row: string[]) => "    " + row.map(escapeLatex).join(" & ") + " \\\\";
  const lines: string[] = ["\\begin{table}[h]", "    \\centering"];

  if (latexStyle === "booktabs") {
    lines.push(`    \\begin{tabular}{${aligns.join("")}}`, "    \\toprule");
    tableData.forEach((row, ri) => {
      lines.push(formatRow(row));
      if (ri === 0 && hasHeader) lines.push("    \\midrule");
    });
    lines.push("    \\bottomrule");
  } else {
    lines.push(`    \\begin{tabular}{|${aligns.join("|")}|}`, "    \\hline");
    tableData.forEach((row, ri) => {
      lines.push(formatRow(row));
      if (ri === 0 && hasHeader) lines.push("    \\hline");
      lines.push("    \\hline");
    });
  }

  lines.push(
    "    \\end{tabular}",
    "    \\caption{Caption}",
    "    \\label{tab:label}",
    "\\end{table}",
  );
  return lines.join("\n");
}

export function toMarkdown({ tableData, colAligns, hasHeader }: TableSnapshot): string {
  const cols = tableData[0]?.length ?? 0;
  if (!tableData.length || !cols) return "";
  const aligns = colAligns.slice(0, cols);
  const header = hasHeader
    ? tableData[0].map((c, i) => c || `Col ${i + 1}`)
    : Array.from({ length: cols }, (_, i) => `Col ${i + 1}`);
  const separator = aligns.map((a) => (a === "l" ? ":---" : a === "c" ? ":---:" : "---:"));
  const body = hasHeader ? tableData.slice(1) : tableData;
  return [
    "| " + header.join(" | ") + " |",
    "| " + separator.join(" | ") + " |",
    ...body.map((row) => "| " + row.map((c) => c || " ").join(" | ") + " |"),
  ].join("\n");
}
