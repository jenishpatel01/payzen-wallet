import { ApiError } from "@/lib/api/client";

/**
 * Runs a sensitive call. When the server answers REAUTHENTICATION_REQUIRED, asks the user to
 * confirm it's them (`ask` resolves true once POST /auth/reauthenticate succeeded) and retries
 * once. Any other error, a cancelled prompt or a second refusal is passed to the caller.
 */
export async function withReauth<T>(fn: () => Promise<T>, ask: () => Promise<boolean>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && e.code === "REAUTHENTICATION_REQUIRED" && (await ask())) return fn();
    throw e;
  }
}
