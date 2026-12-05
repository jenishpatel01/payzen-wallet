import { api } from "./client";
import type { LoginResult, SessionState, UserMe } from "./types";

/** Auth endpoints (backend: src/modules/auth). Implemented and covered by integration tests. */
export const authApi = {
  register: (body: { email: string; password: string; displayName: string }) => api.post<{ accepted: true }>("/auth/register", body),
  verifyEmail: (body: { email: string; code: string }) => api.post<LoginResult>("/auth/verify-email", body),
  resendVerification: (email: string) => api.post<{ accepted: true }>("/auth/verify-email/resend", { email }),
  login: (body: { email: string; password: string }) => api.post<LoginResult>("/auth/login", body),
  verifyLogin: (body: { challengeId: string; code: string }) => api.post<LoginResult>("/auth/login/verify", body),
  logout: (everywhere = false) => api.post<{ signedOut: true }>("/auth/logout", { everywhere }),
  session: () => api.get<SessionState>("/auth/session"),
  forgotPassword: (email: string) => api.post<{ accepted: true }>("/auth/forgot-password", { email }),
  resetPassword: (body: { token: string; password: string }) => api.post<{ reset: true }>("/auth/reset-password", body),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api.post<{ changed: true; otherSessionsRevoked: number }>("/auth/change-password", body),
  me: () => api.get<UserMe>("/users/me"),
};
