import { useMemo } from "react";
import { Text, View } from "react-native";
import { RiErrorWarningLine } from "@remixicon/react";
import { formatBibtex, parseBibtex, type CitationFormat } from "../logic/bibtex";
import { useToolState } from "../history";
import { useRestore, type ToolViewProps } from "../types";
import { useToolStyles } from "../kit";
import {
  ClearButton,
  CopyButton,
  Pill,
  Placeholder,
  Section,
  Segmented,
  TextArea,
  ToolPage,
} from "../ui";
import { CITATION_FORMATS as FORMATS, stripTags, type BibtexRecord } from "../specs";

/** The formatter marks journal / book titles with `<em>`; render those italic. */
function CitationLine({ line }: { line: string }) {
  const { styles } = useToolStyles();
  const parts = line.split(/(<em>[\s\S]*?<\/em>)/g).filter(Boolean);
  return (
    <Text selectable style={styles.outputText}>
      {parts.map((part, index) =>
        part.startsWith("<em>") ? (
          <Text key={index} style={{ fontStyle: "italic" }}>
            {stripTags(part)}
          </Text>
        ) : (
          <Text key={index}>{part}</Text>
        ),
      )}
    </Text>
  );
}

export default function BibtexConverterView({ history, restore }: ToolViewProps<BibtexRecord>) {
  const { styles, theme } = useToolStyles();
  const [input, setInput] = useToolState("bibtex.input", "");
  const [format, setFormat] = useToolState<CitationFormat>("bibtex.format", "ieee");

  const entryCount = useMemo(() => parseBibtex(input).length, [input]);
  const result = useMemo(() => (input.trim() ? formatBibtex(input, format) : ""), [input, format]);
  const lines = result.split("\n\n").filter(Boolean);

  useRestore(restore, (record) => {
    setInput(record.inputText);
    if (FORMATS.some((item) => item.value === record.format)) setFormat(record.format);
  });

  return (
    <ToolPage>
      <Section
        actions={input ? <ClearButton onPress={() => setInput("")} /> : null}
        hint={entryCount > 0 ? <Pill>{`已识别 ${entryCount} 条条目`}</Pill> : undefined}
        title="BibTeX 输入"
      >
        <TextArea
          height={300}
          mono
          onChangeText={setInput}
          placeholder={
            "在此粘贴 BibTeX 条目，例如：\n@article{key,\n  author = {Doe, John},\n  title = {...},\n  year = {2024}\n}"
          }
          value={input}
        />
      </Section>

      <Section title="引用格式">
        <Segmented onChange={setFormat} options={FORMATS} value={format} />
      </Section>

      <Section
        actions={
          <CopyButton
            disabled={!result}
            label="复制结果"
            onCopied={() => void history?.add({ inputText: input, outputText: result, format })}
            text={() => stripTags(result)}
          />
        }
        title="格式化参考文献"
      >
        <View style={[styles.outputBox, { gap: 12 }]}>
          {lines.length > 0 ? (
            lines.map((line, index) => <CitationLine key={index} line={line} />)
          ) : input.trim() && entryCount === 0 ? (
            <View style={styles.row}>
              <RiErrorWarningLine color={theme.t.errorText} size={15} />
              <Text style={styles.errorText}>未找到有效的 BibTeX 条目</Text>
            </View>
          ) : (
            <Placeholder />
          )}
        </View>
      </Section>
    </ToolPage>
  );
}
