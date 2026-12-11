import { useEffect, useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  RiAlignJustify,
  RiAlignLeft,
  RiBarChart2Line,
  RiChat3Line,
  RiHashtag,
  RiListUnordered,
  RiPriceTag3Line,
  RiRulerLine,
  RiText,
  RiTimerLine,
  RiTranslate2,
  RiLineChartLine,
} from "@remixicon/react";
import { computeTextStats, statsSummary } from "../logic/textStats";
import { useToolState } from "../history";
import { useRestore, type ToolViewProps } from "../types";
import type { ToolIcon } from "../registry";
import { MONO, useToolStyles } from "../kit";
import { ClearButton, CopyButton, EmptyBlock, Section, TextArea, ToolPage } from "../ui";
import { cardShadow, type Accent, type Theme } from "../../theme";
import type { StatsRecord } from "../specs";

const AUTOSAVE_MS = 10_000;

function makeStatsStyles(theme: Theme, accent: Accent) {
  const { t } = theme;
  return StyleSheet.create({
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    tile: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      flexBasis: 170,
      flexGrow: 1,
      gap: 6,
      padding: 14,
    },
    tileValue: {
      color: t.textPrimary,
      fontSize: 22,
      fontVariant: ["tabular-nums"],
      fontWeight: "700",
      letterSpacing: -0.3,
    },
    tileLabelRow: { alignItems: "center", flexDirection: "row", gap: 5 },
    tileLabel: { color: t.textTertiary, fontSize: 11.5 },
    infoRow: {
      alignItems: "center",
      backgroundColor: t.cardSurfaceAlt,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      flexDirection: "row",
      gap: 12,
      justifyContent: "space-between",
      paddingHorizontal: 14,
      paddingVertical: 11,
    },
    infoLabel: { color: t.textSecondary, fontSize: 12 },
    infoValue: { color: t.textPrimary, fontFamily: MONO, fontSize: 12.5, fontWeight: "600" },
    infoMeta: { color: t.textTertiary, fontSize: 11 },
    barTrack: {
      backgroundColor: t.progressTrack,
      borderRadius: 999,
      flex: 1,
      height: 8,
      overflow: "hidden",
    },
    barFill: { backgroundColor: accent.accent, borderRadius: 999, height: "100%" },
    densityTrack: { width: 140, flex: 0 },
    wordsCard: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      gap: 9,
      padding: 14,
    },
    wordRow: { alignItems: "center", flexDirection: "row", gap: 10 },
    wordRank: {
      color: t.textTertiary,
      fontFamily: MONO,
      fontSize: 11,
      textAlign: "right",
      width: 18,
    },
    wordText: { color: t.textPrimary, fontSize: 12.5, fontWeight: "600", width: 130 },
    wordCount: {
      color: t.textSecondary,
      fontSize: 11.5,
      fontVariant: ["tabular-nums"],
      textAlign: "right",
      width: 34,
    },
    emptyCard: {
      backgroundColor: t.cardSurfaceAlt,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
    },
  });
}

function Tile({
  icon: Icon,
  label,
  value,
  s,
}: {
  icon: ToolIcon;
  label: string;
  value: string | number;
  s: ReturnType<typeof makeStatsStyles>;
}) {
  const { theme, accent } = useToolStyles();
  return (
    <View style={s.tile}>
      <Text style={s.tileValue}>{typeof value === "number" ? value.toLocaleString() : value}</Text>
      <View style={s.tileLabelRow}>
        <Icon color={accent.accentText} size={13} />
        <Text style={[s.tileLabel, { color: theme.t.textTertiary }]}>{label}</Text>
      </View>
    </View>
  );
}

