// Types for the parts of backup-storage.mjs that the unit tests import.
export class StorageError extends Error {
  constructor(message: string, status?: number);
  status: number | undefined;
}
export function withRetry<T>(label: string, fn: () => Promise<T>, opts?: { attempts?: number; baseMs?: number; log?: Pick<Console, "warn"> }): Promise<T>;
export function storageConfigFromEnv(env?: Record<string, string | undefined>): { endpoint: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; prefix: string };
export function archiveTime(key: string): Date | null;
export function dailyKey(prefix: string, fileName: string, at: Date): string;
export function monthlyPrefix(prefix: string, at: Date): string;
export function planRetention(keys: string[], prefix: string, now: Date, opts?: { dailyDays?: number; monthlyMonths?: number }): string[];
