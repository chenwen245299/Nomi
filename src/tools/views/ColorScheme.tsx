import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { TextStyle } from "react-native";
import { RiErrorWarningLine } from "@remixicon/react";
import { copyText } from "../../clipboard";
import {
  generateScheme,
  isValidHex,
  normalizeHex,
  type ColorSwatch,
  type SchemeType,
} from "../logic/colorScheme";
import { culturalPalettes } from "../logic/culturalPalettes";
import { useToolState } from "../history";
import { MONO, useFlash, useToolStyles, type PressState } from "../kit";
import { CopyButton, Heading, Section, Segmented, ToolPage } from "../ui";
import { cardShadow, motion, type Theme } from "../../theme";

const SCHEMES: { value: SchemeType; label: string }[] = [
  { value: "monochromatic", label: "单色" },
  { value: "complementary", label: "互补" },
  { value: "analogous", label: "类比" },
  { value: "triadic", label: "三角" },
  { value: "tetradic", label: "四方" },
];

const SCHEME_DESCRIPTIONS: Record<SchemeType, string> = {
  monochromatic:
    "基于单一色相，通过改变明度和饱和度产生系列变体。风格统一、层次清晰，适合极简图表、数据表格或需要低调对比的背景配色。",
  complementary:
    "取色轮上相距 180° 的两种对立色相。对比强烈、视觉冲击力大，适合突出关键数据点、对比图、标注框，以及需要强调主次关系的信息图。",
  analogous:
    "从色轮上选取相邻的五个色相（±40°）。色彩过渡自然、视觉舒适，适合多系列折线图 / 柱状图、渐变插图，或需要统一冷暖色调的学术图表。",
  triadic:
    "在色轮上以 120° 等间距分布三个色相，每个色相再配一个浅色调。既有丰富变化，又保持整体和谐，适合三类别对比图、维恩图。",
  tetradic:
    "在色轮上以 90° 间距分布四个色相，构成矩形关系。色彩种类最丰富，适合四类别复杂图表或多面板布局，但需注意面积平衡。",
};

const PRESETS = [
  { hex: "#2E6DB4", label: "IEEE 蓝" },
  { hex: "#C0392B", label: "红" },
  { hex: "#27AE60", label: "绿" },
  { hex: "#8E44AD", label: "紫" },
  { hex: "#D35400", label: "橙" },
  { hex: "#16A085", label: "青" },
  { hex: "#2C3E50", label: "藏青" },
  { hex: "#7F8C8D", label: "灰" },
  { hex: "#B7950B", label: "金" },
  { hex: "#884EA0", label: "紫罗兰" },
];

const CULTURES: Record<string, string> = {
  huizhou: "徽州文化",
  forbidden_city: "故宫文化",
  dunhuang: "敦煌壁画",
  tibet: "西藏高原",
  mongolia: "蒙古草原",
  lingnan: "岭南文化",
};

