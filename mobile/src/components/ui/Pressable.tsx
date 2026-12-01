import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { haptic } from "@/lib/haptics";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface PressScaleProps extends Omit<PressableProps, "style"> {
  style?: StyleProp<ViewStyle>;
  /** How far to shrink on press (subtle by default) */
  scaleTo?: number;
  hapticOnPress?: "tap" | "press" | false;
}

/** Pressable with subtle press-in scale (disabled for reduced motion) and optional haptic. */
export function PressScale({ style, scaleTo = 0.97, hapticOnPress = false, onPressIn, onPressOut, onPress, disabled, ...rest }: PressScaleProps) {
  const reduced = useReducedMotion();
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <AnimatedPressable
      accessibilityRole="button"
      disabled={disabled}
      onPressIn={(e) => {
        if (!reduced) s.set(withTiming(scaleTo, { duration: 90 }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        s.set(withTiming(1, { duration: 140 }));
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (hapticOnPress) haptic[hapticOnPress]();
        onPress?.(e);
      }}
      style={[style, anim, disabled && { opacity: 0.45 }]}
      {...rest}
    />
  );
}
