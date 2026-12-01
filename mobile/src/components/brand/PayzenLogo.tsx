import { useEffect } from "react";
import { View } from "react-native";
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import Svg, { ClipPath, Defs, G, Path, Polygon, Rect, Use } from "react-native-svg";
import { Txt } from "@/components/ui/Text";
import { fonts, useTheme } from "@/theme";

/**
 * PAYZEN brand mark + launch reveal for React Native.
 * Port of the website's src/components/brand/payzen-logo-reveal.tsx and
 * payzen-mark.tsx: geometry, path data, dash lengths, timings and colours are
 * the same; only the animation driver changed (Reanimated instead of rAF).
 */

const LINE_LEN = 502.63;
const LOOP_LEN = 354.19;
const REVEAL_MS = 2450;
const PARTICLE_SPEED = 160; // svg units / second

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedUse = Animated.createAnimatedComponent(Use);

/** Static mark (finished frame), cropped to the mark. */
export function PayzenMark({ size = 32, light }: { size?: number; light?: boolean }) {
  const { c, scheme } = useTheme();
  const primary = (light ?? scheme === "dark") ? "#F5F7F6" : "#101313";
  return (
    <Svg width={size} height={size} viewBox="34 34 172 172" accessibilityLabel="PAYZEN" role="img">
      <Defs>
        <ClipPath id="pzm-clip">
          <Polygon points="0,0 240,0 120,120" />
          <Polygon points="0,240 240,240 120,120" />
        </ClipPath>
        <Rect id="pzm-loop" x="52" y="84" width="136" height="72" rx="36" ry="36" />
      </Defs>
      <Use href="#pzm-loop" transform="rotate(45 120 120)" fill="none" stroke={primary} strokeWidth={20} />
      <Use href="#pzm-loop" transform="rotate(-45 120 120)" fill="none" stroke={c.accent} strokeWidth={20} />
      <G clipPath="url(#pzm-clip)">
        <Use href="#pzm-loop" transform="rotate(45 120 120)" fill="none" stroke={primary} strokeWidth={20} />
      </G>
    </Svg>
  );
}

/** Mark + PAYZEN wordmark, for headers. */
export function PayzenLockup({ size = 28 }: { size?: number }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <PayzenMark size={size} />
      <Txt v="title3" style={{ letterSpacing: 2.2, fontFamily: fonts.bold }}>
        PAYZEN
      </Txt>
    </View>
  );
}

const easeOutCubic = Easing.out(Easing.cubic);

/**
 * The launch reveal: two lines coil into the ±45° loops, the over-under weave
 * fades in, the wordmark rises, then particles circle the loops.
 * Reduced motion: final frame immediately, no loop.
 */
