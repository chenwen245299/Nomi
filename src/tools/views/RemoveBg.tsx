import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  RiCheckLine,
  RiCloseCircleLine,
  RiCpuLine,
  RiDownload2Line,
  RiEraserLine,
  RiFolderOpenLine,
  RiImageAddLine,
  RiMagicLine,
  RiTimerLine,
} from "@remixicon/react";
import RemoveBgWorker from "../removeBg.worker?worker";
import {
  localModelBaseUrl,
  readToolBytes,
  removeBgModelsReady,
  revealToolDir,
  saveBlobAs,
  isTauri,
  mimeFromName,
} from "../api";
import { useToolState } from "../history";
import { useRestore, type ToolViewProps } from "../types";
import { CHECKERBOARD, PASTE_HINT, useFlash, useImageIntake, useToolStyles } from "../kit";
import {
  DropZone,
  EmptyBlock,
  ErrorNote,
  GhostButton,
  Pill,
  PrimaryButton,
  Section,
  Segmented,
  Slider,
  Spinner,
  Toggle,
  ToolPage,
} from "../ui";
import { cardShadow, type Theme } from "../../theme";
import {
  REMOVEBG_HISTORY_DIR as HISTORY_DIR,
  REMOVEBG_MODELS as MODELS,
  type RemoveBgModel as Model,
  type RemoveBgRecord,
} from "../specs";

const MODELS_DIR = "models/remove_bg";
// Must match the installed @imgly/background-removal version (package.json pins it).
const CDN_BASE = "https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/";

const modelLabel = (model: string) => MODELS.find((item) => item.value === model)?.label ?? model;

function makeRemoveBgStyles(theme: Theme) {
  const { t } = theme;
  return StyleSheet.create({
    toolbar: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
      justifyContent: "space-between",
    },
    panes: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
    pane: { flexBasis: 360, flexGrow: 1, minWidth: 0 },
    frame: {
      alignItems: "center",
      backgroundColor: t.cardSurface,
      borderColor: t.separator,
      borderRadius: 14,
      borderWidth: 1,
      boxShadow: cardShadow(t),
      height: 380,
      justifyContent: "center",
      overflow: "hidden",
    },
    overlay: {
      alignItems: "center",
      backgroundColor: "rgba(253,254,255,0.82)",
      bottom: 0,
      gap: 10,
      justifyContent: "center",
      left: 0,
      position: "absolute",
      right: 0,
      top: 0,
    },
    overlayText: { color: t.textSecondary, fontSize: 12.5, fontWeight: "600" },
    progressTrack: {
      backgroundColor: t.progressTrack,
      borderRadius: 999,
      height: 5,
      overflow: "hidden",
      width: 180,
    },
    actions: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 10 },
    meta: { color: t.textTertiary, fontSize: 11.5 },
    scaleValue: { color: t.textSecondary, fontSize: 12, fontWeight: "600", minWidth: 40 },
  });
}

/** Object URL for a blob that lives as long as the component shows it. */
function useObjectUrl(blob: Blob | null): string | null {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);
  return url;
}

