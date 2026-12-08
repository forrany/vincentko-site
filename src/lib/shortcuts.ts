/**
 * The global search shortcut: ⌘K on macOS, Ctrl+K elsewhere. Shared by the header
 * (before the island hydrates) and the SearchDialog island.
 */

/** The KeyboardEvent fields these helpers read; plain objects work in tests. */
export interface ShortcutKeyEvent {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
  target?: unknown;
}

/** ⌘K / Ctrl+K. `code` keeps it working on non-Latin keyboard layouts. */
export function isSearchShortcut(event: ShortcutKeyEvent): boolean {
  const isK = event.key.toLowerCase() === 'k' || event.code === 'KeyK';
  return (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && isK;
}

/**
 * True while an IME (pinyin, kana…) owns the keystroke. Safari fires the key that
 * commits a composition with `isComposing === false` but the legacy keyCode 229.
 */
export function isImeComposing(event: Pick<ShortcutKeyEvent, 'isComposing' | 'keyCode'>): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

/** Input types that hold no text, so a shortcut typed there isn't meant for the field. */
const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** Text inputs, textareas, selects and contenteditable regions (duck-typed, DOM-free). */
export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const element = target as { tagName?: unknown; type?: unknown; isContentEditable?: unknown };
  if (element.isContentEditable === true) return true;

  const tagName = typeof element.tagName === 'string' ? element.tagName.toUpperCase() : '';
  if (tagName === 'TEXTAREA' || tagName === 'SELECT') return true;
  if (tagName === 'INPUT') {
    const type = typeof element.type === 'string' ? element.type.toLowerCase() : 'text';
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

/**
 * Whether ⌘K / Ctrl+K should open or close search for this keydown. Never while an
 * IME is composing. Inside other editable fields the keys belong to that field,
 * unless the search dialog is open: then they close it from its own input.
 */
export function shouldHandleSearchShortcut(
  event: ShortcutKeyEvent,
  { dialogOpen = false }: { dialogOpen?: boolean } = {}
): boolean {
  if (!isSearchShortcut(event) || isImeComposing(event)) return false;
  return dialogOpen || !isEditableTarget(event.target);
}
