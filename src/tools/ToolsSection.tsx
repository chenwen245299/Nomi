import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { ViewStyle } from "react-native";
import { confirm as tauriConfirm } from "@tauri-apps/plugin-dialog";
import {
  RiArrowDownSLine,
  RiArrowRightSLine,
  RiCloseLine,
  RiDeleteBinLine,
  RiErrorWarningLine,
  RiHistoryLine,
  RiLayoutGridLine,
  RiSearch2Line,
} from "@remixicon/react";
import { readToolBytes, isTauri } from "./api";
import { useToolHistory, type HistoryBase, type ToolHistory } from "./history";
import { useToolView } from "./modules";
import { TOOL_GROUPS, TOOLS, toolMeta, type ToolId, type ToolMeta } from "./registry";
import { HISTORY_SPECS } from "./specs";
import type { HistoryItemView, RestoreRequest, ToolHistorySpec } from "./types";
import { CHECKERBOARD, MONO, type PressState } from "./kit";
import { EmptyBlock, Spinner } from "./ui";
import {
  cardShadow,
  enterUp,
  motion,
  SHELL_HEADER_HEIGHT,
  useTheme,
  type Accent,
  type Theme,
} from "../theme";

const COLLAPSED_KEY = "nomi.tools.collapsedGroups";
const HISTORY_OPEN_KEY = "nomi.tools.historyOpen";
const HISTORY_PANEL_WIDTH = 320;

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Persistence is a convenience; the in-memory state still works.
  }
}

async function confirmClear(message: string): Promise<boolean> {
  try {
    if (isTauri()) return await tauriConfirm(message, { title: "清空历史记录", kind: "warning" });
  } catch {
    // Fall through to the browser dialog in local preview mode.
  }
  return typeof window !== "undefined" ? window.confirm(message) : true;
}

