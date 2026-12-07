import { api } from "./client";
import type { LoginResult, MfaStatus, SessionState, UserMe } from "./types";

/** Auth endpoints (backend: src/modules/auth). Implemented and covered by integration tests. */
export const authApi = {
  register: (body: { email: string; password: string; displayName: string }) => api.post<{ accepted: true }>("/auth/register", body),
  verifyEmail: (body: { email: string; code: string }) => api.post<LoginResult>("/auth/verify-email", body),
  resendVerification: (email: string) => api.post<{ accepted: true }>("/auth/verify-email/resend", { email }),
  login: (body: { email: string; password: string }) => api.post<LoginResult>("/auth/login", body),
  verifyLogin: (body: { challengeId: string; code: string }) => api.post<LoginResult>("/auth/login/verify", body),
  /** Completes an MFA_REQUIRED sign-in with an authenticator code or a backup code. */
  verifyLoginMfa: (body: { challengeId: string; code: string }) => api.post<LoginResult>("/auth/login/mfa", body),
  /** Confirms the password (and second factor, when on) before a sensitive action. */
  reauthenticate: (body: { password: string; code?: string }) => api.post<{ reauthenticated: true; validUntil: string }>("/auth/reauthenticate", body),
  logout: (everywhere = false) => api.post<{ signedOut: true }>("/auth/logout", { everywhere }),
  session: () => api.get<SessionState>("/auth/session"),
  forgotPassword: (email: string) => api.post<{ accepted: true }>("/auth/forgot-password", { email }),
  resetPassword: (body: { token: string; password: string; code?: string }) => api.post<{ reset: true }>("/auth/reset-password", body),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api.post<{ changed: true; otherSessionsRevoked: number }>("/auth/change-password", body),
  me: () => api.get<UserMe>("/users/me"),
};

/** Two-step verification (backend: src/modules/auth/mfa.controller.ts). Changes need a recent sign-in. */
export const mfaApi = {
  status: () => api.get<MfaStatus>("/auth/mfa"),
  setup: () => api.post<{ secret: string; otpauthUri: string }>("/auth/mfa/totp/setup"),
  enable: (code: string) => api.post<{ enabled: true; backupCodes: string[] }>("/auth/mfa/totp/enable", { code }),
  disable: (code: string) => api.post<{ enabled: false }>("/auth/mfa/disable", { code }),
  regenerateBackupCodes: (code: string) => api.post<{ backupCodes: string[] }>("/auth/mfa/backup-codes", { code }),
};
