import { useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import katex from "katex";
import "katex/dist/katex.min.css";
import { toBlob } from "html-to-image";
import { RiCheckLine, RiDownload2Line, RiFunctions } from "@remixicon/react";
import { saveBlobAs } from "../api";
import { useToolState } from "../history";
import { useRestore, type ToolViewProps } from "../types";
import { useFlash, useToolStyles } from "../kit";
import {
  ClearButton,
  CopyButton,
  EmptyBlock,
  ErrorNote,
  GhostButton,
  Section,
  Slider,
  TextArea,
  ToolPage,
} from "../ui";
import type { LatexRecord } from "../specs";

function renderLatex(source: string): { html: string; error: string | null } {
  try {
    return {
      html: katex.renderToString(source, { throwOnError: true, displayMode: true, output: "html" }),
      error: null,
    };
  } catch (error) {
    // Fall back to KaTeX's own inline error rendering so the preview still shows
    // what parsed, and surface the message underneath.
    return {
      html: katex.renderToString(source, {
        throwOnError: false,
        displayMode: true,
        output: "html",
      }),
      error: (error as Error).message,
    };
  }
}

export default function LatexToPngView({ history, restore }: ToolViewProps<LatexRecord>) {
  const { styles, theme } = useToolStyles();
  const [latex, setLatex] = useToolState("latex.source", "");
  const [resolution, setResolution] = useToolState("latex.resolution", 5);
  const [busy, setBusy] = useState(false);
  const [saved, flashSaved] = useFlash();
  const [failure, setFailure] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const rendered = useMemo(() => (latex.trim() ? renderLatex(latex) : null), [latex]);

  useRestore(restore, (record) => {
    setLatex(record.latex);
    if (Number.isFinite(record.resolution)) setResolution(record.resolution);
  });

  async function download() {
    const node = previewRef.current;
    if (!node || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      const blob = await toBlob(node, {
        backgroundColor: "rgba(0,0,0,0)",
        pixelRatio: resolution,
        skipAutoScale: true,
        cacheBust: true,
      });
      if (!blob) throw new Error("没有生成图片");
      const ok = await saveBlobAs(blob, `latex_formula_${resolution}x_${Date.now()}.png`, {
        name: "PNG",
        extensions: ["png"],
      });
      if (ok) {
        flashSaved();
        void history?.add({ latex, resolution });
      }
    } catch (error) {
      setFailure(`导出失败：${(error as Error).message ?? String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ToolPage>
      <Section
        actions={latex ? <ClearButton onPress={() => setLatex("")} /> : null}
        title="LaTeX 源码"
      >
        <TextArea
          minHeight={150}
          mono
          onChangeText={setLatex}
          placeholder={
            "在此输入 LaTeX 公式，例如：\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}"
          }
          value={latex}
        />
      </Section>

      <Section
        actions={
          latex ? (
            <>
              <View style={[styles.row, { marginRight: 6 }]}>
                <Text style={styles.sectionHint}>分辨率</Text>
                <Slider
                  label="导出分辨率"
                  max={10}
                  min={1}
                  onChange={setResolution}
                  value={resolution}
                  width={96}
                />
                <Text style={[styles.sectionHint, { minWidth: 24 }]}>{resolution}x</Text>
              </View>
              <CopyButton
                label="复制源码"
                onCopied={() => void history?.add({ latex, resolution })}
                text={latex}
              />
              <GhostButton
                disabled={busy}
                icon={saved ? RiCheckLine : RiDownload2Line}
                label={saved ? "已保存" : busy ? "导出中…" : "下载 PNG"}
                onPress={() => void download()}
                tone={saved ? "success" : "default"}
              />
            </>
          ) : null
        }
        title="实时预览"
      >
        <View style={[styles.outputBox, { alignItems: "center", minHeight: 140, padding: 28 }]}>
          {rendered ? (
            <div style={{ maxWidth: "100%", overflowX: "auto" }}>
              <div
                className="nomi-latex-output"
                dangerouslySetInnerHTML={{ __html: rendered.html }}
                ref={previewRef}
                style={{ color: theme.t.textPrimary, display: "inline-block", padding: 4 }}
              />
            </div>
          ) : (
            <EmptyBlock
              icon={RiFunctions}
              text="输入公式后，渲染结果会实时显示在这里。"
              title="等待输入"
            />
          )}
        </View>
        {rendered?.error ? <ErrorNote message={`语法错误：${rendered.error}`} /> : null}
        {failure ? <ErrorNote message={failure} /> : null}
      </Section>
    </ToolPage>
  );
}
