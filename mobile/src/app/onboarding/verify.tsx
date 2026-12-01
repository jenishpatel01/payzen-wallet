import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Redirect, router } from "expo-router";
import { haptic } from "@/lib/haptics";
import { useOnboarding } from "@/store/session";
import { radius, space, useTheme } from "@/theme";
import { Button, PressScale, Screen, Txt } from "@/components/ui";

/** Confirms the backup: pick the right word for 3 random positions. */
export default function VerifyPhrase() {
  const { c } = useTheme();
  const words = useOnboarding((s) => s.words);
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);

  const quiz = useMemo(() => {
    if (!words) return [];
    const r = new Uint32Array(6);
    crypto.getRandomValues(r);
    const positions = [...new Set([...r].map((x) => x % words.length))].slice(0, 3).sort((a, b) => a - b);
    while (positions.length < 3) positions.push((positions.at(-1)! + 4) % words.length);
    return positions.map((pos, k) => {
      const decoys = words.filter((_, i) => i !== pos);
      const options = [words[pos]!, decoys[(r[k]! >> 3) % decoys.length]!, decoys[(r[k]! >> 7) % decoys.length]!];
      const uniq = [...new Set(options)];
      return { pos, options: uniq.sort((a, b) => ((a.charCodeAt(0) * 31 + r[k]!) % 7) - ((b.charCodeAt(0) * 31 + r[k]!) % 7)) };
    });
  }, [words]);

  if (!words) return <Redirect href="/onboarding/create" />;
  const complete = quiz.every((q) => picked[q.pos]);
  const check = () => {
    if (quiz.every((q) => picked[q.pos] === words[q.pos])) {
      haptic.success();
      router.push("/onboarding/biometrics");
    } else {
      haptic.error();
      setError("Some words don't match. Check your written copy and try again.");
      setPicked({});
    }
  };

  return (
    <Screen title="Confirm backup" footer={<Button label="Confirm" onPress={check} disabled={!complete} />}>
      <Txt v="small" c="textSecondary" style={{ marginBottom: space.xl }}>
        Pick the right word for each position, using your written copy.
      </Txt>
      <View style={{ gap: space.xl }}>
        {quiz.map((q) => (
          <View key={q.pos} style={{ gap: space.sm }}>
            <Txt v="title3">Word #{q.pos + 1}</Txt>
            <View style={{ flexDirection: "row", gap: space.sm }}>
              {q.options.map((o) => {
                const on = picked[q.pos] === o;
                return (
                  <PressScale
                    key={o}
                    onPress={() => {
                      haptic.tap();
                      setError(null);
                      setPicked((p) => ({ ...p, [q.pos]: o }));
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={o}
                    style={[styles.opt, { backgroundColor: on ? c.accentSoft : c.surface, borderColor: on ? c.accent : c.border }]}
                  >
                    <Txt v="mono" c={on ? "accent" : "text"}>
                      {o}
                    </Txt>
                  </PressScale>
                );
              })}
            </View>
          </View>
        ))}
      </View>
      {error ? (
        <Txt v="small" c="negative" style={{ marginTop: space.lg }} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  opt: { flex: 1, minHeight: 48, borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