export function PayzenLogoReveal({ width = 300, onComplete, particles = true }: { width?: number; onComplete?: () => void; particles?: boolean }) {
  const { c, scheme } = useTheme();
  const primary = scheme === "dark" ? "#F5F7F6" : "#101313";
  const particle = scheme === "dark" ? "#FFFFFF" : "#101313";
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0); // reveal progress 0..1 (eased)
  const flow = useSharedValue(0); // particle offset
  const pAlpha = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      onComplete?.();
      return;
    }
    t.set(
      withTiming(1, { duration: REVEAL_MS, easing: Easing.linear }, (done) => {
        if (done && onComplete) scheduleOnRN(onComplete);
      }),
    );
    if (particles) {
      pAlpha.set(withDelay(REVEAL_MS, withTiming(1, { duration: 450 })));
      flow.set(withDelay(REVEAL_MS, withRepeat(withTiming(LOOP_LEN, { duration: (LOOP_LEN / PARTICLE_SPEED) * 1000, easing: Easing.linear }), -1, false)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const lineProps = useAnimatedProps(() => {
    const eased = easeOutCubic(t.value);
    return { strokeDashoffset: LOOP_LEN - (LOOP_LEN + LINE_LEN) * eased };
  });
  const weaveProps = useAnimatedProps(() => ({ opacity: t.value < 0.72 ? 0 : Math.min((t.value - 0.72) / 0.22, 1) }));
  const groupProps = useAnimatedProps(() => ({ opacity: pAlpha.value }));
  const fwdProps = useAnimatedProps(() => ({ strokeDashoffset: flow.value }));
  const backProps = useAnimatedProps(() => ({ strokeDashoffset: -flow.value }));
  const overProps = useAnimatedProps(() => ({ strokeDashoffset: -flow.value, opacity: pAlpha.value }));
  const word = useAnimatedStyle(() => {
    const wm = t.value < 0.65 ? 0 : Math.min((t.value - 0.65) / 0.35, 1);
    return { opacity: wm, transform: [{ translateY: (1 - wm) * 12 }] };
  });

  const h = (width * 240) / 560;
  return (
    <View style={{ alignItems: "center", gap: 18 }} accessibilityLabel="PAYZEN Wallet" accessible>
      <Svg width={width} height={h} viewBox="-160 0 560 240">
        <Defs>
          <ClipPath id="pz-weave">
            <Polygon points="0,0 240,0 120,120" />
            <Polygon points="0,240 240,240 120,120" />
          </ClipPath>
          <Rect id="pz-loop" x="52" y="84" width="136" height="72" rx="36" ry="36" />
        </Defs>
        <AnimatedPath
          animatedProps={lineProps}
          d="M -405.26 61.37 L 97.37 61.37 A 36 36 0 0 1 122.83 71.92 L 168.08 117.17 A 36 36 0 0 1 117.17 168.08 L 71.92 122.83 A 36 36 0 0 1 97.37 61.37"
          fill="none"
          stroke={primary}
          strokeWidth={20}
          strokeLinecap="round"
          strokeDasharray="354.19 1000"
        />
        <AnimatedPath
          animatedProps={lineProps}
          d="M 600 178.63 L 97.37 178.63 A 36 36 0 0 1 71.91 117.17 L 117.17 71.91 A 36 36 0 0 1 168.09 122.83 L 122.83 168.09 A 36 36 0 0 1 97.37 178.63"
          fill="none"
          stroke={c.accent}
          strokeWidth={20}
          strokeLinecap="round"
          strokeDasharray="354.19 1000"
        />
        {particles ? (
          <AnimatedG animatedProps={groupProps}>
            <G transform="rotate(45 120 120)">
              <AnimatedUse href="#pz-loop" animatedProps={backProps} fill="none" stroke={c.accent} strokeWidth={7} strokeLinecap="round" strokeDasharray="60 294.19" />
            </G>
            <G transform="rotate(-45 120 120)">
              <AnimatedUse href="#pz-loop" animatedProps={fwdProps} fill="none" stroke={particle} strokeWidth={7} strokeLinecap="round" strokeDasharray="60 294.19" />
            </G>
          </AnimatedG>
        ) : null}
        <AnimatedG animatedProps={weaveProps} clipPath="url(#pz-weave)">
          <G transform="rotate(45 120 120)">
            <Use href="#pz-loop" fill="none" stroke={primary} strokeWidth={20} />
            {particles ? <AnimatedUse href="#pz-loop" animatedProps={overProps} fill="none" stroke={c.accent} strokeWidth={7} strokeLinecap="round" strokeDasharray="60 294.19" /> : null}
          </G>
        </AnimatedG>
      </Svg>
      <Animated.View style={[{ alignItems: "center" }, word]}>
        <Txt style={{ fontFamily: fonts.bold, fontSize: 30, lineHeight: 36, letterSpacing: 3.6 }}>PAYZEN</Txt>
        <Txt v="micro" c="textSecondary" style={{ letterSpacing: 5, marginTop: 4 }}>
          WALLET
        </Txt>
      </Animated.View>
    </View>
  );
}
