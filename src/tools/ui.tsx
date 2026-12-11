import type { CSSProperties, ReactNode } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { ViewStyle } from "react-native";
import {
  RiAddLine,
  RiCheckLine,
  RiCloseCircleLine,
  RiFileCopyLine,
  RiImageAddLine,
  RiSubtractLine,
} from "@remixicon/react";
import { useState } from "react";
import { copyText } from "../clipboard";
import { motion } from "../theme";
import type { Theme } from "../theme";
import type { ToolIcon } from "./registry";
import { useFlash, useToolStyles, type PressState } from "./kit";

// Shared building blocks for every tool page, drawn from Nomi's tokens: opaque
// paper cards on the glass main column, the tools accent only on controls.

// ── Layout ───────────────────────────────────────────────────────────────────

export function ToolPage({ children, maxWidth }: { children: ReactNode; maxWidth?: number }) {
  const { styles } = useToolStyles();
  return (
    <ScrollView style={styles.pageScroll}>
      <View style={[styles.page, maxWidth ? { maxWidth } : null]}>{children}</View>
    </ScrollView>
  );
}

export function Section({
  title,
  hint,
  actions,
  children,
  style,
}: {
  title: string;
  hint?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  style?: ViewStyle;
}) {
  const { styles } = useToolStyles();
  return (
    <View style={[styles.section, style]}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleRow}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {typeof hint === "string" ? <Text style={styles.sectionHint}>{hint}</Text> : hint}
        </View>
        {actions ? <View style={styles.sectionActions}>{actions}</View> : null}
      </View>
      {children}
    </View>
  );
}

export function Heading({ title, text }: { title: string; text?: string }) {
  const { styles } = useToolStyles();
  return (
    <View style={styles.heading}>
      <Text style={styles.headingTitle}>{title}</Text>
      {text ? <Text style={styles.headingText}>{text}</Text> : null}
    </View>
  );
}

// ── Inputs ───────────────────────────────────────────────────────────────────

