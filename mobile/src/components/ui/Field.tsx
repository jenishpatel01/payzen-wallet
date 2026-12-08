import { useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { Eye, EyeOff } from "@/components/icons";
import { fonts, radius, space, useTheme } from "@/theme";
import { PressScale } from "./Pressable";
import { Txt } from "./Text";

export interface FieldProps extends TextInputProps {
  label?: string;
  error?: string | null;
  hint?: string | null;
  right?: ReactNode;
  mono?: boolean;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

/**
 * Text field with label, inline error/hint and an accessory slot (Paste, Scan, Max...).
 * With `secureTextEntry` it gets an eye button that shows and hides what was typed.
 */
export function Field({ label, error, hint, right, mono, style, onFocus, onBlur, ref, secureTextEntry, ...rest }: FieldProps) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const Reveal = revealed ? EyeOff : Eye;
  return (
    <View style={{ gap: space.xs + 2 }}>
      {label ? (
        <Txt v="small" c="textSecondary">
          {label}
        </Txt>
      ) : null}
      <View style={[styles.box, { backgroundColor: c.surface, borderColor: error ? c.negative : focused ? c.accent : c.border }]}>
        <TextInput
          ref={ref}
          placeholderTextColor={c.textTertiary}
          selectionColor={c.accent}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[styles.input, { color: c.text, fontFamily: mono ? fonts.mono : fonts.medium }, style]}
          accessibilityLabel={label}
          secureTextEntry={secureTextEntry && !revealed}
          // A shown password must not be capitalised or autocorrected by the keyboard.
          {...(secureTextEntry ? { autoCapitalize: "none" as const, autoCorrect: false, spellCheck: false } : null)}
          {...rest}
        />
        {right}
        {secureTextEntry ? (
          <PressScale onPress={() => setRevealed((v) => !v)} hitSlop={8} style={styles.reveal} accessibilityLabel={`${revealed ? "Hide" : "Show"} ${(label ?? "password").toLowerCase()}`}>
            <Reveal size={20} color={c.textSecondary} />
          </PressScale>
        ) : null}
      </View>
      {error ? (
        <Txt v="small" c="negative" accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : hint ? (
        <Txt v="small" c="textSecondary">
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, minHeight: 52, gap: space.sm },
  input: { flex: 1, minWidth: 0, fontSize: 15, paddingVertical: space.md, outlineWidth: 0 },
  reveal: { width: 32, height: 44, alignItems: "center", justifyContent: "center" },
});
