/**
 * Page scroll lock shared by the search dialog and the mobile menu.
 *
 * Each surface locks under its own owner name, so closing one never unlocks the
 * page while another is still open. While locked, `html[data-scroll-lock]`
 * (global.css) hides overflow and swaps the reserved scrollbar gutter for equal
 * padding, so backdrops cover the whole viewport and nothing shifts sideways.
 */
export function setScrollLock(owner: string, locked: boolean): void {
  const root = document.documentElement;
  const owners = new Set((root.dataset.scrollLock ?? '').split(' ').filter(Boolean));

  if (locked && owners.size === 0) {
    // Measured before locking, while the gutter is still reserved (0 with overlay scrollbars).
    root.style.setProperty('--scrollbar-compensation', `${window.innerWidth - root.clientWidth}px`);
  }

  if (locked) owners.add(owner);
  else owners.delete(owner);

  if (owners.size > 0) root.dataset.scrollLock = [...owners].join(' ');
  else delete root.dataset.scrollLock;
}