export function TextArea({
  value,
  onChangeText,
  placeholder,
  minHeight = 160,
  height,
  mono,
  label,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  minHeight?: number;
  height?: number;
  mono?: boolean;
  label?: string;
}) {
  const { styles, theme } = useToolStyles();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      accessibilityLabel={label ?? placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      multiline
      onBlur={() => setFocused(false)}
      onChangeText={onChangeText}
      onFocus={() => setFocused(true)}
      placeholder={placeholder}
      placeholderTextColor={theme.t.textTertiary}
      spellCheck={false}
      style={[
        styles.textArea,
        motion,
        mono && styles.mono,
        focused && styles.textAreaFocused,
        height ? { height } : { minHeight },
      ]}
      value={value}
    />
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: T; label: string; icon?: ToolIcon }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const { styles, theme, accent } = useToolStyles();
  return (
    <View accessibilityRole="tablist" style={[styles.segmented, disabled && styles.disabled]}>
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            disabled={disabled}
            key={String(option.value)}
            onPress={() => onChange(option.value)}
            style={({ hovered }: PressState) => [
              styles.segmentButton,
              motion,
              hovered && !active && styles.segmentButtonHover,
              active && styles.segmentActive,
            ]}
          >
            {Icon ? (
              <Icon color={active ? accent.accentText : theme.t.textTertiary} size={14} />
            ) : null}
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const selectStyle = (theme: Theme): CSSProperties => ({
  appearance: "none",
  background: `${theme.t.cardSurface} url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%2398A0AC' stroke-width='1.5'/%3E%3C/svg%3E") no-repeat right 10px center`,
  border: `1px solid ${theme.t.controlBorder}`,
  borderRadius: 9,
  color: theme.t.textPrimary,
  cursor: "pointer",
  fontFamily: "inherit",
  fontSize: 12.5,
  height: 34,
  maxWidth: "100%",
  outline: "none",
  padding: "0 28px 0 10px",
});

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  width,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label?: string;
  width?: number | string;
}) {
  const { theme } = useToolStyles();
  return (
    <select
      aria-label={label}
      onChange={(event) => {
        const raw = event.target.value;
        const match = options.find((option) => String(option.value) === raw);
        if (match) onChange(match.value);
      }}
      style={{ ...selectStyle(theme), width }}
      value={String(value)}
    >
      {options.map((option) => (
        <option key={String(option.value)} value={String(option.value)}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  width = 120,
  label,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  width?: number;
  label?: string;
}) {
  const { accent } = useToolStyles();
  return (
    <input
      aria-label={label}
      max={max}
      min={min}
      onChange={(event) => onChange(Number(event.target.value))}
      step={step}
      style={{ accentColor: accent.accent, cursor: "pointer", width }}
      type="range"
      value={value}
    />
  );
}

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const { styles, theme } = useToolStyles();
  const button = (delta: number, Icon: ToolIcon, aria: string) => {
    const disabled = delta < 0 ? value <= min : value >= max;
    return (
      <Pressable
        accessibilityLabel={aria}
        accessibilityRole="button"
        disabled={disabled}
        onPress={() => onChange(Math.min(max, Math.max(min, value + delta)))}
        style={({ hovered }: PressState) => [
          styles.stepperButton,
          hovered && !disabled && styles.ghostButtonHover,
          disabled && styles.disabled,
        ]}
      >
        <Icon color={theme.t.textSecondary} size={14} />
      </Pressable>
    );
  };
  return (
    <View style={styles.stepper}>
      <Text style={styles.stepperLabel}>{label}</Text>
      {button(-1, RiSubtractLine, `减少${label}`)}
      <Text style={styles.stepperValue}>{value}</Text>
      {button(1, RiAddLine, `增加${label}`)}
    </View>
  );
}

export function Toggle({
  label,
  value,
  onChange,
  icon: Icon,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  icon?: ToolIcon;
  disabled?: boolean;
}) {
  const { styles, theme, accent } = useToolStyles();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={({ hovered }: PressState) => [
        styles.toggle,
        motion,
        hovered && !disabled && styles.ghostButtonHover,
        disabled && styles.disabled,
      ]}
    >
      {Icon ? <Icon color={value ? accent.accentText : theme.t.textTertiary} size={15} /> : null}
      <Text style={styles.toggleText}>{label}</Text>
      <View style={[styles.toggleTrack, motion, value && styles.toggleTrackOn]}>
        <View style={[styles.toggleKnob, motion, value && styles.toggleKnobOn]} />
      </View>
    </Pressable>
  );
}

// ── Buttons ──────────────────────────────────────────────────────────────────

export function GhostButton({
  icon: Icon,
  label,
  onPress,
  tone = "default",
  disabled,
}: {
  icon?: ToolIcon;
  label: string;
  onPress: () => void;
  tone?: "default" | "danger" | "success";
  disabled?: boolean;
}) {
  const { styles, theme } = useToolStyles();
  const color =
    tone === "danger"
      ? theme.t.errorText
      : tone === "success"
        ? theme.t.statusGreenText
        : theme.t.textSecondary;
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ hovered, pressed }: PressState) => [
        styles.ghostButton,
        motion,
        tone === "success" && styles.successFill,
        hovered && !disabled && tone !== "success" && styles.ghostButtonHover,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      {Icon ? <Icon color={color} size={14} /> : null}
      <Text style={[styles.ghostText, { color }]}>{label}</Text>
    </Pressable>
  );
}

