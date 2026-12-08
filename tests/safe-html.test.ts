// @vitest-environment happy-dom

import { expect, it } from 'vitest';
import { sanitizeHtml } from '../src/lib/safe-html';

it.each([
  ['<h1 onclick="noop()">Heading 1</h1>', '<h1>Heading 1</h1>'],
  ['<h2 onclick="noop()">Heading 2</h2>', '<h2>Heading 2</h2>'],
  ['<h3 onclick="noop()">Heading 3</h3>', '<h3>Heading 3</h3>'],
  ['<h4 onclick="noop()">Heading 4</h4>', '<h4>Heading 4</h4>'],
  ['<h5 onclick="noop()">Heading 5</h5>', '<h5>Heading 5</h5>'],
  ['<h6 onclick="noop()">Heading 6</h6>', '<h6>Heading 6</h6>'],
  ['<hr onclick="noop()">', '<hr>'],
])('preserves the server-approved element in %s without its attributes', (input, expected) => {
  expect(sanitizeHtml(input)).toBe(expected);
});