const PALETTE_TEXT: Record<string, { name: string; desc: string }> = {
  huizhou_ink: {
    name: "山水墨韵",
    desc: "炭墨、山岚与宣纸——徽州水墨山水画的色彩精髓，凝结了皖南山地清冷湿润的笔墨意境。",
  },
  huizhou_village: {
    name: "白墙黛瓦",
    desc: "徽州民居的视觉标志：深灰石板屋顶与粉白院墙相映，辅以岁月熏染的木棕——建筑克制哲学凝练成调色盘。",
  },
  huizhou_xin_an: {
    name: "新安山色",
    desc: "新安江流域的深松绿、林间嫩绿、山岚青碧与河岸暖石，构成一组宁静致远的山水配色。",
  },
  fc_vermilion: {
    name: "朱红华彩",
    desc: "深朱砂红宫墙、赤褐漆器、琥珀铜饰与淡金彩绘——故宫温暖礼仪色系，降低饱和度后适合学术使用。",
  },
  fc_imperial: {
    name: "帝青金阙",
    desc: "藏蓝朝服搭配蓝绿釉顶与磨砂金色御器，构成一组度量有据、秩序天然的宫廷配色。",
  },
  fc_jade: {
    name: "宫廷墨绿",
    desc: "文人赏石的静默翠色、青铜礼器的古朴厚重与御苑苔痕——一组低调精致、适合多系列图表的宫廷配色。",
  },
  dh_apsaras: {
    name: "飞天彩绘",
    desc: "暖赭红、陶红、矿物琥珀与石青蓝——敦煌洞窟壁画中天然矿物颜料的精髓，历经十五个世纪沉淀而成。",
  },
  dh_grotto: {
    name: "石窟千年",
    desc: "深棕、暖褐、砖黄与风化灰绿——莫高窟壁面上经年累月的颜料与岩石，被岁月研磨成考古质感的色调。",
  },
  dh_oasis: {
    name: "月牙春晓",
    desc: "深水蓝、绿洲碧、浅青与沙金——月牙泉碧水与戈壁沙丘之间的绝境对照，苍凉而生机并存。",
  },
  tb_potala: {
    name: "布达拉宫",
    desc: "白色基座之上的寺庙深红宫墙、藏红花色袍服与贴金屋顶，映衬着拉萨高原澄净的钴蓝天空。",
  },
  tb_sky: {
    name: "雪域天空",
    desc: "从深夜钴蓝到正午湛蓝，叠加冰川灰银与亘古积雪的苍白——高原纯净大气独有的蓝色层次。",
  },
  tb_thangka: {
    name: "唐卡石青",
    desc: "藏传佛教唐卡绘画中的青金石色——从午夜深蓝递进至天空湛青，以磨砂金箔与斑驳祭礼织物为底色收尾。",
  },
  mg_sky: {
    name: "天穹草原",
    desc: "蒙古草原最具标志性的视觉对比：深夜钴蓝到正午苍蓝的辽阔天穹，与黄土地平线和苍茫远天相接。",
  },
  mg_grassland: {
    name: "苍茫草地",
    desc: "从草甸深阴下的浓绿到阳光中的嫩草与枯黄——夏日牧场延伸至天际的绿色层次，沉静而广阔。",
  },
  mg_campfire: {
    name: "毡帐篝火",
    desc: "深炭土、黄泥、骆驼棕、奶茶色与毡房白——蒙古包营地黄昏时分亲密温暖的内敛色调。",
  },
  ln_architecture: {
    name: "青砖绿瓦",
    desc: "广府传统建筑的冷静层次：深灰青砖、风化石绿泥缝、釉绿瓦面与石灰粉白墙——克制而有质感。",
  },
  ln_kapok: {
    name: "木棉春晓",
    desc: "广州市花木棉盛放时节——深红棉红、砖红、琥珀棕、淡金与象牙，岭南春日热烈而温暖的色调。",
  },
  ln_pearl_river: {
    name: "珠江水色",
    desc: "珠三角潮汐水系的蓝色色谱——港湾深蓝、江水蓝、浅碧与苇荡绿灰，柔和南方光线下的水色印象。",
  },
};

function makeColorStyles(theme: Theme) {
  const { t } = theme;
  return StyleSheet.create({
    seedGrid: { flexDirection: "row", flexWrap: "wrap", gap: 28 },
    seedCol: { flexBasis: 320, flexGrow: 1, gap: 12 },
    pickerWrap: {
      borderColor: t.separatorStrong,
      borderRadius: 11,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      height: 40,
      overflow: "hidden",
      width: 40,
    },
    hexWrap: {
      alignItems: "center",
      backgroundColor: t.cardSurface,
      borderColor: t.controlBorder,
      borderRadius: 9,
      borderWidth: 1,
      flexDirection: "row",
      height: 40,
      paddingHorizontal: 10,
      width: 130,
    },
    hexWrapError: { backgroundColor: "rgba(178,77,77,0.06)", borderColor: "rgba(178,77,77,0.35)" },
    hexHash: { color: t.textTertiary, fontFamily: MONO, fontSize: 13 },
    hexInput: {
      color: t.textPrimary,
      flex: 1,
      fontFamily: MONO,
      fontSize: 13,
      marginLeft: 2,
      minWidth: 0,
      outlineStyle: "none",
      textTransform: "uppercase",
    } as unknown as TextStyle,
    presetRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    preset: { borderColor: "transparent", borderRadius: 9, borderWidth: 2, padding: 2 },
    presetActive: { borderColor: t.separatorStrong },
    presetDot: { borderRadius: 6, height: 22, width: 22 },
    description: {
      backgroundColor: t.cardSurfaceAlt,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      color: t.textSecondary,
      fontSize: 12.5,
      lineHeight: 20,
      paddingHorizontal: 14,
      paddingVertical: 11,
    },
    swatchGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    swatch: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 12,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      flexBasis: 130,
      flexGrow: 1,
      overflow: "hidden",
    },
    swatchColor: { alignItems: "flex-start", height: 96, justifyContent: "flex-end", padding: 8 },
    swatchBadge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
    swatchBadgeText: { fontSize: 10.5, fontWeight: "600" },
    swatchInfo: { gap: 2, paddingHorizontal: 12, paddingVertical: 9 },
    swatchHex: { color: t.textPrimary, fontFamily: MONO, fontSize: 12, fontWeight: "700" },
    swatchMeta: { color: t.textTertiary, fontFamily: MONO, fontSize: 10.5 },
    paletteGrid: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
    paletteCard: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 14,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      flexBasis: 280,
      flexGrow: 1,
      overflow: "hidden",
    },
    strip: { flexDirection: "row", height: 76 },
    paletteBody: { gap: 10, padding: 14 },
    paletteName: { color: t.textPrimary, fontSize: 13, fontWeight: "600" },
    paletteDesc: { color: t.textTertiary, fontSize: 11.5, lineHeight: 17 },
    chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    chip: {
      alignItems: "center",
      backgroundColor: t.cardSurfaceAlt,
      borderColor: t.separator,
      borderRadius: 7,
      borderWidth: 1,
      flexDirection: "row",
      gap: 5,
      paddingHorizontal: 7,
      paddingVertical: 4,
    },
    chipCopied: { backgroundColor: t.statusGreenFill, borderColor: t.statusGreenBorder },
    chipDot: { borderRadius: 999, height: 9, width: 9 },
    chipText: { color: t.textSecondary, fontFamily: MONO, fontSize: 10.5 },
    paletteActions: { alignItems: "flex-end" },
  });
}

