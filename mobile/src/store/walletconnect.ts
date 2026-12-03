import { create } from "zustand";

/** Pending WalletConnect work, in memory only. Session keys are kept by the SDK, never here. */
export interface PendingProposal {
  id: number;
  params: {
    proposer: { metadata: { name: string; description?: string; url: string; icons?: string[] } };
    requiredNamespaces?: Record<string, { chains?: string[]; methods?: string[]; events?: string[] }>;
    optionalNamespaces?: Record<string, { chains?: string[]; methods?: string[]; events?: string[] }>;
  };
  /** Reown Verify: does the request really come from the domain it claims? */
  verify: { origin: string | null; validation: "VALID" | "INVALID" | "UNKNOWN"; isScam: boolean };
}

export interface PendingRequest {
  id: number;
  topic: string;
  chainId: string;
  method: string;
  params: unknown;
  peer: { name: string; url: string; icons?: string[] };
  verify: PendingProposal["verify"];
}

interface WcState {
  proposal: PendingProposal | null;
  requests: PendingRequest[];
  setProposal: (p: PendingProposal | null) => void;
  pushRequest: (r: PendingRequest) => void;
  shiftRequest: (id: number) => void;
}

export const useWalletConnect = create<WcState>()((set) => ({
  proposal: null,
  requests: [],
  setProposal: (proposal) => set({ proposal }),
  pushRequest: (r) => set((s) => ({ requests: s.requests.some((x) => x.id === r.id) ? s.requests : [...s.requests, r] })),
  shiftRequest: (id) => set((s) => ({ requests: s.requests.filter((r) => r.id !== id) })),
}));
