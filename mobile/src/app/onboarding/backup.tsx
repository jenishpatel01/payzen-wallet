import { useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Redirect, router } from "expo-router";
import { useScreenGuard } from "@/lib/screen-guard";
import { Eye } from "lucide-react-native";
import { haptic } from "@/lib/haptics";
import { useOnboarding } from "@/store/session";
import { radius, space, useTheme } from "@/theme";
import { Button, Notice, PressScale, Screen, Txt } from "@/components/ui";

/** Shows the phrase once, hidden until tapped; screenshots blocked; hidden when the app is backgrounded. */
export default function Backup() {
  useScreenGuard("pz-backup");
  const { c } = useTheme();
  const words = useOnboarding((s) => s.words);
  const [shown, setShown] = useState(false);
  const [written, setWritten] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s !== "active" && setShown(false));
    return () => sub.remove();
  }, []);

  if (!words) return <Redirect href="/onboarding/create" />;
  return (
    <Screen
      title="Recovery phrase"
      footer={<Button label="I've written it down" onPress={() => router.push("/onboarding/verify")} disabled={!shown || !written} />}
    >
      <Notice tone="warning" title="Write these 12 words on paper">
        Keep them offline and private. Don't screenshot them, email them, or store them in notes or the cloud.
      </Notice>
      <PressScale
        onPress={() => {
          haptic.tap();
          setShown(true);
        }}
        disabled={shown}
        accessibilityLabel={shown ? "Recovery phrase" : "Tap to reveal your recovery phrase"}
        style={[styles.box, { backgroundColor: c.surface, borderColor: c.border, marginTop: space.xl }]}
      >
        <View style={[styles.grid, !shown && { opacity: 0.06 }]}>
          {words.map((w, i) => (
            <View key={i} style={[styles.word, { backgroundColor: c.surfaceHigh }]}>
              <Txt v="caption" c="textTertiary" style={{ width: 20 }}>
                {i + 1}
              </Txt>
              <Txt v="mono">{shown ? w : "•••••"}</Txt>
            </View>
          ))}
        </View>
        {!shown ? (
          <View style={styles.overlay}>
            <Eye size={22} color={c.text} />
            <Txt v="body">Tap to reveal</Txt>
            <Txt v="caption" c="textSecondary">
              Make sure nobody can see your screen
            </Txt>
          </View>
        ) : null}
      </PressScale>
      {shown ? (
        <PressScale onPress={() => setWritten((v) => !v)} style={styles.check} accessibilityRole="checkbox" accessibilityState={{ checked: written }} accessibilityLabel="I wrote the words down in order">
          <View style={[styles.box2, { borderColor: written ? c.accent : c.borderStrong, backgroundColor: written ? c.accent : "transparent" }]} />
          <Txt v="small" c="textSecondary" style={{ flex: 1 }}>
            I wrote the 12 words down in order and stored them somewhere safe.
          </Txt>
        </PressScale>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.md },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "space-between" },
  word: { width: "31.5%", flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingVertical: 10, borderRadius: radius.sm },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 6 },
  check: { flexDirection: "row", alignItems: "center", gap: space.md, marginTop: space.xl, minHeight: 44 },
  box2: { width: 22, height: 22, borderRadius: 6, borderWidth: 2 },
});
