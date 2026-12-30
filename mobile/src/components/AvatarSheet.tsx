import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "@/components/icons";
import { Avatar } from "@/components/Avatar";
import { Button, PressScale, Sheet, Txt } from "@/components/ui";
import { errorMessage } from "@/lib/api/client";
import { users } from "@/lib/api/endpoints";
import { AVATAR_PRESETS, PRESET_KEYS } from "@/lib/avatar-presets";
import { pickAvatar } from "@/lib/avatar";
import type { Profile } from "@/data/types";
import { space, useTheme } from "@/theme";

/** Profile picture: upload a photo (cropped to a square), pick a built-in avatar, or remove it. Live mode only. */
export function AvatarSheet({ visible, onClose, profile }: { visible: boolean; onClose: () => void; profile: Profile | undefined }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<"photo" | "preset" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = profile?.displayName ?? "PAYZEN";

  const run = async (kind: "photo" | "preset" | "remove", action: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await action();
      await qc.invalidateQueries({ queryKey: ["live", "profile"] });
    } catch (e) {
      setError(errorMessage(e, "Couldn't change the picture. Try again."));
    } finally {
      setBusy(null);
    }
  };
  const upload = () =>
    run("photo", async () => {
      const image = await pickAvatar();
      if (image) await users.uploadAvatar(image);
    });

  return (
    <Sheet visible={visible} onClose={onClose} title="Profile picture" subtitle="PAYZEN keeps a 512 × 512 copy without location or camera details.">
      <View style={{ gap: space.lg }}>
        <View style={{ alignItems: "center" }}>
          <Avatar name={name} url={profile?.avatarUrl} preset={profile?.avatarPreset} size={96} />
        </View>
        <Button label="Choose a photo" loading={busy === "photo"} disabled={busy !== null} onPress={() => void upload()} />
        <View style={{ gap: space.sm }}>
          <Txt v="micro" c="textTertiary">
            BUILT-IN AVATARS
          </Txt>
          <View style={styles.grid}>
            {PRESET_KEYS.map((key) => {
              const selected = !profile?.avatarUrl && profile?.avatarPreset === key;
              return (
                <PressScale
                  key={key}
                  disabled={busy !== null}
                  onPress={() => void run("preset", () => users.setAvatarPreset(key))}
                  accessibilityRole="button"
                  accessibilityLabel={`${AVATAR_PRESETS[key].label} avatar`}
                  accessibilityState={{ selected, disabled: busy !== null }}
                  style={[styles.preset, selected && { borderColor: c.accent }]}
                >
                  <Avatar name={name} preset={key} size={48} />
                  {selected && (
                    <View style={[styles.tick, { backgroundColor: c.accent }]}>
                      <Check size={12} color={c.onAccent} />
                    </View>
                  )}
                </PressScale>
              );
            })}
          </View>
        </View>
        {(profile?.avatarUrl || profile?.avatarPreset) && <Button label="Remove picture" variant="ghost" loading={busy === "remove"} disabled={busy !== null} onPress={() => void run("remove", () => users.removeAvatar())} />}
        {error && (
          <Txt v="small" style={{ color: c.negative }} accessibilityLiveRegion="polite">
            {error}
          </Txt>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  preset: { borderWidth: 2, borderColor: "transparent", borderRadius: 30, padding: 2 },
  tick: { position: "absolute", right: 0, top: 0, width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
});