function makeStyles(theme: Theme, accent: Accent) {
  const { t } = theme;
  return StyleSheet.create({
    // ── Collection ──
    collection: { flex: 1, minHeight: 0 },
    controls: { padding: 10, paddingBottom: 6 },
    search: {
      alignItems: "center",
      backgroundColor: t.controlIdle,
      borderColor: t.controlBorder,
      borderRadius: 9,
      borderWidth: 1,
      flexDirection: "row",
      gap: 6,
      minHeight: 34,
      paddingHorizontal: 9,
    },
    searchFocused: { backgroundColor: t.cardSurface, borderColor: accent.accent },
    searchInput: {
      color: t.textPrimary,
      flex: 1,
      fontSize: 11.5,
      minWidth: 0,
      outlineStyle: "none",
      padding: 0,
    } as unknown as ViewStyle,
    list: { gap: 6, paddingBottom: 16, paddingHorizontal: 8, paddingTop: 2 },
    group: { gap: 2 },
    groupHeader: {
      alignItems: "center",
      borderRadius: 9,
      flexDirection: "row",
      gap: 5,
      minHeight: 32,
      paddingHorizontal: 9,
    },
    groupName: { color: accent.accentText, flex: 1, fontSize: 11.5, fontWeight: "700" },
    groupCount: {
      backgroundColor: accent.iconBadge,
      borderRadius: 999,
      color: accent.accentText,
      fontSize: 10,
      fontWeight: "700",
      minWidth: 20,
      overflow: "hidden",
      paddingHorizontal: 6,
      paddingVertical: 2,
      textAlign: "center",
    },
    row: {
      alignItems: "center",
      borderRadius: 10,
      flexDirection: "row",
      gap: 9,
      minHeight: 46,
      paddingHorizontal: 8,
      width: "100%",
    },
    rowIndented: { marginLeft: 9, width: "auto" },
    rowActive: { backgroundColor: accent.selectedFill },
    rowHover: { backgroundColor: t.controlHover },
    rowIcon: {
      alignItems: "center",
      backgroundColor: accent.iconBadge,
      borderRadius: 8,
      height: 30,
      justifyContent: "center",
      width: 30,
    },
    rowText: { flex: 1, gap: 2, minWidth: 0 },
    rowName: { color: t.textPrimary, fontSize: 12.5, fontWeight: "600" },
    rowNameActive: { color: accent.accentText },
    rowMeta: { color: t.textTertiary, fontSize: 10.5 },
    listEmpty: { color: t.textTertiary, fontSize: 12, paddingVertical: 24, textAlign: "center" },

    // ── Main column ──
    main: { flex: 1, minHeight: 0 },
    header: {
      alignItems: "center",
      borderBottomColor: t.separator,
      borderBottomWidth: 1,
      flexDirection: "row",
      gap: 12,
      height: SHELL_HEADER_HEIGHT,
      justifyContent: "space-between",
      minHeight: SHELL_HEADER_HEIGHT,
      paddingHorizontal: 24,
    },
    headerTitleBlock: { flex: 1, minWidth: 0 },
    title: { color: t.textPrimary, fontSize: 15, fontWeight: "600", letterSpacing: -0.2 },
    subtitle: { color: t.textTertiary, fontSize: 11.5, marginTop: 1 },
    headerButton: {
      alignItems: "center",
      backgroundColor: t.controlIdle,
      borderColor: t.controlBorder,
      borderRadius: 9,
      borderWidth: 1,
      flexDirection: "row",
      gap: 6,
      height: 30,
      paddingHorizontal: 10,
    },
    headerButtonActive: {
      backgroundColor: accent.selectedFill,
      borderColor: `rgba(${accent.rgb},0.32)`,
    },
    headerButtonText: { color: t.textSecondary, fontSize: 12, fontWeight: "600" },
    headerButtonTextActive: { color: accent.accentText },
    headerCount: { color: t.textTertiary, fontSize: 11, fontVariant: ["tabular-nums"] },
    body: { flex: 1, flexDirection: "row", minHeight: 0 },
    toolArea: { flex: 1, minHeight: 0, minWidth: 0 },
    loading: { alignItems: "center", flex: 1, gap: 10, justifyContent: "center" },
    loadingText: { color: t.textTertiary, fontSize: 12 },

    // ── Overview ──
    overview: { gap: 26, marginHorizontal: "auto", maxWidth: 1080, padding: 24, width: "100%" },
    overviewIntro: { gap: 4 },
    overviewTitle: { color: t.textPrimary, fontSize: 18, fontWeight: "700", letterSpacing: -0.3 },
    overviewText: { color: t.textSecondary, fontSize: 12.5, lineHeight: 19 },
    overviewGroup: { gap: 10 },
    overviewGroupTitle: { color: t.textSecondary, fontSize: 12, fontWeight: "600" },
    cardGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    card: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 14,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      flexBasis: 230,
      flexGrow: 1,
      gap: 10,
      maxWidth: 360,
      padding: 16,
    },
    cardHover: {
      borderColor: `rgba(${accent.rgb},0.35)`,
      transform: [{ translateY: -1 }],
    },
    cardIcon: {
      alignItems: "center",
      backgroundColor: accent.iconBadge,
      borderRadius: 10,
      height: 36,
      justifyContent: "center",
      width: 36,
    },
    cardTitle: { color: t.textPrimary, fontSize: 13, fontWeight: "600" },
    cardText: { color: t.textTertiary, fontSize: 11.5, lineHeight: 17 },

    // ── History panel ──
    panel: {
      backgroundColor: t.cardSurfaceAlt,
      borderLeftColor: t.separator,
      borderLeftWidth: 1,
      width: HISTORY_PANEL_WIDTH,
    },
    panelHeader: {
      alignItems: "center",
      borderBottomColor: t.separator,
      borderBottomWidth: 1,
      flexDirection: "row",
      gap: 6,
      justifyContent: "space-between",
      minHeight: 44,
      paddingLeft: 16,
      paddingRight: 8,
    },
    panelTitle: { color: t.textPrimary, fontSize: 13, fontWeight: "600" },
    panelCount: { color: t.textTertiary, fontSize: 11 },
    panelActions: { alignItems: "center", flexDirection: "row", gap: 2 },
    iconButton: {
      alignItems: "center",
      borderRadius: 7,
      flexDirection: "row",
      gap: 4,
      height: 28,
      justifyContent: "center",
      minWidth: 28,
      paddingHorizontal: 6,
    },
    iconButtonText: { color: t.errorText, fontSize: 11.5, fontWeight: "600" },
    panelList: { gap: 14, padding: 10 },
    dayGroup: { gap: 4 },
    dayLabel: {
      color: t.textTertiary,
      fontSize: 10.5,
      fontWeight: "700",
      letterSpacing: 0.3,
      paddingHorizontal: 6,
    },
    item: {
      alignItems: "flex-start",
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 11,
      borderWidth: 1,
      flexDirection: "row",
      gap: 10,
      padding: 10,
    },
    itemHover: { borderColor: `rgba(${accent.rgb},0.35)` },
    thumb: {
      borderColor: t.separator,
      borderRadius: 8,
      borderWidth: 1,
      height: 44,
      overflow: "hidden",
      width: 44,
    },
    itemBody: { flex: 1, gap: 4, minWidth: 0 },
    itemTitle: { color: t.textPrimary, fontSize: 12, fontWeight: "600", lineHeight: 17 },
    itemMono: { fontFamily: MONO, fontSize: 11.5, fontWeight: "500" },
    itemDetail: { color: t.textTertiary, fontSize: 11 },
    itemMeta: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 5 },
    badge: {
      backgroundColor: t.controlIdle,
      borderRadius: 6,
      color: t.textSecondary,
      fontSize: 10,
      fontWeight: "600",
      overflow: "hidden",
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    time: {
      color: t.textTertiary,
      fontSize: 10.5,
      fontVariant: ["tabular-nums"],
      marginLeft: "auto",
    },
    deleteButton: {
      alignItems: "center",
      borderRadius: 7,
      height: 24,
      justifyContent: "center",
      width: 24,
    },
  });
}

