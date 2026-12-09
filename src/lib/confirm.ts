// Typed confirmations ("type the view's name to delete it"). Pure; runs in the browser.

/** True when what was typed is the name, ignoring surrounding spaces and letter case. */
export function confirmNameMatches(typed: string, name: string): boolean {
  const a = typed.trim().toLowerCase();
  return a !== "" && a === name.trim().toLowerCase();
}
