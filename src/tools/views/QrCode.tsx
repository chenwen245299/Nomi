import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import QRCodeStyling from "qr-code-styling";
import type { CornerSquareType, DotType, Options, TypeNumber } from "qr-code-styling";
import jsQR from "jsqr";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  RiCheckLine,
  RiCloseCircleLine,
  RiDownload2Line,
  RiExternalLinkLine,
  RiImageAddLine,
  RiQrCodeLine,
  RiQrScan2Line,
  RiScan2Line,
} from "@remixicon/react";
import { isTauri, readToolBytes, saveBlobAs } from "../api";
import { useToolState } from "../history";
import { useRestore, type ToolViewProps } from "../types";
import { CHECKERBOARD, MONO, PASTE_HINT, useFlash, useImageIntake, useToolStyles } from "../kit";
import {
  CopyButton,
  DropZone,
  EmptyBlock,
  ErrorNote,
  FieldRow,
  GhostButton,
  Pill,
  PrimaryButton,
  Section,
  Segmented,
  Select,
  Slider,
  Spinner,
  TextArea,
  ToolPage,
} from "../ui";
import { cardShadow, type Theme } from "../../theme";
import { QR_HISTORY_DIR as HISTORY_DIR, type QrMode as Mode, type QrRecord } from "../specs";

type EcLevel = "L" | "M" | "Q" | "H";

interface QrStyle {
  content: string;
  ec: EcLevel;
  version: number; // 0 = auto
  dot: DotType;
  corner: CornerSquareType;
  fg: string;
  bg: string;
  logoSize: number;
  logoMargin: number;
}

const PREVIEW_SIZE = 240;
const EXPORT_BASE = 300;

const DEFAULT_STYLE: QrStyle = {
  content: "https://",
  ec: "M",
  version: 0,
  dot: "rounded",
  corner: "extra-rounded",
  fg: "#000000",
  bg: "#ffffff",
  logoSize: 30,
  logoMargin: 5,
};

const EC_LEVELS: { value: EcLevel; label: string }[] = [
  { value: "L", label: "低 (7%) · 文件小，不建议加 Logo" },
  { value: "M", label: "中 (15%) · 推荐" },
  { value: "Q", label: "较高 (25%) · 适合加 Logo" },
  { value: "H", label: "高 (30%) · 最适合加 Logo" },
];

const VERSIONS = [
  { value: 0, label: "自动" },
  ...Array.from({ length: 10 }, (_, index) => ({ value: index + 1, label: `V${index + 1}` })),
];

const DOT_STYLES: { value: DotType; label: string }[] = [
  { value: "square", label: "方块" },
  { value: "dots", label: "圆点" },
  { value: "rounded", label: "圆角" },
  { value: "classy", label: "经典" },
  { value: "classy-rounded", label: "圆角经典" },
  { value: "extra-rounded", label: "超圆角" },
];

const CORNER_STYLES: { value: CornerSquareType; label: string }[] = [
  { value: "square", label: "方块" },
  { value: "extra-rounded", label: "圆形" },
  { value: "dot", label: "圆点" },
];

const PRESETS: { value: string; label: string; apply: Partial<QrStyle> }[] = [
  { value: "classic", label: "经典", apply: { dot: "square", corner: "square", ec: "M" } },
  { value: "soft", label: "圆润", apply: { dot: "rounded", corner: "extra-rounded", ec: "M" } },
  { value: "artistic", label: "圆点", apply: { dot: "dots", corner: "dot", ec: "H" } },
];

const isUrl = (text: string) => {
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

function qrOptions(style: QrStyle, logo: string | null, size: number): Options {
  return {
    width: size,
    height: size,
    type: "canvas",
    data: style.content.trim() || " ",
    margin: Math.round(size * 0.04),
    qrOptions: {
      typeNumber: style.version as TypeNumber,
      mode: "Byte",
      errorCorrectionLevel: style.ec,
    },
    imageOptions: {
      hideBackgroundDots: true,
      imageSize: style.logoSize / 100,
      margin: style.logoMargin,
      crossOrigin: "anonymous",
    },
    dotsOptions: { color: style.fg, type: style.dot },
    backgroundOptions: { color: style.bg },
    cornersSquareOptions: { color: style.fg, type: style.corner },
    cornersDotOptions: { color: style.fg, type: "dot" },
    image: logo ?? undefined,
  };
}

async function renderPng(style: QrStyle, logo: string | null, size: number): Promise<Blob> {
  const data = await new QRCodeStyling(qrOptions(style, logo, size)).getRawData("png");
  if (!(data instanceof Blob)) throw new Error("没有生成图片");
  return data;
}

async function decodeImage(file: Blob): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("无法创建画布");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  return (
    jsQR(pixels.data, canvas.width, canvas.height, { inversionAttempts: "attemptBoth" })?.data ??
    null
  );
}

