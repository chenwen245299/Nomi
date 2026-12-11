import { useEffect, useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { TextStyle, ViewStyle } from "react-native";
import { RiCheckboxCircleLine, RiGitMergeLine } from "@remixicon/react";
import {
  computeDiff,
  diffToText,
  getDiffStats,
  toSplitRows,
  type DiffLine,
  type SplitRow,
} from "../logic/diff";
import { useToolState } from "../history";
import { useRestore, type ToolViewProps } from "../types";
import { MONO, useToolStyles } from "../kit";
import { ClearButton, CopyButton, EmptyBlock, Section, Segmented, TextArea, ToolPage } from "../ui";
import type { Theme } from "../../theme";
import type { DiffRecord } from "../specs";

type ViewMode = "unified" | "split";

// LCS is O(n·m) in time and memory; beyond this many cells the page would stall.
const MAX_CELLS = 6_000_000;
const AUTOSAVE_MS = 10_000;

const lineCount = (text: string) => (text ? text.split("\n").length : 0);

function makeDiffStyles(theme: Theme) {
  const { t } = theme;
  const insertFill = "rgba(48,142,120,0.09)";
  const deleteFill = "rgba(178,77,77,0.08)";
  return StyleSheet.create({
    inputs: { flexDirection: "row", gap: 14 },
    inputCol: { flex: 1, minWidth: 0 },
    toolbar: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
      justifyContent: "space-between",
    },
    statsRow: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 14 },
    statAdded: { color: t.statusGreenText, fontSize: 12.5, fontWeight: "600" },
    statRemoved: { color: t.errorText, fontSize: 12.5, fontWeight: "600" },
    statSame: { color: t.textTertiary, fontSize: 12.5 },
    noChange: { alignItems: "center", flexDirection: "row", gap: 6 },
    noChangeText: { color: t.textSecondary, fontSize: 12.5 },
    table: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      overflow: "hidden",
    },
    headerRow: {
      backgroundColor: t.cardSurfaceAlt,
      borderBottomColor: t.separator,
      borderBottomWidth: 1,
      flexDirection: "row",
    },
    headerCell: {
      color: t.textTertiary,
      fontSize: 11,
      fontWeight: "600",
      paddingVertical: 7,
    },
    body: { maxHeight: 560, overflow: "auto" } as unknown as ViewStyle,
    row: { alignItems: "stretch", flexDirection: "row" },
    insertRow: { backgroundColor: insertFill },
    deleteRow: { backgroundColor: deleteFill },
    blankRow: { backgroundColor: t.cardSurfaceAlt },
    num: {
      borderRightColor: t.rowDivider,
      borderRightWidth: 1,
      color: t.textTertiary,
      fontFamily: MONO,
      fontSize: 11,
      lineHeight: 22,
      paddingRight: 8,
      textAlign: "right",
      userSelect: "none",
      width: 46,
    } as TextStyle,
    marker: {
      fontFamily: MONO,
      fontSize: 13,
      fontWeight: "700",
      lineHeight: 22,
      textAlign: "center",
      userSelect: "none",
      width: 26,
    } as TextStyle,
    content: {
      color: t.textPrimary,
      flex: 1,
      fontFamily: MONO,
      fontSize: 12.5,
      lineHeight: 22,
      minWidth: 0,
      paddingRight: 14,
      userSelect: "text",
      whiteSpace: "pre-wrap",
      wordBreak: "break-all",
    } as TextStyle,
    insertText: { color: t.statusGreenText },
    deleteText: { color: t.errorText },
    half: { flex: 1, flexDirection: "row", minWidth: 0 },
    halfDivider: { borderRightColor: t.separator, borderRightWidth: 1 },
    emptyCard: {
      backgroundColor: t.cardSurfaceAlt,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
    },
  });
}

function UnifiedRows({ lines, s }: { lines: DiffLine[]; s: ReturnType<typeof makeDiffStyles> }) {
  return (
    <>
      {lines.map((line, index) => {
        const tone =
          line.type === "insert" ? s.insertText : line.type === "delete" ? s.deleteText : null;
        return (
          <View
            key={index}
            style={[
              s.row,
              line.type === "insert" && s.insertRow,
              line.type === "delete" && s.deleteRow,
            ]}
          >
            <Text style={s.num}>{line.oldLineNum ?? ""}</Text>
            <Text style={s.num}>{line.newLineNum ?? ""}</Text>
            <Text style={[s.marker, tone]}>
              {line.type === "delete" ? "−" : line.type === "insert" ? "+" : ""}
            </Text>
            <Text style={[s.content, tone]}>{line.value || " "}</Text>
          </View>
        );
      })}
    </>
  );
}

function SplitRows({ rows, s }: { rows: SplitRow[]; s: ReturnType<typeof makeDiffStyles> }) {
  return (
    <>
      {rows.map((row, index) => {
        const leftChanged = row.type === "delete" || row.type === "modified";
        const rightChanged = row.type === "insert" || row.type === "modified";
        return (
          <View key={index} style={s.row}>
            <View
              style={[
                s.half,
                s.halfDivider,
                leftChanged && s.deleteRow,
                row.type === "insert" && s.blankRow,
              ]}
            >
              <Text style={s.num}>{row.oldLineNum ?? ""}</Text>
              <Text style={[s.marker, s.deleteText]}>{leftChanged ? "−" : ""}</Text>
              <Text style={[s.content, leftChanged && s.deleteText]}>
                {row.oldValue ?? ""}
                {" "}
              </Text>
            </View>
            <View
              style={[s.half, rightChanged && s.insertRow, row.type === "delete" && s.blankRow]}
            >
              <Text style={s.num}>{row.newLineNum ?? ""}</Text>
              <Text style={[s.marker, s.insertText]}>{rightChanged ? "+" : ""}</Text>
              <Text style={[s.content, rightChanged && s.insertText]}>
                {row.newValue ?? ""}
                {" "}
              </Text>
            </View>
          </View>
        );
      })}
    </>
  );
}

