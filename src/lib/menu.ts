// Keyboard movement in small menus. Pure; runs in the browser.

/** The item ↑/↓ (delta -1/+1) moves to from `index`, wrapping around; -1 when the menu is empty. */
export function cycleIndex(index: number, delta: number, length: number): number {
  if (length <= 0) return -1;
  if (index < 0) return delta < 0 ? length - 1 : 0;
  return (((index + delta) % length) + length) % length;
}
