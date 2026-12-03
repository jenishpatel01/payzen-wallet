/**
 * WalletConnect needs a Reown (WalletConnect Cloud) project id. It's a public
 * client identifier, not a secret, but each deployment should use its own.
 * Without it the feature is shown as unavailable and nothing is initialised.
 */
export const WC_PROJECT_ID = (process.env.EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "").trim();
export const wcConfigured = /^[0-9a-f]{32}$/i.test(WC_PROJECT_ID);