function makeQrStyles(theme: Theme) {
  const { t } = theme;
  return StyleSheet.create({
    columns: { alignItems: "flex-start", flexDirection: "row", flexWrap: "wrap", gap: 20 },
    // Preview first in the DOM, laid out right-to-left: beside the settings when
    // there is room, above them (still in view) when the history panel squeezes it.
    generateColumns: {
      alignItems: "flex-start",
      flexDirection: "row-reverse",
      flexWrap: "wrap",
      gap: 20,
    },
    settingsCol: { flexBasis: 420, flexGrow: 1.4, gap: 18, minWidth: 0 },
    previewCol: { flexBasis: 300, flexGrow: 1, gap: 12, minWidth: 0 },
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
    previewCard: {
      alignItems: "center",
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 14,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      gap: 14,
      padding: 20,
    },
    qrFrame: {
      alignItems: "center",
      borderRadius: 10,
      height: PREVIEW_SIZE,
      justifyContent: "center",
      overflow: "hidden",
      width: PREVIEW_SIZE,
    },
    colorWell: {
      borderColor: t.separatorStrong,
      borderRadius: 8,
      borderWidth: 1,
      height: 28,
      overflow: "hidden",
      width: 28,
    },
    colorHex: { color: t.textSecondary, fontFamily: MONO, fontSize: 11.5, minWidth: 64 },
    logoThumb: {
      borderColor: t.separator,
      borderRadius: 8,
      borderWidth: 1,
      height: 34,
      overflow: "hidden",
      width: 34,
    },
    sliderValue: { color: t.textSecondary, fontSize: 11.5, minWidth: 34, textAlign: "right" },
    imageFrame: {
      alignItems: "center",
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 14,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      height: 320,
      justifyContent: "center",
      overflow: "hidden",
    },
    resultCard: {
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 14,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      gap: 12,
      minHeight: 160,
      padding: 16,
    },
    resultText: {
      color: t.textPrimary,
      fontFamily: MONO,
      fontSize: 12.5,
      lineHeight: 20,
      userSelect: "text",
      whiteSpace: "pre-wrap",
      wordBreak: "break-all",
    } as never,
  });
}

function ColorField({
  value,
  onChange,
  label,
  s,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  s: ReturnType<typeof makeQrStyles>;
}) {
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
      <View style={s.colorWell}>
        <input
          aria-label={label}
          onChange={(event) => onChange(event.target.value)}
          style={{
            border: "none",
            cursor: "pointer",
            height: 40,
            margin: -6,
            padding: 0,
            width: 40,
          }}
          type="color"
          value={value}
        />
      </View>
      <Text style={s.colorHex}>{value.toUpperCase()}</Text>
    </View>
  );
}