type Styles = ReturnType<typeof makeStyles>;

function useSectionStyles(accent: Accent) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme, accent), [theme, accent]);
  return { styles, theme };
}

// ── Collection: searchable, grouped tool list ───────────────────────────────

export function ToolsCollection({
  accent,
  selectedId,
  onSelect,
}: {
  accent: Accent;
  selectedId: ToolId | null;
  onSelect: (id: ToolId | null) => void;
}) {
  const { styles, theme } = useSectionStyles(accent);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(
    () => new Set(readStored<string[]>(COLLAPSED_KEY, [])),
  );

  const needle = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      TOOL_GROUPS.map((group) => ({
        ...group,
        tools: TOOLS.filter(
          (tool) =>
            tool.group === group.id &&
            (!needle ||
              `${tool.label} ${tool.description} ${group.label}`.toLowerCase().includes(needle)),
        ),
      })).filter((group) => group.tools.length > 0),
    [needle],
  );

  const toggleGroup = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeStored(COLLAPSED_KEY, [...next]);
      return next;
    });

  const row = (tool: ToolMeta | null, indented: boolean) => {
    const active = tool ? selectedId === tool.id : selectedId === null;
    const Icon = tool?.icon ?? RiLayoutGridLine;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        key={tool?.id ?? "overview"}
        onPress={() => onSelect(tool?.id ?? null)}
        style={({ hovered }: PressState) => [
          styles.row,
          indented && styles.rowIndented,
          motion,
          active && styles.rowActive,
          hovered && !active && styles.rowHover,
        ]}
      >
        <View style={styles.rowIcon}>
          <Icon color={accent.accentText} size={16} />
        </View>
        <View style={styles.rowText}>
          <Text numberOfLines={1} style={[styles.rowName, active && styles.rowNameActive]}>
            {tool?.label ?? "全部工具"}
          </Text>
          <Text numberOfLines={1} style={styles.rowMeta}>
            {tool?.description ?? `${TOOLS.length} 个工具 · 按类别浏览`}
          </Text>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.collection}>
      <View style={styles.controls}>
        <View style={[styles.search, motion, focused && styles.searchFocused]}>
          <RiSearch2Line color={focused ? accent.accentText : theme.t.textTertiary} size={14} />
          <TextInput
            accessibilityLabel="搜索工具"
            onBlur={() => setFocused(false)}
            onChangeText={setQuery}
            onFocus={() => setFocused(true)}
            placeholder="搜索工具…"
            placeholderTextColor={theme.t.textTertiary}
            style={styles.searchInput}
            value={query}
          />
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.list}>
        {!needle ? row(null, false) : null}
        {groups.length === 0 ? (
          <Text style={styles.listEmpty}>没有匹配的工具</Text>
        ) : (
          groups.map((group) => {
            const isCollapsed = !needle && collapsed.has(group.id);
            return (
              <View key={group.id} style={styles.group}>
                <Pressable
                  accessibilityLabel={`${group.label}，${group.tools.length} 个工具，${isCollapsed ? "展开" : "折叠"}`}
                  accessibilityRole="button"
                  onPress={() => toggleGroup(group.id)}
                  style={({ hovered }: PressState) => [
                    styles.groupHeader,
                    hovered && styles.rowHover,
                  ]}
                >
                  {isCollapsed ? (
                    <RiArrowRightSLine color={accent.accentText} size={16} />
                  ) : (
                    <RiArrowDownSLine color={accent.accentText} size={16} />
                  )}
                  <Text numberOfLines={1} style={styles.groupName}>
                    {group.label}
                  </Text>
                  <Text style={styles.groupCount}>{group.tools.length}</Text>
                </Pressable>
                {!isCollapsed && group.tools.map((tool) => row(tool, true))}
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

// ── Main column ──────────────────────────────────────────────────────────────

export function ToolsMainColumn({
  accent,
  toolId,
  onSelectTool,
}: {
  accent: Accent;
  toolId: ToolId | null;
  onSelectTool: (id: ToolId | null) => void;
}) {
  const { styles } = useSectionStyles(accent);
  const [historyOpen, setHistoryOpen] = useState(() => readStored(HISTORY_OPEN_KEY, false));
  const meta = toolId ? toolMeta(toolId) : null;

  const toggleHistory = () =>
    setHistoryOpen((open) => {
      writeStored(HISTORY_OPEN_KEY, !open);
      return !open;
    });

  if (!toolId || !meta) {
    return (
      <View style={styles.main}>
        <View style={styles.header}>
          <View style={styles.headerTitleBlock}>
            <Text numberOfLines={1} style={styles.title}>
              工具箱
            </Text>
            <Text numberOfLines={1} style={styles.subtitle}>
              写作、论文与日常处理的小工具，全部在本地运行。
            </Text>
          </View>
        </View>
        <Overview accent={accent} onSelect={onSelectTool} />
      </View>
    );
  }

  return (
    <View style={styles.main}>
      {/* Keyed by tool so its history hook and restore state start fresh. */}
      <ToolHost
        accent={accent}
        historyOpen={historyOpen}
        key={toolId}
        meta={meta}
        onToggleHistory={toggleHistory}
      />
    </View>
  );
}

function ToolHeader({
  accent,
  meta,
  children,
}: {
  accent: Accent;
  meta: ToolMeta;
  children?: ReactNode;
}) {
  const { styles } = useSectionStyles(accent);
  return (
    <View style={styles.header}>
      <View style={styles.headerTitleBlock}>
        <Text numberOfLines={1} style={styles.title}>
          {meta.label}
        </Text>
        <Text numberOfLines={1} style={styles.subtitle}>
          {meta.description}
        </Text>
      </View>
      {children}
    </View>
  );
}

function ToolHost({
  accent,
  meta,
  historyOpen,
  onToggleHistory,
}: {
  accent: Accent;
  meta: ToolMeta;
  historyOpen: boolean;
  onToggleHistory: () => void;
}) {
  const { styles, theme } = useSectionStyles(accent);
  const spec = HISTORY_SPECS[meta.id] ?? null;
  const history = useToolHistory(spec?.config ?? null);
  const [restore, setRestore] = useState<RestoreRequest<HistoryBase> | null>(null);
  const { View: ToolView, error } = useToolView(meta.id);
  const showPanel = Boolean(spec && history && historyOpen);

  return (
    <>
      <ToolHeader accent={accent} meta={meta}>
        {spec ? (
          <Pressable
            accessibilityLabel={historyOpen ? "隐藏历史记录" : "显示历史记录"}
            accessibilityRole="button"
            accessibilityState={{ selected: historyOpen }}
            onPress={onToggleHistory}
            style={({ hovered, pressed }: PressState) => [
              styles.headerButton,
              motion,
              historyOpen && styles.headerButtonActive,
              hovered && !historyOpen && ({ backgroundColor: theme.t.controlHover } as ViewStyle),
              pressed && { opacity: 0.85 },
            ]}
          >
            <RiHistoryLine
              color={historyOpen ? accent.accentText : theme.t.textSecondary}
              size={15}
            />
            <Text style={[styles.headerButtonText, historyOpen && styles.headerButtonTextActive]}>
              历史记录
            </Text>
            {history && history.records.length > 0 ? (
              <Text style={styles.headerCount}>{history.records.length}</Text>
            ) : null}
          </Pressable>
        ) : null}
      </ToolHeader>
      <View style={styles.body}>
        <View style={styles.toolArea}>
          {ToolView ? (
            <ToolView history={history} restore={restore} />
          ) : (
            <View style={styles.loading}>
              {error ? (
                <EmptyBlock icon={RiErrorWarningLine} text={error} title="工具加载失败" />
              ) : (
                <>
                  <Spinner color={accent.accentText} size={18} />
                  <Text style={styles.loadingText}>正在载入 {meta.label}…</Text>
                </>
              )}
            </View>
          )}
        </View>
        {showPanel && spec && history ? (
          <HistoryPanel
            accent={accent}
            history={history}
            onClose={onToggleHistory}
            onRestore={(record) =>
              setRestore((current) => ({ record, nonce: (current?.nonce ?? 0) + 1 }))
            }
            spec={spec}
          />
        ) : null}
      </View>
    </>
  );
}

function Overview({ accent, onSelect }: { accent: Accent; onSelect: (id: ToolId) => void }) {
  const { styles } = useSectionStyles(accent);
  return (
    <ScrollView style={{ flex: 1 }}>
      <View style={[styles.overview, enterUp()]}>
        {TOOL_GROUPS.map((group) => (
          <View key={group.id} style={styles.overviewGroup}>
            <Text style={styles.overviewGroupTitle}>{group.label}</Text>
            <View style={styles.cardGrid}>
              {TOOLS.filter((tool) => tool.group === group.id).map((tool) => {
                const Icon = tool.icon;
                return (
                  <Pressable
                    accessibilityLabel={tool.label}
                    accessibilityRole="button"
                    key={tool.id}
                    onPress={() => onSelect(tool.id)}
                    style={({ hovered, pressed }: PressState) => [
                      styles.card,
                      motion,
                      hovered && styles.cardHover,
                      pressed && { opacity: 0.9 },
                    ]}
                  >
                    <View style={styles.cardIcon}>
                      <Icon color={accent.accentText} size={18} />
                    </View>
                    <View style={{ gap: 4 }}>
                      <Text style={styles.cardTitle}>{tool.label}</Text>
                      <Text style={styles.cardText}>{tool.description}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

// ── History panel ────────────────────────────────────────────────────────────

function dayLabel(date: Date, now: Date): string {
  const start = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diff = Math.round((start(now) - start(date)) / 86_400_000);
  if (diff === 0) return "今天";
  if (diff === 1) return "昨天";
  const label = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === now.getFullYear() ? label : `${date.getFullYear()}年${label}`;
}

const timeLabel = (date: Date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

function HistoryPanel({
  accent,
  spec,
  history,
  onRestore,
  onClose,
}: {
  accent: Accent;
  spec: ToolHistorySpec<HistoryBase>;
  history: ToolHistory<HistoryBase>;
  onRestore: (record: HistoryBase) => void;
  onClose: () => void;
}) {
  const { styles, theme } = useSectionStyles(accent);
  const days = useMemo(() => {
    const now = new Date();
    const grouped = new Map<string, HistoryBase[]>();
    for (const record of history.records) {
      const date = new Date(record.timestamp);
      const label = Number.isNaN(date.getTime()) ? "更早" : dayLabel(date, now);
      grouped.set(label, [...(grouped.get(label) ?? []), record]);
    }
    return [...grouped];
  }, [history.records]);

  const clearAll = async () => {
    if (
      await confirmClear(
        `确定清空全部 ${history.records.length} 条历史记录吗？相关图片也会一并删除。`,
      )
    ) {
      await history.clear();
    }
  };

  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <View style={{ alignItems: "baseline", flexDirection: "row", gap: 8 }}>
          <Text style={styles.panelTitle}>历史记录</Text>
          {history.records.length > 0 ? (
            <Text style={styles.panelCount}>{history.records.length} 条</Text>
          ) : null}
        </View>
        <View style={styles.panelActions}>
          {history.records.length > 0 ? (
            <Pressable
              accessibilityLabel="清空全部历史记录"
              accessibilityRole="button"
              onPress={() => void clearAll()}
              style={({ hovered }: PressState) => [
                styles.iconButton,
                motion,
                hovered && { backgroundColor: "rgba(178,77,77,0.08)" },
              ]}
            >
              <RiDeleteBinLine color={theme.t.errorText} size={14} />
              <Text style={styles.iconButtonText}>清空</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityLabel="关闭历史记录"
            accessibilityRole="button"
            onPress={onClose}
            style={({ hovered }: PressState) => [
              styles.iconButton,
              motion,
              hovered && { backgroundColor: theme.t.controlHover },
            ]}
          >
            <RiCloseLine color={theme.t.textSecondary} size={16} />
          </Pressable>
        </View>
      </View>

      {!history.loaded ? (
        <View style={styles.loading}>
          <Spinner color={accent.accentText} />
        </View>
      ) : history.records.length === 0 ? (
        <View style={styles.loading}>
          <EmptyBlock icon={RiHistoryLine} text={spec.emptyHint} title="暂无历史记录" />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.panelList}>
          {days.map(([label, records]) => (
            <View key={label} style={styles.dayGroup}>
              <Text style={styles.dayLabel}>{label}</Text>
              {records.map((record) => (
                <HistoryItem
                  key={record.id}
                  onDelete={() => void history.remove(record.id)}
                  onRestore={() => onRestore(record)}
                  record={record}
                  styles={styles}
                  theme={theme}
                  view={spec.describe(record)}
                />
              ))}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function HistoryItem({
  record,
  view,
  styles,
  theme,
  onRestore,
  onDelete,
}: {
  record: HistoryBase;
  view: HistoryItemView;
  styles: Styles;
  theme: Theme;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const date = new Date(record.timestamp);
  return (
    <Pressable
      accessibilityHint="点击恢复到工具中"
      accessibilityLabel={view.title}
      accessibilityRole="button"
      onPress={onRestore}
      style={({ hovered }: PressState) => [styles.item, motion, hovered && styles.itemHover]}
    >
      {({ hovered }: PressState) => (
        <>
          {view.thumbnail ? <HistoryThumb styles={styles} thumbnail={view.thumbnail} /> : null}
          <View style={styles.itemBody}>
            <Text numberOfLines={2} style={[styles.itemTitle, view.mono && styles.itemMono]}>
              {view.title}
            </Text>
            {view.detail ? (
              <Text numberOfLines={1} style={styles.itemDetail}>
                {view.detail}
              </Text>
            ) : null}
            <View style={styles.itemMeta}>
              {view.badges?.map((badge) => (
                <Text key={badge} style={styles.badge}>
                  {badge}
                </Text>
              ))}
              {!Number.isNaN(date.getTime()) ? (
                <Text style={styles.time}>{timeLabel(date)}</Text>
              ) : null}
            </View>
          </View>
          {/* Fade, never swap, the delete button: swapping nodes on hover eats clicks.
              No button role: the row is already a <button>, and buttons can't nest. */}
          <Pressable
            accessibilityLabel="删除这条记录"
            onPress={(event) => {
              event.stopPropagation();
              onDelete();
            }}
            style={({ hovered: overDelete }: PressState) => [
              styles.deleteButton,
              motion,
              { opacity: hovered ? 1 : 0 },
              overDelete && { backgroundColor: "rgba(178,77,77,0.08)" },
            ]}
          >
            <RiDeleteBinLine color={theme.t.errorText} size={13} />
          </Pressable>
        </>
      )}
    </Pressable>
  );
}

function HistoryThumb({
  thumbnail,
  styles,
}: {
  thumbnail: NonNullable<HistoryItemView["thumbnail"]>;
  styles: Styles;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    void readToolBytes(thumbnail.path, thumbnail.mime).then((blob) => {
      if (!alive || !blob) return;
      created = URL.createObjectURL(blob);
      setUrl(created);
    });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [thumbnail.path, thumbnail.mime]);
  return (
    <View style={[styles.thumb, thumbnail.checker ? (CHECKERBOARD as object) : null]}>
      {url ? (
        <img alt="" src={url} style={{ height: "100%", objectFit: "contain", width: "100%" }} />
      ) : null}
    </View>
  );
}