function SwatchCard({ swatch, s }: { swatch: ColorSwatch; s: ReturnType<typeof makeColorStyles> }) {
  const [copied, flash] = useFlash(1600);
  const onWhite = swatch.textOnColor === "white";
  return (
    <Pressable
      accessibilityLabel={`复制 ${swatch.hex.toUpperCase()}`}
      accessibilityRole="button"
      onPress={() => void copyText(swatch.hex.toUpperCase()).then((ok) => ok && flash())}
      style={({ hovered }: PressState) => [
        s.swatch,
        motion,
        hovered && { transform: [{ translateY: -1 }] },
      ]}
    >
      {({ hovered }: PressState) => (
        <>
          <View style={[s.swatchColor, { backgroundColor: swatch.hex }]}>
            {copied || hovered ? (
              <View
                style={[
                  s.swatchBadge,
                  { backgroundColor: onWhite ? "rgba(255,255,255,0.24)" : "rgba(0,0,0,0.08)" },
                ]}
              >
                <Text style={[s.swatchBadgeText, { color: onWhite ? "#FFFFFF" : "#1B2430" }]}>
                  {copied ? "✓ 已复制" : "点击复制"}
                </Text>
              </View>
            ) : null}
          </View>
          <View style={s.swatchInfo}>
            <Text style={s.swatchHex}>{swatch.hex.toUpperCase()}</Text>
            <Text numberOfLines={1} style={s.swatchMeta}>
              {swatch.rgbStr}
            </Text>
            <Text numberOfLines={1} style={s.swatchMeta}>
              {swatch.hslStr}
            </Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

function HexChip({ color, s }: { color: string; s: ReturnType<typeof makeColorStyles> }) {
  const [copied, flash] = useFlash(1400);
  return (
    <Pressable
      accessibilityLabel={`复制 ${color}`}
      accessibilityRole="button"
      onPress={() => void copyText(color.toUpperCase()).then((ok) => ok && flash())}
      style={({ hovered }: PressState) => [
        s.chip,
        motion,
        hovered && !copied && { filter: "brightness(0.97)" },
        copied && s.chipCopied,
      ]}
    >
      <View style={[s.chipDot, { backgroundColor: color }]} />
      <Text style={s.chipText}>{color.toUpperCase()}</Text>
    </Pressable>
  );
}

export default function ColorSchemeView() {
  const { styles, theme } = useToolStyles();
  const s = useMemo(() => makeColorStyles(theme), [theme]);
  const [activeHex, setActiveHex] = useToolState("color.hex", "#2e6db4");
  const [hexInput, setHexInput] = useState(() => activeHex.slice(1).toUpperCase());
  const [hexError, setHexError] = useState(false);
  const [scheme, setScheme] = useToolState<SchemeType>("color.scheme", "monochromatic");
  const [culture, setCulture] = useToolState("color.culture", "huizhou");

  const swatches = useMemo(
    () => (hexError ? [] : generateScheme(activeHex, scheme)),
    [activeHex, scheme, hexError],
  );
  const palettes = culturalPalettes.find((group) => group.id === culture)?.palettes ?? [];

  const applyHex = (hex: string) => {
    const norm = normalizeHex(hex);
    setActiveHex(norm);
    setHexInput(norm.slice(1).toUpperCase());
    setHexError(false);
  };

  return (
    <ToolPage>
      <Heading text="输入种子颜色，基于色彩理论生成和谐配色方案。" title="自定义配色生成" />

      <View style={s.seedGrid}>
        <View style={s.seedCol}>
          <Section title="种子颜色">
            <View style={styles.wrapRow}>
              <View style={s.pickerWrap}>
                <input
                  aria-label="选择颜色"
                  onChange={(event) => applyHex(event.target.value)}
                  style={{
                    border: "none",
                    cursor: "pointer",
                    height: 56,
                    margin: -8,
                    padding: 0,
                    width: 56,
                  }}
                  type="color"
                  value={activeHex}
                />
              </View>
              <View style={[s.hexWrap, hexError && s.hexWrapError]}>
                <Text style={s.hexHash}>#</Text>
                <TextInput
                  accessibilityLabel="十六进制颜色"
                  autoCapitalize="characters"
                  maxLength={7}
                  onBlur={() => {
                    if (!isValidHex(hexInput)) {
                      setHexInput(activeHex.slice(1).toUpperCase());
                      setHexError(false);
                    }
                  }}
                  onChangeText={(value) => {
                    const raw = value.replace("#", "");
                    setHexInput(raw.toUpperCase());
                    if (isValidHex(raw)) {
                      setActiveHex(normalizeHex(raw));
                      setHexError(false);
                    } else {
                      setHexError(raw.length > 0);
                    }
                  }}
                  placeholder="4A90D9"
                  placeholderTextColor={theme.t.textTertiary}
                  style={s.hexInput}
                  value={hexInput}
                />
              </View>
            </View>
            {hexError ? (
              <View style={styles.row}>
                <RiErrorWarningLine color={theme.t.errorText} size={14} />
                <Text style={styles.errorText}>请输入有效的 6 位十六进制颜色</Text>
              </View>
            ) : null}
          </Section>
          <Section title="快速选色">
            <View style={s.presetRow}>
              {PRESETS.map((preset) => {
                const active = activeHex.toLowerCase() === preset.hex.toLowerCase();
                return (
                  <Pressable
                    accessibilityLabel={preset.label}
                    accessibilityRole="button"
                    key={preset.hex}
                    onPress={() => applyHex(preset.hex)}
                    style={({ hovered }: PressState) => [
                      s.preset,
                      motion,
                      (active || hovered) && s.presetActive,
                    ]}
                  >
                    <View style={[s.presetDot, { backgroundColor: preset.hex }]} />
                  </Pressable>
                );
              })}
            </View>
          </Section>
        </View>

        <View style={s.seedCol}>
          <Section title="和谐类型">
            <Segmented onChange={setScheme} options={SCHEMES} value={scheme} />
            <Text style={s.description}>{SCHEME_DESCRIPTIONS[scheme]}</Text>
          </Section>
        </View>
      </View>

      <Section
        actions={
          swatches.length ? (
            <CopyButton
              label="复制全部 Hex"
              text={() => swatches.map((sw) => sw.hex.toUpperCase()).join("\n")}
            />
          ) : null
        }
        title="生成的配色方案"
      >
        {swatches.length ? (
          <View style={s.swatchGrid}>
            {swatches.map((swatch, index) => (
              <SwatchCard key={`${swatch.hex}-${index}`} s={s} swatch={swatch} />
            ))}
          </View>
        ) : (
          <Text style={styles.placeholder}>在上方选择颜色以生成配色方案</Text>
        )}
      </Section>

      <View style={styles.divider} />

      <Heading
        text="取材于中华文化遗产的精选配色组合，兼顾美学协调性与学术论文的印刷可读性。"
        title="文化风格配色"
      />
      <Segmented
        onChange={setCulture}
        options={culturalPalettes.map((group) => ({
          value: group.id,
          label: CULTURES[group.id] ?? group.id,
        }))}
        value={culture}
      />
      <View style={s.paletteGrid}>
        {palettes.map((palette) => {
          const text = PALETTE_TEXT[palette.id];
          return (
            <View key={palette.id} style={s.paletteCard}>
              <View style={s.strip}>
                {palette.colors.map((color) => (
                  <View key={color} style={{ backgroundColor: color, flex: 1 }} />
                ))}
              </View>
              <View style={s.paletteBody}>
                <View style={{ gap: 4 }}>
                  <Text style={s.paletteName}>{text?.name ?? palette.id}</Text>
                  {text ? <Text style={s.paletteDesc}>{text.desc}</Text> : null}
                </View>
                <View style={s.chipRow}>
                  {palette.colors.map((color) => (
                    <HexChip color={color} key={color} s={s} />
                  ))}
                </View>
                <View style={s.paletteActions}>
                  <CopyButton
                    label="复制全部"
                    text={() => palette.colors.map((color) => color.toUpperCase()).join("\n")}
                  />
                </View>
              </View>
            </View>
          );
        })}
      </View>
    </ToolPage>
  );
}
