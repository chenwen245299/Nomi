import { Text, View } from "react-native";
import { convertText, type ConversionMode } from "../logic/caseConverter";
import { useToolState } from "../history";
import { useRestore, type ToolViewProps } from "../types";
import { useToolStyles } from "../kit";
import {
  ClearButton,
  CopyButton,
  Placeholder,
  Section,
  Segmented,
  TextArea,
  ToolPage,
} from "../ui";
import { CASE_MODES as MODES, type CaseRecord } from "../specs";

export default function CaseConverterView({ history, restore }: ToolViewProps<CaseRecord>) {
  const { styles } = useToolStyles();
  const [input, setInput] = useToolState("case.input", "");
  const [mode, setMode] = useToolState<ConversionMode>("case.mode", "camel");
  const result = convertText(input, mode);

  useRestore(restore, (record) => {
    setInput(record.inputText);
    if (MODES.some((item) => item.value === record.mode)) setMode(record.mode as ConversionMode);
  });

  return (
    <ToolPage>
      <Section actions={input ? <ClearButton onPress={() => setInput("")} /> : null} title="源文本">
        <TextArea
          minHeight={200}
          onChangeText={setInput}
          placeholder="在此输入文本，例如：Hello World"
          value={input}
        />
      </Section>

      <Section title="转换方式">
        <Segmented onChange={setMode} options={MODES} value={mode} />
      </Section>

      <Section
        actions={
          <CopyButton
            disabled={!result}
            label="复制结果"
            onCopied={() => void history?.add({ inputText: input, outputText: result, mode })}
            text={result}
          />
        }
        title="转换结果"
      >
        <View style={styles.outputBox}>
          {result ? (
            <Text selectable style={styles.outputText}>
              {result}
            </Text>
          ) : (
            <Placeholder />
          )}
        </View>
      </Section>
    </ToolPage>
  );
}