export default function RemoveBgView({ history, restore }: ToolViewProps<RemoveBgRecord>) {
  const { styles, theme, accent } = useToolStyles();
  const s = useMemo(() => makeRemoveBgStyles(theme), [theme]);
  const [original, setOriginal] = useToolState<File | null>("removebg.original", null);
  const [processed, setProcessed] = useToolState<Blob | null>("removebg.processed", null);
  const [model, setModel] = useToolState<Model>("removebg.model", "medium");
  const [useGpu, setUseGpu] = useToolState("removebg.gpu", true);
  const [exportScale, setExportScale] = useToolState("removebg.scale", 100);
  const [elapsed, setElapsed] = useToolState<string | null>("removebg.elapsed", null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localModels, setLocalModels] = useState<boolean | null>(null);
  const [saved, flashSaved] = useFlash();
  const workerRef = useRef<Worker | null>(null);
  const originalUrl = useObjectUrl(original);
  const processedUrl = useObjectUrl(processed);

  useEffect(() => {
    void removeBgModelsReady().then(setLocalModels);
    return () => workerRef.current?.terminate();
  }, []);

  const takeFile = (file: File) => {
    if (processing) return;
    if (!file.type.startsWith("image/")) {
      setError("请上传图片文件");
      return;
    }
    setOriginal(file);
    setProcessed(null);
    setElapsed(null);
    setError(null);
  };
  const intake = useImageIntake(takeFile);

  useRestore(restore, (record) => {
    void (async () => {
      const [orig, cut] = await Promise.all([
        readToolBytes(`${HISTORY_DIR}/${record.originalPath}`, mimeFromName(record.originalPath)),
        readToolBytes(`${HISTORY_DIR}/${record.processedPath}`, "image/png"),
      ]);
      if (!orig || !cut) {
        setError("这条记录的图片文件已不存在。");
        return;
      }
      setOriginal(new File([orig], record.originalName, { type: orig.type }));
      setProcessed(cut);
      if (MODELS.some((item) => item.value === record.model)) setModel(record.model);
      setExportScale(record.exportScale || 100);
      setElapsed(record.processingTime);
      setError(null);
    })();
  });

  async function process() {
    if (!original || processing) return;
    setProcessing(true);
    setError(null);
    setProgress(null);
    setProcessed(null);
    const started = performance.now();
    const ticker = window.setInterval(
      () => setElapsed(`${((performance.now() - started) / 1000).toFixed(2)}s`),
      100,
    );

    const local = isTauri() && (await removeBgModelsReady());
    setLocalModels(local);
    const worker = new RemoveBgWorker();
    workerRef.current = worker;
    const source = original;
    const settings = { model, exportScale };

    const finish = () => {
      window.clearInterval(ticker);
      worker.terminate();
      if (workerRef.current === worker) workerRef.current = null;
      setProcessing(false);
      setProgress(null);
    };

    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as
        | { type: "progress"; current: number; total: number }
        | { type: "success"; blob: Blob }
        | { type: "error"; error: string };
      if (data.type === "progress") {
        setProgress(data.total > 0 ? data.current / data.total : null);
        return;
      }
      const time = `${((performance.now() - started) / 1000).toFixed(2)}s`;
      finish();
      if (data.type === "error") {
        setError(`处理失败：${data.error}`);
        return;
      }
      setProcessed(data.blob);
      setElapsed(time);
      const ext = (source.name.split(".").pop() ?? "png").toLowerCase();
      void history?.add(
        {
          originalName: source.name,
          originalPath: "",
          processedPath: "",
          model: settings.model,
          exportScale: settings.exportScale,
          processingTime: time,
        },
        (id) => [
          { path: `${HISTORY_DIR}/originals/${id}.${ext}`, data: source },
          { path: `${HISTORY_DIR}/processed/${id}.png`, data: data.blob },
        ],
        (id) => ({ originalPath: `originals/${id}.${ext}`, processedPath: `processed/${id}.png` }),
      );
    };
    worker.onerror = () => {
      finish();
      setError("处理进程发生严重错误。");
    };
    worker.postMessage({
      file: source,
      config: {
        publicPath: local ? localModelBaseUrl() : CDN_BASE,
        model,
        device: useGpu ? "gpu" : "cpu",
        output: { format: "image/png" },
      },
    });
  }

  async function download() {
    if (!processed || !processedUrl) return;
    try {
      const image = new Image();
      image.src = processedUrl;
      await image.decode();
      const scale = Math.max(0.1, Math.min(5, exportScale / 100));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("无法创建画布");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("无法编码 PNG");
      const base = (original?.name ?? "image").replace(/\.[^.]+$/, "");
      const ok = await saveBlobAs(blob, `${base}-nobg-${exportScale}%.png`, {
        name: "PNG",
        extensions: ["png"],
      });
      if (ok) flashSaved();
    } catch (saveError) {
      setError(`保存失败：${(saveError as Error).message ?? String(saveError)}`);
    }
  }

  const clear = () => {
    if (processing) return;
    setOriginal(null);
    setProcessed(null);
    setElapsed(null);
    setError(null);
  };

  return (
    <ToolPage maxWidth={1180}>
      {intake.picker}
      <View style={s.toolbar}>
        <View style={styles.wrapRow}>
          <Segmented disabled={processing} onChange={setModel} options={MODELS} value={model} />
          <Toggle
            disabled={processing}
            icon={RiCpuLine}
            label="GPU 加速"
            onChange={setUseGpu}
            value={useGpu}
          />
          <View style={[styles.toggle, { gap: 10 }]}>
            <Text style={styles.toggleText}>导出缩放</Text>
            <Slider
              label="导出缩放"
              max={500}
              min={10}
              onChange={setExportScale}
              step={10}
              value={exportScale}
              width={100}
            />
            <Text style={s.scaleValue}>{exportScale}%</Text>
          </View>
        </View>
        <View style={styles.wrapRow}>
          {localModels === null ? null : (
            <Pill neutral={!localModels}>{localModels ? "本地模型" : "在线模型（CDN）"}</Pill>
          )}
          {isTauri() ? (
            <GhostButton
              icon={RiFolderOpenLine}
              label="模型文件夹"
              onPress={() => void revealToolDir(MODELS_DIR)}
            />
          ) : null}
        </View>
      </View>

      {error ? <ErrorNote message={error} /> : null}

      <View style={s.panes}>
        <View style={s.pane}>
          <Section
            actions={
              original ? (
                <>
                  <GhostButton icon={RiImageAddLine} label="更换" onPress={intake.pick} />
                  <GhostButton icon={RiCloseCircleLine} label="清空" onPress={clear} />
                </>
              ) : null
            }
            title="原始图片"
          >
            {originalUrl ? (
              <View style={s.frame}>
                <img
                  alt="原始图片"
                  src={originalUrl}
                  style={{ height: "100%", objectFit: "contain", width: "100%" }}
                />
              </View>
            ) : (
              <DropZone
                dragging={intake.dragging}
                minHeight={380}
                onPress={intake.pick}
                text={`支持 ${PASTE_HINT} 粘贴、拖拽或点击上传图片`}
                title="点击或粘贴图片"
              />
            )}
          </Section>
        </View>

        <View style={s.pane}>
          <Section
            actions={
              elapsed ? (
                <View style={styles.row}>
                  <RiTimerLine color={theme.t.textTertiary} size={13} />
                  <Text style={s.meta}>{elapsed}</Text>
                  <Text style={s.meta}>
                    · {modelLabel(model)} · {useGpu ? "GPU" : "CPU"}
                  </Text>
                </View>
              ) : null
            }
            title="处理结果"
          >
            <View style={[s.frame, processedUrl ? (CHECKERBOARD as object) : null]}>
              {processedUrl ? (
                <img
                  alt="消除背景后的图片"
                  src={processedUrl}
                  style={{ height: "100%", objectFit: "contain", width: "100%" }}
                />
              ) : (
                <EmptyBlock
                  icon={RiEraserLine}
                  text={original ? "点击下方按钮开始处理。" : "先在左侧添加一张图片。"}
                  title="暂无结果"
                />
              )}
              {processing ? (
                <View style={s.overlay}>
                  <Spinner color={accent.accentText} size={22} />
                  <Text style={s.overlayText}>
                    {progress !== null && progress < 1 ? "正在下载模型…" : "正在消除背景…"}
                  </Text>
                  {progress !== null && progress < 1 ? (
                    <View style={s.progressTrack}>
                      <View
                        style={{
                          backgroundColor: accent.accent,
                          height: "100%",
                          width: `${Math.round(progress * 100)}%`,
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          </Section>
        </View>
      </View>

      <View style={s.actions}>
        <PrimaryButton
          busy={processing}
          disabled={!original}
          icon={RiMagicLine}
          label={processing ? "处理中…" : processed ? "重新消除背景" : "开始消除背景"}
          onPress={() => void process()}
        />
        <GhostButton
          disabled={!processed || processing}
          icon={saved ? RiCheckLine : RiDownload2Line}
          label={saved ? "已保存" : "下载 PNG"}
          onPress={() => void download()}
          tone={saved ? "success" : "default"}
        />
        {localModels === false ? (
          <Text style={s.meta}>
            首次使用会从 CDN 下载模型；把模型文件放进「模型文件夹」后即可离线使用。
          </Text>
        ) : null}
      </View>
    </ToolPage>
  );
}
