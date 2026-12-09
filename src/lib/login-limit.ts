// Slows down password guessing: after MAX_FAILURES failed logins for one email within WINDOW_MS, further
// attempts are refused until the window passes. In memory, per server process: with several app
// servers, move this to a shared store (MySQL or Redis).
export const MAX_FAILURES = 10;
export const WINDOW_MS = 15 * 60 * 1000;

const failures = new Map<string, number[]>();

const recent = (key: string, now: number) => (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS);

export function isLocked(key: string, now = Date.now()): boolean {
  return recent(key, now).length >= MAX_FAILURES;
}

export function recordFailure(key: string, now = Date.now()) {
  const list = recent(key, now);
  list.push(now);
  failures.set(key, list);
}

export function clearFailures(key: string) {
  failures.delete(key);
}

export function resetLoginLimits() {
  failures.clear();
}