export function PrimaryButton({
  icon: Icon,
  label,
  onPress,
  disabled,
  busy,
}: {
  icon?: ToolIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  const { styles, theme } = useToolStyles();
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={inactive}
      onPress={onPress}
      style={({ hovered, pressed }: PressState) => [
        styles.primaryButton,
        motion,
        hovered && !inactive && ({ filter: "brightness(1.06)" } as ViewStyle),
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      {busy ? (
        <Spinner color={theme.t.onAccent} />
      ) : Icon ? (
        <Icon color={theme.t.onAccent} size={15} />
      ) : null}
      <Text style={styles.primaryText}>{label}</Text>
    </Pressable>
  );
}

export function SecondaryButton({
  icon: Icon,
  label,
  onPress,
  disabled,
}: {
  icon?: ToolIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { styles, theme } = useToolStyles();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ hovered, pressed }: PressState) => [
        styles.secondaryButton,
        motion,
        hovered && !disabled && ({ backgroundColor: theme.t.controlHover } as ViewStyle),
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      {Icon ? <Icon color={theme.t.textSecondary} size={15} /> : null}
      <Text style={styles.secondaryText}>{label}</Text>
    </Pressable>
  );
}

/** A tiny CSS spinner (ActivityIndicator renders oversized inside 14px rows). */
export function Spinner({ color, size = 14 }: { color: string; size?: number }) {
  return (
    <span
      style={{
        animation: "nomi-tools-spin 0.8s linear infinite",
        border: `2px solid ${color}`,
        borderRadius: "50%",
        borderTopColor: "transparent",
        boxSizing: "border-box",
        display: "inline-block",
        height: size,
        width: size,
      }}
    />
  );
}

/**
 * Copy text with "已复制" feedback. Copies synchronously inside the click so the
 * WKWebView clipboard path keeps its user gesture (see src/clipboard.ts).
 */
export function CopyButton({
  text,
  label = "复制",
  onCopied,
  disabled,
}: {
  text: string | (() => string);
  label?: string;
  onCopied?: () => void;
  disabled?: boolean;
}) {
  const [copied, flash] = useFlash();
  return (
    <GhostButton
      disabled={disabled}
      icon={copied ? RiCheckLine : RiFileCopyLine}
      label={copied ? "已复制" : label}
      onPress={() => {
        const value = typeof text === "function" ? text() : text;
        if (!value) return;
        void copyText(value).then((ok) => {
          if (ok) {
            flash();
            onCopied?.();
          }
        });
      }}
      tone={copied ? "success" : "default"}
    />
  );
}

export function ClearButton({ onPress, label = "清空" }: { onPress: () => void; label?: string }) {
  return <GhostButton icon={RiCloseCircleLine} label={label} onPress={onPress} />;
}

// ── Misc ─────────────────────────────────────────────────────────────────────

export function Pill({ children, neutral }: { children: ReactNode; neutral?: boolean }) {
  const { styles } = useToolStyles();
  return (
    <View style={[styles.pill, neutral && styles.neutralPill]}>
      {typeof children === "string" || typeof children === "number" ? (
        <Text style={[styles.pillText, neutral && styles.neutralPillText]}>{children}</Text>
      ) : (
        children
      )}
    </View>
  );
}

export function Placeholder({ text = "等待输入…" }: { text?: string }) {
  const { styles } = useToolStyles();
  return <Text style={styles.placeholder}>{text}</Text>;
}

export function ErrorNote({ message }: { message: string }) {
  const { styles } = useToolStyles();
  return (
    <View style={styles.errorBox}>
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

export function EmptyBlock({
  icon: Icon,
  title,
  text,
}: {
  icon: ToolIcon;
  title: string;
  text?: string;
}) {
  const { styles, accent } = useToolStyles();
  return (
    <View style={styles.emptyBlock}>
      <View style={styles.emptyIcon}>
        <Icon color={accent.accentText} size={24} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {text ? <Text style={styles.emptyText}>{text}</Text> : null}
    </View>
  );
}

export function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  const { styles } = useToolStyles();
  return (
    <View style={styles.fieldRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

// ── Image intake: click / paste / drop ───────────────────────────────────────

export function DropZone({
  dragging,
  onPress,
  title,
  text,
  children,
  minHeight,
}: {
  dragging: boolean;
  onPress: () => void;
  title: string;
  text?: string;
  children?: ReactNode;
  minHeight?: number;
}) {
  const { styles, accent } = useToolStyles();
  return (
    <Pressable
      accessibilityLabel={title}
      accessibilityRole="button"
      onPress={onPress}
      style={({ hovered }: PressState) => [
        styles.dropZone,
        motion,
        minHeight ? { minHeight } : null,
        (dragging || hovered) && styles.dropZoneActive,
      ]}
    >
      {children ?? (
        <>
          <View style={styles.emptyIcon}>
            <RiImageAddLine color={accent.accentText} size={24} />
          </View>
          <Text style={styles.dropTitle}>{dragging ? "松开以添加图片" : title}</Text>
          {text ? <Text style={styles.dropText}>{text}</Text> : null}
        </>
      )}
    </Pressable>
  );
}
