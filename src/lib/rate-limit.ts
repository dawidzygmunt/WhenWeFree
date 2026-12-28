const WINDOW_MS = 60_000;
const MAX_KEYS = 10_000;

const windows = new Map<string, { count: number; resetAt: number }>();

/**
 * Fixed one-minute window, kept in process memory. This is a best-effort brake:
 * each server instance counts separately and a restart clears the counters.
 */
export function isRateLimited(key: string, limit: number, now = Date.now()): boolean {
  const current = windows.get(key);

  if (current && current.resetAt > now) {
    current.count++;
    return current.count > limit;
  }

  if (windows.size >= MAX_KEYS) {
    for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
    if (windows.size >= MAX_KEYS) windows.clear();
  }

  windows.set(key, { count: 1, resetAt: now + WINDOW_MS });
  return false;
}
