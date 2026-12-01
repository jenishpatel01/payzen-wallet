import { useEffect, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radius, space, useTheme } from "@/theme";
import { Txt } from "./Text";

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  /** Prevent swipe/backdrop dismissal (e.g. while signing) */
  locked?: boolean;
}

/** Bottom sheet: slides up, drag the handle (or content top) down to dismiss, tap the backdrop to close. */
export function Sheet({ visible, onClose, title, subtitle, children, locked }: SheetProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  // Mount immediately when opened (derived state); unmount after the exit animation.
  if (visible && !mounted) setMounted(true);
  const y = useSharedValue(height);
  const fade = useSharedValue(0);

  useEffect(() => {
    const d = reduced ? 0 : 260;
    if (visible) {
      y.set(height);
      y.set(withTiming(0, { duration: d, easing: Easing.out(Easing.cubic) }));
      fade.set(withTiming(1, { duration: d }));
    } else if (mounted) {
      y.set(withTiming(height, { duration: reduced ? 0 : 200 }));
      fade.set(withTiming(0, { duration: reduced ? 0 : 200 }));
      const t = setTimeout(() => setMounted(false), reduced ? 0 : 210);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const pan = usePanGesture({
    runOnJS: true,
    onUpdate: (e) => {
      if (!locked) y.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      if (locked) return;
      if (e.translationY > 110 || e.velocityY > 900) onClose();
      else y.set(withTiming(0, { duration: 180 }));
    },
  });

  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const backdrop = useAnimatedStyle(() => ({ opacity: fade.value }));

  if (!mounted) return null;
  return (
    <Modal transparent visible statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={() => {
        if (!locked) onClose();
      }}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }, backdrop]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => !locked && onClose()} accessibilityLabel="Close" accessibilityRole="button" />
      </Animated.View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.wrap} pointerEvents="box-none">
        <Animated.View
          accessibilityViewIsModal
          style={[styles.panel, { backgroundColor: c.surfaceRaised, paddingBottom: Math.max(insets.bottom, space.lg), maxHeight: height * 0.92 }, panel]}
        >
          <GestureDetector gesture={pan}>
            <View style={styles.grab}>
              <View style={[styles.handle, { backgroundColor: c.borderStrong }]} />
              {title ? (
                <View style={{ alignSelf: "stretch", paddingHorizontal: space.xl, paddingTop: space.sm, gap: 2 }}>
                  <Txt v="title2">{title}</Txt>
                  {subtitle ? (
                    <Txt v="small" c="textSecondary">
                      {subtitle}
                    </Txt>
                  ) : null}
                </View>
              ) : null}
            </View>
          </GestureDetector>
          <View style={{ paddingHorizontal: space.xl, paddingTop: space.md, flexShrink: 1 }}>{children}</View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "flex-end" },
  panel: { borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl },
  grab: { alignItems: "center", paddingTop: 10, paddingBottom: space.xs },
  handle: { width: 38, height: 5, borderRadius: 3 },
});