export default function QrCodeView({ history, restore }: ToolViewProps<QrRecord>) {
  const { styles, theme, accent } = useToolStyles();
  const s = useMemo(() => makeQrStyles(theme), [theme]);
  const [mode, setMode] = useToolState<Mode>("qr.mode", "generate");
  const [style, setStyle] = useToolState<QrStyle>("qr.style", DEFAULT_STYLE);
  const [logo, setLogo] = useToolState<string | null>("qr.logo", null);
  const [preset, setPreset] = useToolState<string | null>("qr.preset", null);
  const [scale, setScale] = useToolState("qr.scale", 1);
  const [exportBusy, setExportBusy] = useState(false);
  const [saved, flashSaved] = useFlash();
  const [generateError, setGenerateError] = useState<string | null>(null);

  const [decodeSource, setDecodeSource] = useToolState<Blob | null>("qr.decodeSource", null);
  const [decoded, setDecoded] = useToolState<string | null>("qr.decoded", null);
  const [decodeMiss, setDecodeMiss] = useToolState("qr.decodeMiss", false);
  const [decoding, setDecoding] = useState(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);

  const qrHost = useRef<HTMLDivElement | null>(null);
  const logoInput = useRef<HTMLInputElement | null>(null);
  const hasContent = style.content.trim() !== "";

  const patch = (next: Partial<QrStyle>, keepPreset = true) => {
    setStyle((current) => ({ ...current, ...next }));
    if (!keepPreset) setPreset(null);
  };

  // Redraw the preview (debounced while typing / dragging sliders).
  useEffect(() => {
    if (mode !== "generate") return;
    const host = qrHost.current;
    if (!host) return;
    if (!hasContent) {
      host.innerHTML = "";
      return;
    }
    const timer = window.setTimeout(() => {
      host.innerHTML = "";
      new QRCodeStyling(qrOptions(style, logo, PREVIEW_SIZE)).append(host);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [mode, style, logo, hasContent]);

  async function download() {
    if (!hasContent || exportBusy) return;
    setExportBusy(true);
    setGenerateError(null);
    try {
      const blob = await renderPng(style, logo, EXPORT_BASE * scale);
      const ok = await saveBlobAs(blob, `qrcode-${Date.now()}.png`, {
        name: "PNG",
        extensions: ["png"],
      });
      if (!ok) return;
      flashSaved();
      const thumb = scale === 1 ? blob : await renderPng(style, logo, EXPORT_BASE);
      void history?.add(
        {
          type: "generate",
          imagePath: "",
          content: style.content.trim(),
          dotStyle: style.dot,
          cornerSquareStyle: style.corner,
          fgColor: style.fg,
          bgColor: style.bg,
          hasLogo: Boolean(logo),
        },
        (id) => [{ path: `${HISTORY_DIR}/images/${id}.png`, data: thumb }],
        (id) => ({ imagePath: `images/${id}.png` }),
      );
    } catch (error) {
      setGenerateError(`导出失败：${(error as Error).message ?? String(error)}`);
    } finally {
      setExportBusy(false);
    }
  }

  async function runDecode(file: Blob, name: string, record: boolean) {
    setDecodeSource(file);
    setDecoded(null);
    setDecodeMiss(false);
    setDecodeError(null);
    setDecoding(true);
    try {
      const text = await decodeImage(file);
      setDecoded(text);
      setDecodeMiss(text === null);
      if (text !== null && record) {
        void history?.add(
          { type: "decode", imagePath: "", decodedText: text, originalName: name },
          (id) => [{ path: `${HISTORY_DIR}/images/${id}.png`, data: file }],
          (id) => ({ imagePath: `images/${id}.png` }),
        );
      }
    } catch (error) {
      setDecodeError(`识别失败：${(error as Error).message ?? String(error)}`);
    } finally {
      setDecoding(false);
    }
  }

  const intake = useImageIntake((file) => {
    if (!file.type.startsWith("image/")) {
      setDecodeError("请上传图片文件");
      return;
    }
    setMode("decode");
    void runDecode(file, file.name, true);
  }, mode === "decode");

  const decodeUrl = useMemo(
    () => (decodeSource ? URL.createObjectURL(decodeSource) : null),
    [decodeSource],
  );
  useEffect(() => () => (decodeUrl ? URL.revokeObjectURL(decodeUrl) : undefined), [decodeUrl]);

  useRestore(restore, (record) => {
    if (record.type === "generate") {
      setMode("generate");
      setPreset(null);
      setStyle((current) => ({
        ...current,
        content: record.content ?? current.content,
        dot: (DOT_STYLES.some((item) => item.value === record.dotStyle)
          ? record.dotStyle
          : current.dot) as DotType,
        corner: (CORNER_STYLES.some((item) => item.value === record.cornerSquareStyle)
          ? record.cornerSquareStyle
          : current.corner) as CornerSquareType,
        fg: record.fgColor ?? current.fg,
        bg: record.bgColor ?? current.bg,
      }));
      return;
    }
    setMode("decode");
    void readToolBytes(`${HISTORY_DIR}/${record.imagePath}`, "image/png").then((blob) => {
      if (blob) {
        void runDecode(blob, record.originalName ?? "image.png", false);
      } else {
        setDecodeSource(null);
        setDecoded(record.decodedText ?? null);
        setDecodeMiss(false);
        setDecodeError("这条记录的图片文件已不存在。");
      }
    });
  });

  const openLink = (url: string) => {
    if (isTauri()) void openUrl(url);
    else window.open(url, "_blank", "noopener");
  };

  const clearDecode = () => {
    setDecodeSource(null);
    setDecoded(null);
    setDecodeMiss(false);
    setDecodeError(null);
  };

  return (
    <ToolPage maxWidth={1120}>
      <Segmented
        onChange={setMode}
        options={[
          { value: "generate", label: "生成", icon: RiQrCodeLine },
          { value: "decode", label: "识别", icon: RiScan2Line },
        ]}
        value={mode}
      />

      {mode === "generate" ? (
        <View style={s.generateColumns}>
          <View style={s.previewCol}>
            <Section title="预览">
              <View style={s.previewCard}>
                <View style={s.qrFrame}>
                  {hasContent ? (
                    <div ref={qrHost} style={{ height: PREVIEW_SIZE, width: PREVIEW_SIZE }} />
                  ) : (
                    <EmptyBlock
                      icon={RiQrCodeLine}
                      text="在左侧输入内容后预览二维码。"
                      title="暂无内容"
                    />
                  )}
                </View>
                <View style={{ alignItems: "center", gap: 8 }}>
                  <Text style={styles.sectionHint}>导出尺寸</Text>
                  <Segmented
                    onChange={setScale}
                    options={[1, 2, 3, 4].map((value) => ({
                      value,
                      label: `${value}× · ${EXPORT_BASE * value}px`,
                    }))}
                    value={scale}
                  />
                </View>
                <PrimaryButton
                  busy={exportBusy}
                  disabled={!hasContent}
                  icon={saved ? RiCheckLine : RiDownload2Line}
                  label={saved ? "已保存" : "下载 PNG"}
                  onPress={() => void download()}
                />
              </View>
            </Section>
            {generateError ? <ErrorNote message={generateError} /> : null}
          </View>

          <View style={s.settingsCol}>
            <Section title="内容">
              <TextArea
                minHeight={96}
                onChangeText={(content) => patch({ content })}
                placeholder="输入要编码的文本或链接…"
                value={style.content}
              />
            </Section>

            <Section title="快速样式">
              <Segmented
                onChange={(value) => {
                  const found = PRESETS.find((item) => item.value === value);
                  if (!found) return;
                  patch(found.apply);
                  setPreset(value);
                }}
                options={PRESETS.map(({ value, label }) => ({ value, label }))}
                value={preset ?? ""}
              />
            </Section>

            <Section title="编码">
              <View style={s.group}>
                <FieldRow label="容错级别">
                  <Select
                    label="容错级别"
                    onChange={(ec) => patch({ ec }, false)}
                    options={EC_LEVELS}
                    value={style.ec}
                    width={230}
                  />
                </FieldRow>
                <View style={s.groupDivider} />
                <FieldRow label="QR 版本">
                  <Select
                    label="QR 版本"
                    onChange={(version) => patch({ version })}
                    options={VERSIONS}
                    value={style.version}
                    width={100}
                  />
                </FieldRow>
              </View>
              <Text style={styles.sectionHint}>
                自动会选择能容纳内容的最小版本；手动选更高版本可增大矩阵密度。
              </Text>
            </Section>

            <Section title="点阵样式">
              <Segmented
                onChange={(dot) => patch({ dot }, false)}
                options={DOT_STYLES}
                value={style.dot}
              />
            </Section>
            <Section title="定位角样式">
              <Segmented
                onChange={(corner) => patch({ corner }, false)}
                options={CORNER_STYLES}
                value={style.corner}
              />
            </Section>

            <Section title="颜色与 Logo">
              <View style={s.group}>
                <FieldRow label="前景色">
                  <ColorField
                    label="前景色"
                    onChange={(fg) => patch({ fg })}
                    s={s}
                    value={style.fg}
                  />
                </FieldRow>
                <View style={s.groupDivider} />
                <FieldRow label="背景色">
                  <ColorField
                    label="背景色"
                    onChange={(bg) => patch({ bg })}
                    s={s}
                    value={style.bg}
                  />
                </FieldRow>
                <View style={s.groupDivider} />
                <FieldRow label="Logo">
                  <View style={styles.row}>
                    {logo ? (
                      <View style={s.logoThumb}>
                        <img
                          alt="Logo"
                          src={logo}
                          style={{ height: "100%", objectFit: "contain", width: "100%" }}
                        />
                      </View>
                    ) : null}
                    <GhostButton
                      icon={RiImageAddLine}
                      label={logo ? "更换" : "上传 Logo"}
                      onPress={() => logoInput.current?.click()}
                    />
                    {logo ? (
                      <GhostButton
                        icon={RiCloseCircleLine}
                        label="移除"
                        onPress={() => setLogo(null)}
                      />
                    ) : null}
                  </View>
                </FieldRow>
                {logo ? (
                  <>
                    <View style={s.groupDivider} />
                    <FieldRow label="Logo 大小">
                      <View style={styles.row}>
                        <Slider
                          label="Logo 大小"
                          max={40}
                          min={10}
                          onChange={(logoSize) => patch({ logoSize })}
                          value={style.logoSize}
                        />
                        <Text style={s.sliderValue}>{style.logoSize}%</Text>
                      </View>
                    </FieldRow>
                    <View style={s.groupDivider} />
                    <FieldRow label="Logo 留白">
                      <View style={styles.row}>
                        <Slider
                          label="Logo 留白"
                          max={20}
                          min={0}
                          onChange={(logoMargin) => patch({ logoMargin })}
                          value={style.logoMargin}
                        />
                        <Text style={s.sliderValue}>{style.logoMargin}px</Text>
                      </View>
                    </FieldRow>
                  </>
                ) : null}
              </View>
              {logo && (style.ec === "L" || style.ec === "M") ? (
                <Text style={styles.sectionHint}>
                  加了 Logo 时建议把容错级别调到「较高」或「高」。
                </Text>
              ) : null}
              <input
                accept="image/*"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () =>
                    setLogo(typeof reader.result === "string" ? reader.result : null);
                  reader.readAsDataURL(file);
                }}
                ref={logoInput}
                style={{ display: "none" }}
                type="file"
              />
            </Section>
          </View>
        </View>
      ) : (
        <View style={s.columns}>
          {intake.picker}
          <View style={s.previewCol}>
            <Section
              actions={
                decodeSource ? (
                  <>
                    <GhostButton icon={RiImageAddLine} label="更换" onPress={intake.pick} />
                    <GhostButton icon={RiCloseCircleLine} label="清空" onPress={clearDecode} />
                  </>
                ) : null
              }
              title="待识别图片"
            >
              {decodeUrl ? (
                <View style={[s.imageFrame, CHECKERBOARD as object]}>
                  <img
                    alt="待识别图片"
                    src={decodeUrl}
                    style={{ height: "100%", objectFit: "contain", width: "100%" }}
                  />
                </View>
              ) : (
                <DropZone
                  dragging={intake.dragging}
                  minHeight={320}
                  onPress={intake.pick}
                  text={`支持 ${PASTE_HINT} 粘贴、拖拽或点击上传图片`}
                  title="点击、粘贴或拖入包含二维码的图片"
                />
              )}
            </Section>
          </View>
          <View style={s.previewCol}>
            <Section title="识别结果">
              <View style={s.resultCard}>
                {decoding ? (
                  <View style={[styles.row, { justifyContent: "center", paddingVertical: 40 }]}>
                    <Spinner color={accent.accentText} />
                    <Text style={styles.sectionHint}>正在识别…</Text>
                  </View>
                ) : decoded !== null ? (
                  <>
                    {isUrl(decoded) ? <Pill>检测到链接</Pill> : null}
                    <Text selectable style={s.resultText}>
                      {decoded}
                    </Text>
                    <View style={styles.wrapRow}>
                      <CopyButton label="复制内容" text={decoded} />
                      {isUrl(decoded) ? (
                        <GhostButton
                          icon={RiExternalLinkLine}
                          label="打开链接"
                          onPress={() => openLink(decoded)}
                        />
                      ) : null}
                    </View>
                  </>
                ) : decodeMiss ? (
                  <EmptyBlock
                    icon={RiQrScan2Line}
                    text="换一张更清晰、二维码更完整的图片试试。"
                    title="未在图片中检测到二维码"
                  />
                ) : (
                  <EmptyBlock
                    icon={RiScan2Line}
                    text="添加图片后会自动识别其中的二维码。"
                    title="等待图片"
                  />
                )}
              </View>
            </Section>
            {decodeError ? <ErrorNote message={decodeError} /> : null}
          </View>
        </View>
      )}
    </ToolPage>
  );
}