export default function TextStatsView({ history, restore }: ToolViewProps<StatsRecord>) {
  const { theme, accent } = useToolStyles();
  const s = useMemo(() => makeStatsStyles(theme, accent), [theme, accent]);
  const [text, setText] = useToolState("stats.text", "");
  const stats = useMemo(() => computeTextStats(text), [text]);

  useRestore(restore, (record) => setText(record.inputText));

  useEffect(() => {
    if (!history || !stats || !text.trim()) return;
    const timer = window.setTimeout(() => {
      void history.add({
        inputText: text,
        charCount: stats.charCount,
        wordCount: stats.wordCount,
        sentences: stats.sentences,
        paragraphs: stats.paragraphs,
        readingTimeStr: stats.readingTimeStr,
      });
    }, AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  return (
    <ToolPage>
      <Section
        actions={text ? <ClearButton onPress={() => setText("")} /> : null}
        hint={stats ? `${stats.charCount.toLocaleString()} 字符` : undefined}
        title="输入文本"
      >
        <TextArea
          minHeight={170}
          onChangeText={setText}
          placeholder="在此粘贴或输入文本…"
          value={text}
        />
      </Section>

      {!stats ? (
        <View style={s.emptyCard}>
          <EmptyBlock
            icon={RiBarChart2Line}
            text="字数、句段、阅读时间与高频词会实时显示在这里。"
            title="输入文本后查看统计"
          />
        </View>
      ) : (
        <>
          <Section title="概览">
            <View style={s.grid}>
              <Tile icon={RiHashtag} label="字符数" s={s} value={stats.charCount} />
              <Tile icon={RiAlignLeft} label="去除空格" s={s} value={stats.charNoSpaces} />
              <Tile icon={RiText} label="词数" s={s} value={stats.wordCount} />
              <Tile icon={RiTimerLine} label="阅读时间" s={s} value={stats.readingTimeStr} />
              <Tile icon={RiChat3Line} label="句子数" s={s} value={stats.sentences} />
              <Tile icon={RiAlignJustify} label="段落数" s={s} value={stats.paragraphs} />
              <Tile icon={RiListUnordered} label="行数" s={s} value={stats.lines} />
              {stats.chineseChars > 0 ? (
                <Tile icon={RiTranslate2} label="汉字数" s={s} value={stats.chineseChars} />
              ) : (
                <Tile icon={RiHashtag} label="标点符号" s={s} value={stats.punctuation} />
              )}
            </View>
          </Section>

          <Section title="文本分析">
            <View style={s.grid}>
              <Tile icon={RiPriceTag3Line} label="独特词汇" s={s} value={stats.uniqueWords} />
              <Tile icon={RiRulerLine} label="平均词长" s={s} value={stats.avgWordLen} />
              <Tile icon={RiLineChartLine} label="句均词数" s={s} value={stats.avgSentLen} />
              <Tile icon={RiHashtag} label="数字" s={s} value={stats.digits} />
            </View>
            {stats.longestWord ? (
              <View style={s.infoRow}>
                <Text style={s.infoLabel}>最长单词</Text>
                <Text style={s.infoValue}>
                  {stats.longestWord}{" "}
                  <Text style={s.infoMeta}>（{stats.longestWord.length} 字符）</Text>
                </Text>
              </View>
            ) : null}
            <View style={s.infoRow}>
              <Text style={s.infoLabel}>词汇密度</Text>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                <View style={[s.barTrack, s.densityTrack]}>
                  <View style={[s.barFill, { width: `${Math.min(stats.lexicalDensity, 100)}%` }]} />
                </View>
                <Text style={s.infoValue}>{stats.lexicalDensity}%</Text>
              </View>
            </View>
          </Section>

          {stats.topWords.length > 0 ? (
            <Section
              actions={<CopyButton label="复制摘要" text={() => statsSummary(stats)} />}
              hint="已排除常见停用词"
              title="关键词频"
            >
              <View style={s.wordsCard}>
                {stats.topWords.map(([word, count], index) => (
                  <View key={word} style={s.wordRow}>
                    <Text style={s.wordRank}>{index + 1}</Text>
                    <Text numberOfLines={1} style={s.wordText}>
                      {word}
                    </Text>
                    <View style={s.barTrack}>
                      <View
                        style={[s.barFill, { width: `${(count / stats.topWords[0][1]) * 100}%` }]}
                      />
                    </View>
                    <Text style={s.wordCount}>{count}</Text>
                  </View>
                ))}
              </View>
            </Section>
          ) : (
            <Section
              actions={<CopyButton label="复制摘要" text={() => statsSummary(stats)} />}
              title="摘要"
            >
              <View />
            </Section>
          )}
        </>
      )}
    </ToolPage>
  );
}
