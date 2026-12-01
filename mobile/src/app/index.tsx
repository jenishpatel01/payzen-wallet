import { useState } from "react";
import { View } from "react-native";
import { Redirect } from "expo-router";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { PayzenLogoReveal } from "@/components/brand/PayzenLogo";
import { PressScale, Txt } from "@/components/ui";

/** Entry: the brand reveal on first launch (skippable), then route by onboarding state. */
export default function Entry() {
  const { c } = useTheme();
  const { mode, introSeen, setIntroSeen } = useApp();
  const [done, setDone] = useState(introSeen);

  if (done) return <Redirect href={mode === "none" ? "/welcome" : "/(tabs)"} />;
  const finish = () => {
    setIntroSeen();
    setDone(true);
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: "center", justifyContent: "center" }}>
      <PayzenLogoReveal width={300} onComplete={() => setTimeout(finish, 900)} />
      <PressScale onPress={finish} accessibilityLabel="Skip intro" style={{ position: "absolute", bottom: 56, padding: space.md }}>
        <Txt v="small" c="textTertiary">
          Skip
        </Txt>
      </PressScale>
    </View>
  );
}
