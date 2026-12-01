import { useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { fonts, radius, space, useTheme } from "@/theme";
import { Txt } from "./Text";

export interface FieldProps extends TextInputProps {
  label?: string;
  error?: string | null;
  hint?: string | null;
  right?: ReactNode;
  mono?: boolean;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

/** Text field with label, inline error/hint and an accessory slot (Paste, Scan, Max...). */
export function Field({ label, error, hint, right, mono, style, onFocus, onBlur, ref, ...rest }: FieldProps) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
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
          {...rest}
        />
        {right}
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
});
