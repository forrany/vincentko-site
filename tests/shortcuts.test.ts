import { describe, it, expect } from 'vitest';
import {
  isEditableTarget,
  isImeComposing,
  isSearchShortcut,
  shouldHandleSearchShortcut,
} from '../src/lib/shortcuts';

type KeyInit = {
  key?: string;
  code?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  target?: unknown;
};

/** Plain objects stand in for KeyboardEvent; the helpers only read these fields. */
const key = (init: KeyInit = {}) => ({
  key: 'k',
  code: 'KeyK',
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  keyCode: 75,
  target: { tagName: 'BODY', isContentEditable: false },
  ...init,
});

const input = (type = 'text') => ({ tagName: 'INPUT', type, isContentEditable: false });
const element = (tagName: string, isContentEditable = false) => ({ tagName, isContentEditable });

describe('isSearchShortcut', () => {
  it('accepts ⌘K and Ctrl+K', () => {
    expect(isSearchShortcut(key({ metaKey: true }))).toBe(true);
    expect(isSearchShortcut(key({ ctrlKey: true }))).toBe(true);
  });

  it('follows the physical K key on non-Latin layouts', () => {
    expect(isSearchShortcut(key({ metaKey: true, key: 'л' }))).toBe(true);
  });

  it('rejects other combinations', () => {
    expect(isSearchShortcut(key())).toBe(false);
    expect(isSearchShortcut(key({ metaKey: true, shiftKey: true }))).toBe(false);
    expect(isSearchShortcut(key({ metaKey: true, altKey: true }))).toBe(false);
    expect(isSearchShortcut(key({ metaKey: true, key: 'j', code: 'KeyJ' }))).toBe(false);
  });
});

describe('isImeComposing', () => {
  it('detects composition, including the keyCode 229 Safari sends on the committing key', () => {
    expect(isImeComposing(key({ isComposing: true }))).toBe(true);
    expect(isImeComposing(key({ keyCode: 229 }))).toBe(true);
    expect(isImeComposing(key())).toBe(false);
  });
});

describe('isEditableTarget', () => {
  it('treats text inputs, textareas, selects and contenteditable as editable', () => {
    expect(isEditableTarget(input())).toBe(true);
    expect(isEditableTarget(input('search'))).toBe(true);
    expect(isEditableTarget(input('email'))).toBe(true);
    expect(isEditableTarget(element('TEXTAREA'))).toBe(true);
    expect(isEditableTarget(element('SELECT'))).toBe(true);
    expect(isEditableTarget(element('DIV', true))).toBe(true);
  });

  it('does not treat buttons, checkboxes or plain elements as editable', () => {
    expect(isEditableTarget(input('checkbox'))).toBe(false);
    expect(isEditableTarget(input('button'))).toBe(false);
    expect(isEditableTarget(element('BUTTON'))).toBe(false);
    expect(isEditableTarget(element('A'))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget(undefined)).toBe(false);
  });
});

describe('shouldHandleSearchShortcut', () => {
  it('handles ⌘K / Ctrl+K on the page', () => {
    expect(shouldHandleSearchShortcut(key({ metaKey: true }))).toBe(true);
    expect(shouldHandleSearchShortcut(key({ ctrlKey: true }))).toBe(true);
  });

  it('leaves the shortcut alone while an IME is composing', () => {
    expect(shouldHandleSearchShortcut(key({ metaKey: true, isComposing: true }))).toBe(false);
    expect(shouldHandleSearchShortcut(key({ metaKey: true, keyCode: 229 }))).toBe(false);
  });

  it('leaves the shortcut to other editable fields', () => {
    for (const target of [input(), element('TEXTAREA'), element('SELECT'), element('DIV', true)]) {
      expect(shouldHandleSearchShortcut(key({ metaKey: true, target }))).toBe(false);
    }
  });

  it('still toggles from the search input once the dialog is open, unless composing', () => {
    expect(shouldHandleSearchShortcut(key({ metaKey: true, target: input() }), { dialogOpen: true })).toBe(true);
    expect(
      shouldHandleSearchShortcut(key({ metaKey: true, target: input(), isComposing: true }), { dialogOpen: true })
    ).toBe(false);
  });

  it('ignores keys that are not the shortcut', () => {
    expect(shouldHandleSearchShortcut(key({ target: input() }), { dialogOpen: true })).toBe(false);
  });
});
