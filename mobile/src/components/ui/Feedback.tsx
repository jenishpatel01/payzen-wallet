import { useEffect, useState, type ReactNode } from "react";
import { onlineManager } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import { AlertTriangle, CircleAlert, Info, RefreshCw, WifiOff } from "lucide-react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { radius, space, useTheme } from "@/theme";
import { ApiError } from "@/lib/api/client";
import { Button } from "./Button";
import { Txt } from "./Text";

/** Shimmering placeholder (static for reduced motion). */
export function Skeleton({ w = "100%", h = 14, r = radius.xs, style }: { w?: DimensionValue; h?: number; r?: number; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const reduced = useReducedMotion();
  const o = useSharedValue(0.55);
  useEffect(() => {
    if (!reduced) o.set(withRepeat(withTiming(1, { duration: 750 }), -1, true));
  }, [reduced, o]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View accessibilityElementsHidden style={[{ width: w, height: h, borderRadius: r, backgroundColor: c.skeleton }, a, style]} />;
}

/** Placeholder rows matching AssetListItem / TransactionHistoryItem geometry. */
export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <View style={{ gap: space.lg }} accessibilityLabel="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <Skeleton w={40} h={40} r={20} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton w="45%" h={13} />
            <Skeleton w="30%" h={11} />
          </View>
          <View style={{ alignItems: "flex-end", gap: 8 }}>
            <Skeleton w={70} h={13} />
            <Skeleton w={48} h={11} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: { label: string; onPress: () => void } }) {
  const { c } = useTheme();
  return (
    <View style={styles.empty}>
      {icon ? <View style={[styles.emptyIcon, { backgroundColor: c.surfaceHigh }]}>{icon}</View> : null}
      <Txt v="title3" center>
        {title}
      </Txt>
      {body ? (
        <Txt v="small" c="textSecondary" center style={{ maxWidth: 300 }}>
          {body}
        </Txt>
      ) : null}
      {action ? <Button label={action.label} onPress={action.onPress} variant="secondary" size="sm" block={false} style={{ marginTop: space.sm, alignSelf: "center" }} /> : null}
    </View>
  );
}

/** Error state with a retry. Network problems get their own wording. */
export function ErrorState({ error, onRetry, compact }: { error: unknown; onRetry?: () => void; compact?: boolean }) {
  const { c } = useTheme();
  const offline = error instanceof ApiError && (error.code === "NETWORK_ERROR" || error.status === 0);
  const notConfigured = error instanceof ApiError && error.code === "NOT_CONFIGURED";
  const title = offline ? "You're offline" : notConfigured ? "No server configured" : "Couldn't load this";
  const body = offline ? "Check your connection. Nothing was changed." : error instanceof ApiError ? error.message : "Something went wrong.";
  return (
    <View style={[styles.empty, compact && { paddingVertical: space.lg }]}>
      <View style={[styles.emptyIcon, { backgroundColor: c.negativeSoft }]}>{offline ? <WifiOff size={22} color={c.negative} /> : <CircleAlert size={22} color={c.negative} />}</View>
      <Txt v="title3" center>
        {title}
      </Txt>
      <Txt v="small" c="textSecondary" center style={{ maxWidth: 300 }}>
        {body}
      </Txt>
      {onRetry ? <Button label="Try again" icon={<RefreshCw size={15} color={c.text} />} onPress={onRetry} variant="secondary" size="sm" block={false} style={{ marginTop: space.sm, alignSelf: "center" }} /> : null}
    </View>
  );
}

/** Inline notice. `warning` is used for wrong-network and risk callouts. */
export function Notice({ tone = "info", title, children }: { tone?: "info" | "warning" | "danger"; title?: string; children: ReactNode }) {
  const { c } = useTheme();
  const bg = { info: c.surfaceHigh, warning: c.warningSoft, danger: c.negativeSoft }[tone];
  const fg = { info: c.info, warning: c.warning, danger: c.negative }[tone];
  const Icon = tone === "info" ? Info : AlertTriangle;
  return (
    <View style={[styles.notice, { backgroundColor: bg }]} accessibilityRole="alert">
      <Icon size={18} color={fg} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 2 }}>
        {title ? <Txt v="small" weight="Manrope_700Bold" style={{ color: fg }}>{title}</Txt> : null}
        {typeof children === "string" ? (
          <Txt v="small" c="textSecondary">
            {children}
          </Txt>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

/**
 * Thin strip shown while the phone has no connection. Loaded data stays on
 * screen; requests resume when the connection returns. Nothing is retried
 * that could send a transaction twice (submissions use idempotency keys).
 */
export function OfflineBanner() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [online, setOnline] = useState(onlineManager.isOnline());
  useEffect(() => onlineManager.subscribe(setOnline), []);
  if (online) return null;
  return (
    <View style={[styles.offline, { top: insets.top + 4, backgroundColor: c.surfaceHigh, borderColor: c.border }]} accessibilityRole="alert" accessibilityLiveRegion="polite" pointerEvents="none">
      <WifiOff size={14} color={c.warning} />
      <Txt v="caption" c="textSecondary">
        You're offline. Showing what was last loaded.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  offline: { position: "absolute", alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  empty: { alignItems: "center", gap: space.sm, paddingVertical: space.xxxl, paddingHorizontal: space.xl },
  emptyIcon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", marginBottom: space.xs },
  notice: { flexDirection: "row", gap: space.md, padding: space.md, borderRadius: radius.md },
});
