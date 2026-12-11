import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { TextStyle } from "react-native";
import {
  emptyTable,
  TABLE_LIMITS,
  toLatex,
  toMarkdown,
  type ColumnAlign,
  type LatexTableStyle,
  type TableSnapshot,
} from "../logic/table";
import { useToolState } from "../history";
import { useRestore, type ToolViewProps } from "../types";
import { MONO, useToolStyles, type PressState } from "../kit";
import {
  ClearButton,
  CopyButton,
  Pill,
  Section,
  Segmented,
  Stepper,
  Toggle,
  ToolPage,
} from "../ui";
import { cardShadow, motion, type Accent, type Theme } from "../../theme";
import type { TableRecord } from "../specs";

const ALIGNS: { value: ColumnAlign; label: string; title: string }[] = [
  { value: "l", label: "L", title: "左对齐" },
  { value: "c", label: "C", title: "居中" },
  { value: "r", label: "R", title: "右对齐" },
];

const CELL_WIDTH = 150;

function makeTableStyles(theme: Theme, accent: Accent) {
  const { t } = theme;
  return StyleSheet.create({
    grid: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      overflow: "hidden",
    },
    row: { flexDirection: "row" },
    alignRow: {
      backgroundColor: t.cardSurfaceAlt,
      borderBottomColor: t.separator,
      borderBottomWidth: 1,
    },
    alignCell: {
      alignItems: "center",
      borderRightColor: t.rowDivider,
      borderRightWidth: 1,
      flexDirection: "row",
      gap: 2,
      justifyContent: "center",
      paddingVertical: 6,
      width: CELL_WIDTH,
    },
    alignButton: {
      alignItems: "center",
      borderRadius: 6,
      height: 24,
      justifyContent: "center",
      width: 26,
    },
    alignButtonActive: { backgroundColor: accent.accent },
    alignText: { color: t.textTertiary, fontSize: 11, fontWeight: "700" },
    alignTextActive: { color: t.onAccent },
    cell: {
      borderBottomColor: t.rowDivider,
      borderBottomWidth: 1,
      borderRightColor: t.rowDivider,
      borderRightWidth: 1,
      width: CELL_WIDTH,
    },
    headerCell: { backgroundColor: accent.wash },
    cellInput: {
      color: t.textPrimary,
      fontFamily: MONO,
      fontSize: 12.5,
      height: 38,
      outlineStyle: "none",
      paddingHorizontal: 11,
    } as unknown as TextStyle,
    headerInput: { fontWeight: "700" },
    outputs: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
    outputCol: { flexBasis: 380, flexGrow: 1, minWidth: 0 },
  });
}

