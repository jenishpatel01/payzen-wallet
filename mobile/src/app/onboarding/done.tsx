import { View } from "react-native";
import { router } from "expo-router";
import { space } from "@/theme";
import { PayzenLogoReveal } from "@/components/brand/PayzenLogo";
import { Button, Screen, Txt } from "@/components/ui";

export default function Done() {
  return (
    <Screen nav="none" scroll={false} footer={<Button label="Open my wallet" onPress={() => router.replace("/(tabs)")} />}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.xl }}>
        <PayzenLogoReveal width={260} />
        <Txt v="title2" center>
          Your wallet is ready
        </Txt>
        <Txt v="body" c="textSecondary" center style={{ maxWidth: 300 }}>
          Its keys are on this phone only. Receive some testnet tokens to get started.
        </Txt>
      </View>
    </Screen>
  );
}
