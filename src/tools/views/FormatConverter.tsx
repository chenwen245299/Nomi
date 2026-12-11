import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { RiArrowLeftRightLine } from "@remixicon/react";
import { convert, type ConversionFormat } from "../logic/formatConverter";
import { useToolState } from "../history";
import { useRestore, type ToolViewProps } from "../types";
import { MONO, useToolStyles, type PressState } from "../kit";
import {
  ClearButton,
  CopyButton,
  Placeholder,
  Section,
  Segmented,
  TextArea,
  ToolPage,
} from "../ui";
import { cardShadow, motion } from "../../theme";
import { TEXT_FORMATS as FORMATS, type FormatRecord } from "../specs";

const PANE_HEIGHT = 440;

export default function FormatConverterView({ history, restore }: ToolViewProps<FormatRecord>) {
  const { styles, theme, accent } = useToolStyles();
  const [input, setInput] = useToolState("format.input", "");
  const [from, setFrom] = useToolState<ConversionFormat>("format.from", "latex");
  const [to, setTo] = useToolState<ConversionFormat>("format.to", "plaintext");
  const output = useMemo(() => convert(input, from, to), [input, from, to]);

  const local = useMemo(
    () =>
      StyleSheet.create({
        panes: { alignItems: "flex-start", flexDirection: "row", gap: 12 },
        pane: { flex: 1, minWidth: 0 },
        swapColumn: { alignItems: "center", paddingTop: 44 },
        swap: {
          alignItems: "center",
          backgroundColor: theme.t.cardSurface,
          borderColor: theme.t.controlBorder,
          borderRadius: 999,
          borderWidth: 1,
          boxShadow: cardShadow(theme.t),
          height: 36,
          justifyContent: "center",
          width: 36,
        },
        output: {
          backgroundColor: theme.t.cardSurface,
          borderColor: theme.t.separator,
          borderRadius: 12,
          borderWidth: 1,
          boxShadow: cardShadow(theme.t),
          height: PANE_HEIGHT,
        },
        outputInner: { paddingHorizontal: 14, paddingVertical: 12 },
        outputText: {
          color: theme.t.textPrimary,
          fontFamily: MONO,
          fontSize: 12.5,
          lineHeight: 20,
          userSelect: "text",
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
        } as never,
        counter: { color: theme.t.textTertiary, fontSize: 11, textAlign: "right" },
      }),
    [theme],
  );

  useRestore(restore, (record) => {
    setInput(record.inputText);
    setFrom(record.fromFormat);
    setTo(record.toFormat);
  });

  const swap = () => {
    setFrom(to);
    setTo(from);
    if (output) setInput(output);
  };

  return (
    <ToolPage maxWidth={1240}>
      <View style={local.panes}>
        <View style={local.pane}>
          <Section
            actions={input ? <ClearButton onPress={() => setInput("")} /> : null}
            title="输入格式"
          >
            <Segmented onChange={setFrom} options={FORMATS} value={from} />
            <TextArea
              height={PANE_HEIGHT}
              mono
              onChangeText={setInput}
              placeholder="在此粘贴源文本…"
              value={input}
            />
            <Text style={local.counter}>{input ? `${input.length} 字符` : " "}</Text>
          </Section>
        </View>

        <View style={local.swapColumn}>
          <Pressable
            accessibilityLabel="交换输入与输出格式"
            accessibilityRole="button"
            onPress={swap}
            style={({ hovered, pressed }: PressState) => [
              local.swap,
              motion,
              hovered && { borderColor: `rgba(${accent.rgb},0.45)` },
              pressed && styles.pressed,
            ]}
          >
            {({ hovered }: PressState) => (
              <RiArrowLeftRightLine
                color={hovered ? accent.accentText : theme.t.textSecondary}
                size={16}
              />
            )}
          </Pressable>
        </View>

        <View style={local.pane}>
          <Section
            actions={
              <CopyButton
                disabled={!output}
                label="复制结果"
                onCopied={() =>
                  void history?.add({
                    fromFormat: from,
                    toFormat: to,
                    inputText: input,
                    outputText: output,
                  })
                }
                text={output}
              />
            }
            title="输出格式"
          >
            <Segmented onChange={setTo} options={FORMATS} value={to} />
            <View style={local.output}>
              <ScrollView contentContainerStyle={local.outputInner}>
                {output ? (
                  <Text selectable style={local.outputText}>
                    {output}
                  </Text>
                ) : (
                  <Placeholder />
                )}
              </ScrollView>
            </View>
            <Text style={local.counter}>{output ? `${output.length} 字符` : " "}</Text>
          </Section>
        </View>
      </View>
    </ToolPage>
  );
}
