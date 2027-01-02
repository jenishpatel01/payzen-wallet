import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { resetLiveCache } from "@/data/live";
import { useApp } from "@/store/app";
import { usePractice } from "@/store/practice";
import { useSession } from "@/store/session";

/**
 * Clears what this phone holds about the account and returns to the welcome screen.
 * Wallet keys are never touched: used by sign-out, leaving preview and account deletion.
 */
export function useLeaveAccount() {
  const qc = useQueryClient();
  return () => {
    useSession.getState().setSignedOut();
    resetLiveCache();
    usePractice.getState().clear();
    qc.clear();
    useApp.getState().reset();
    router.replace("/welcome");
  };
}
