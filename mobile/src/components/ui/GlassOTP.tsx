import { useEffect, useRef, useState, type ComponentRef, type Ref } from "react";
import { StyleSheet, TextInput, View, type LayoutChangeEvent } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { fonts, radius, space, useTheme } from "@/theme";
import { Txt } from "./Text";

export type GlassOTPInput = ComponentRef<typeof TextInput>;

export type GlassOTPStatus = "idle" | "verifying" | "success" | "error" | "expired";

/** Keeps only characters a code can contain, upper-cased, cut to `length`. */
export function sanitizeOtp(raw: string, charset: "numeric" | "alphanumeric", length: number) {
  const kept = charset === "numeric" ? raw.replace(/\D/g, "") : raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return kept.slice(0, length);
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Called once each time the code becomes complete (typed, pasted or autofilled). */
  onComplete?: (value: string) => void;
  length?: number;
  status?: GlassOTPStatus;
  message?: string | null;
  disabled?: boolean;
  mask?: boolean;
  charset?: "numeric" | "alphanumeric";
  label?: string;
  autoFocus?: boolean;
  ref?: Ref<GlassOTPInput>;
}

/**
 * PAYZEN's one-time-code field (the app's counterpart of the web GlassOTP). One hidden TextInput,
 * so SMS/email autofill and paste work, drawn as glass slots with a lens that follows the caret.
 * It only collects the code: the server checks it and enforces expiry and attempt limits.
 */
export function GlassOTP({ value, onChange, onComplete, length = 6, status = "idle", message, disabled, mask, charset = "numeric", label = "Verification code", autoFocus, ref }: Props) {
  const { c, scheme } = useTheme();
  const reduced = useReducedMotion();
  const input = useRef<GlassOTPInput | null>(null);
  const completed = useRef<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [slotWidth, setSlotWidth] = useState(0);
  const locked = !!disabled || status === "verifying" || status === "success" || status === "expired";
  const code = sanitizeOtp(value, charset, length);
  const active = focused && !locked ? Math.min(code.length, length - 1) : null;
  const lensX = useSharedValue(0);
  const shake = useSharedValue(0);

  useEffect(() => {
    if (active === null || !slotWidth) return;
    const x = active * (slotWidth + space.sm);
    lensX.value = reduced ? x : withSpring(x, { stiffness: 520, damping: 38, mass: 0.6 });
  }, [active, slotWidth, reduced, lensX]);

  useEffect(() => {
    if (status !== "error") return;
    completed.current = null;
    if (!reduced) shake.value = withSequence(withTiming(-8, { duration: 60 }), withTiming(8, { duration: 60 }), withTiming(-5, { duration: 60 }), withTiming(0, { duration: 80 }));
  }, [status, reduced, shake]);

  const lensStyle = useAnimatedStyle(() => ({ transform: [{ translateX: lensX.value }] }));
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  const set = (raw: string) => {
    if (locked) return;
    const clean = sanitizeOtp(raw, charset, length);
    onChange(clean);
    if (clean.length < length) completed.current = null;
    else if (completed.current !== clean) {
      completed.current = clean;
      onComplete?.(clean);
    }
  };

  const ring = status === "error" ? c.negative : status === "success" ? c.accent : null;
  const glassFill = scheme === "dark" ? "rgba(42,51,48,0.62)" : "rgba(255,255,255,0.72)";
  const glassRim = scheme === "dark" ? "rgba(255,255,255,0.09)" : "rgba(16,19,19,0.08)";
  const sheen = scheme === "dark" ? "rgba(143,240,201,0.07)" : "rgba(255,255,255,0.75)";

  return (
    <View>
      <Animated.View style={[styles.row, rowStyle]} onTouchEnd={() => input.current?.focus()}>
        <TextInput
          ref={(el) => {
            input.current = el;
            if (typeof ref === "function") ref(el);
            else if (ref) ref.current = el;
          }}
          value={code}
          onChangeText={set}
          keyboardType={charset === "numeric" ? "number-pad" : "default"}
          autoCapitalize="characters"
          autoCorrect={false}
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          secureTextEntry={mask}
          editable={!locked}
          autoFocus={autoFocus}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={styles.hidden}
          accessibilityLabel={label}
          accessibilityHint={message ?? undefined}
          accessibilityState={{ disabled: locked }}
          testID="glass-otp-input"
        />
        {active !== null && slotWidth > 0 ? (
          <Animated.View pointerEvents="none" style={[styles.lens, { width: slotWidth, borderColor: c.accent, backgroundColor: c.accentSoft }, lensStyle]} />
        ) : null}
        {Array.from({ length }, (_, i) => (
          <View
            key={i}
            testID={`glass-otp-slot-${i}`}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onLayout={i === 0 ? (e: LayoutChangeEvent) => setSlotWidth(e.nativeEvent.layout.width) : undefined}
            style={[styles.slot, { backgroundColor: glassFill, borderColor: ring ?? glassRim, opacity: status === "expired" || disabled ? 0.55 : 1 }]}
          >
            <View pointerEvents="none" style={[styles.sheen, { backgroundColor: sheen }]} />
            <Txt style={{ fontFamily: fonts.mono, fontSize: 24 }}>{code[i] ? (mask ? "•" : code[i]) : ""}</Txt>
          </View>
        ))}
      </Animated.View>
      {message ? (
        <Txt v="small" c={status === "error" ? "negative" : status === "success" ? "positive" : status === "expired" ? "warning" : "textSecondary"} style={{ marginTop: space.md }} accessibilityLiveRegion="polite" testID="glass-otp-message">
          {message}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm, justifyContent: "space-between" },
  slot: { flex: 1, aspectRatio: 0.82, maxHeight: 64, borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  sheen: { position: "absolute", top: 0, left: 0, right: 0, height: "45%" },
  lens: { position: "absolute", top: 0, bottom: 0, left: 0, borderRadius: radius.md, borderWidth: 2, zIndex: 1 },
  hidden: { position: "absolute", opacity: 0, width: 1, height: 1 },
});