export default function TableGeneratorView({ history, restore }: ToolViewProps<TableRecord>) {
  const { styles, theme, accent } = useToolStyles();
  const s = useMemo(() => makeTableStyles(theme, accent), [theme, accent]);
  const [table, setTable] = useToolState<TableSnapshot>("table.snapshot", emptyTable);
  const { tableData, colAligns, hasHeader, latexStyle } = table;
  const rows = tableData.length;
  const cols = tableData[0]?.length ?? 0;

  const latex = useMemo(() => toLatex(table), [table]);
  const markdown = useMemo(() => toMarkdown(table), [table]);

  useRestore(restore, (record) =>
    setTable({
      tableData: record.tableData,
      colAligns: record.colAligns,
      hasHeader: record.hasHeader,
      latexStyle: record.latexStyle,
    }),
  );

  const patch = (next: Partial<TableSnapshot>) => setTable((current) => ({ ...current, ...next }));

  const setRows = (count: number) =>
    patch({
      tableData:
        count > rows
          ? [
              ...tableData,
              ...Array.from({ length: count - rows }, () => Array<string>(cols).fill("")),
            ]
          : tableData.slice(0, count),
    });

  const setCols = (count: number) =>
    patch({
      tableData: tableData.map((row) =>
        count > cols ? [...row, ...Array<string>(count - cols).fill("")] : row.slice(0, count),
      ),
      colAligns:
        count > cols
          ? [...colAligns, ...Array<ColumnAlign>(count - cols).fill("l")]
          : colAligns.slice(0, count),
    });

  const setCell = (ri: number, ci: number, value: string) =>
    setTable((current) => ({
      ...current,
      tableData: current.tableData.map((row, r) =>
        r === ri ? row.map((cell, c) => (c === ci ? value : cell)) : row,
      ),
    }));

  const snapshot = () => ({
    tableData: tableData.map((row) => [...row]),
    colAligns: [...colAligns],
    hasHeader,
    latexStyle,
  });

  return (
    <ToolPage>
      <View style={styles.wrapRow}>
        <Stepper
          label="行数"
          max={TABLE_LIMITS.maxRows}
          min={TABLE_LIMITS.minRows}
          onChange={setRows}
          value={rows}
        />
        <Stepper
          label="列数"
          max={TABLE_LIMITS.maxCols}
          min={TABLE_LIMITS.minCols}
          onChange={setCols}
          value={cols}
        />
        <Toggle
          label="表头行"
          onChange={(value) => patch({ hasHeader: value })}
          value={hasHeader}
        />
        <Segmented<LatexTableStyle>
          onChange={(value) => patch({ latexStyle: value })}
          options={[
            { value: "basic", label: "Basic" },
            { value: "booktabs", label: "Booktabs" },
          ]}
          value={latexStyle}
        />
        <ClearButton onPress={() => setTable(emptyTable())} />
      </View>

      <Section title="表格数据">
        <View style={s.grid}>
          <ScrollView horizontal>
            <View>
              <View style={[s.row, s.alignRow]}>
                {colAligns.slice(0, cols).map((align, ci) => (
                  <View key={ci} style={s.alignCell}>
                    {ALIGNS.map((option) => {
                      const active = align === option.value;
                      return (
                        <Pressable
                          accessibilityLabel={`第 ${ci + 1} 列${option.title}`}
                          accessibilityRole="button"
                          key={option.value}
                          onPress={() =>
                            patch({
                              colAligns: colAligns.map((value, index) =>
                                index === ci ? option.value : value,
                              ),
                            })
                          }
                          style={({ hovered }: PressState) => [
                            s.alignButton,
                            motion,
                            hovered && !active && styles.ghostButtonHover,
                            active && s.alignButtonActive,
                          ]}
                        >
                          <Text style={[s.alignText, active && s.alignTextActive]}>
                            {option.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
              {tableData.map((row, ri) => {
                const isHeader = ri === 0 && hasHeader;
                return (
                  <View key={ri} style={s.row}>
                    {row.map((cell, ci) => (
                      <View key={ci} style={[s.cell, isHeader && s.headerCell]}>
                        <TextInput
                          accessibilityLabel={`第 ${ri + 1} 行第 ${ci + 1} 列`}
                          onChangeText={(value) => setCell(ri, ci, value)}
                          placeholder={isHeader ? `Col ${ci + 1}` : ""}
                          placeholderTextColor={theme.t.textTertiary}
                          style={[s.cellInput, isHeader && s.headerInput]}
                          value={cell}
                        />
                      </View>
                    ))}
                  </View>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </Section>

      <View style={s.outputs}>
        <View style={s.outputCol}>
          <Section
            actions={<CopyButton onCopied={() => void history?.add(snapshot())} text={latex} />}
            hint={latexStyle === "booktabs" ? <Pill neutral>需要 booktabs 宏包</Pill> : undefined}
            title="LaTeX 代码"
          >
            <View style={styles.codeBlock}>
              <ScrollView horizontal>
                <Text selectable style={styles.codeText}>
                  {latex}
                </Text>
              </ScrollView>
            </View>
          </Section>
        </View>
        <View style={s.outputCol}>
          <Section
            actions={<CopyButton onCopied={() => void history?.add(snapshot())} text={markdown} />}
            title="Markdown 代码"
          >
            <View style={styles.codeBlock}>
              <ScrollView horizontal>
                <Text selectable style={styles.codeText}>
                  {markdown}
                </Text>
              </ScrollView>
            </View>
          </Section>
        </View>
      </View>
    </ToolPage>
  );
}