export default function DiffViewerView({ history, restore }: ToolViewProps<DiffRecord>) {
  const { theme } = useToolStyles();
  const s = useMemo(() => makeDiffStyles(theme), [theme]);
  const [oldText, setOldText] = useToolState("diff.old", "");
  const [newText, setNewText] = useToolState("diff.new", "");
  const [viewMode, setViewMode] = useToolState<ViewMode>("diff.view", "unified");

  useRestore(restore, (record) => {
    setOldText(record.oldText);
    setNewText(record.newText);
  });

  const hasInput = oldText.trim() !== "" || newText.trim() !== "";
  const tooLarge = (lineCount(oldText) + 1) * (lineCount(newText) + 1) > MAX_CELLS;
  const lines = useMemo(
    () => (hasInput && !tooLarge ? computeDiff(oldText, newText) : []),
    [hasInput, tooLarge, oldText, newText],
  );
  const splitRows = useMemo(() => toSplitRows(lines), [lines]);
  const stats = useMemo(() => getDiffStats(lines), [lines]);
  const changed = stats.added > 0 || stats.removed > 0;

  // Muse saved a comparison after 10 s without typing; identical pairs collapse.
  useEffect(() => {
    if (!history || !hasInput || tooLarge) return;
    const timer = window.setTimeout(() => {
      void history.add({ oldText, newText, ...stats });
    }, AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
    // `stats` derives from the texts; re-arming on it would only add noise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oldText, newText, hasInput, tooLarge]);

  return (
    <ToolPage>
      <View style={s.inputs}>
        <View style={s.inputCol}>
          <Section hint={oldText ? `${lineCount(oldText)} 行` : undefined} title="原始文本">
            <TextArea
              height={200}
              mono
              onChangeText={setOldText}
              placeholder="在此粘贴原始文本…"
              value={oldText}
            />
          </Section>
        </View>
        <View style={s.inputCol}>
          <Section hint={newText ? `${lineCount(newText)} 行` : undefined} title="修改文本">
            <TextArea
              height={200}
              mono
              onChangeText={setNewText}
              placeholder="在此粘贴修改后的文本…"
              value={newText}
            />
          </Section>
        </View>
      </View>

      {!hasInput ? (
        <View style={s.emptyCard}>
          <EmptyBlock
            icon={RiGitMergeLine}
            text="在上方两个面板中粘贴文本，差异会逐行标出。"
            title="开始对比"
          />
        </View>
      ) : tooLarge ? (
        <View style={s.emptyCard}>
          <EmptyBlock
            icon={RiGitMergeLine}
            text="两侧行数相乘超过 600 万，逐行对比会让页面卡住。请拆分后再对比。"
            title="文本过长"
          />
        </View>
      ) : (
        <>
          <View style={s.toolbar}>
            <View style={s.statsRow}>
              {stats.added > 0 ? <Text style={s.statAdded}>+{stats.added} 行新增</Text> : null}
              {stats.removed > 0 ? (
                <Text style={s.statRemoved}>−{stats.removed} 行删除</Text>
              ) : null}
              <Text style={s.statSame}>{stats.unchanged} 行未变</Text>
              {!changed ? (
                <View style={s.noChange}>
                  <RiCheckboxCircleLine color={theme.t.statusGreenText} size={15} />
                  <Text style={s.noChangeText}>未发现差异</Text>
                </View>
              ) : null}
            </View>
            <View style={s.statsRow}>
              {changed ? <CopyButton label="复制差异" text={() => diffToText(lines)} /> : null}
              <ClearButton
                onPress={() => {
                  setOldText("");
                  setNewText("");
                }}
              />
              {changed ? (
                <Segmented
                  onChange={setViewMode}
                  options={[
                    { value: "unified", label: "合并视图" },
                    { value: "split", label: "分栏视图" },
                  ]}
                  value={viewMode}
                />
              ) : null}
            </View>
          </View>

          {changed ? (
            <View style={s.table}>
              <View style={s.headerRow}>
                {viewMode === "unified" ? (
                  <>
                    <Text style={[s.headerCell, { textAlign: "center", width: 46 }]}>原</Text>
                    <Text style={[s.headerCell, { textAlign: "center", width: 46 }]}>新</Text>
                    <Text style={[s.headerCell, { paddingLeft: 26 }]}>内容</Text>
                  </>
                ) : (
                  <>
                    <Text style={[s.headerCell, { flex: 1, paddingLeft: 72 }]}>原始文本</Text>
                    <Text style={[s.headerCell, { flex: 1, paddingLeft: 72 }]}>修改文本</Text>
                  </>
                )}
              </View>
              <View style={s.body}>
                {viewMode === "unified" ? (
                  <UnifiedRows lines={lines} s={s} />
                ) : (
                  <SplitRows rows={splitRows} s={s} />
                )}
              </View>
            </View>
          ) : null}
        </>
      )}
    </ToolPage>
  );
}
