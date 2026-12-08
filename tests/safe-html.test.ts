// @vitest-environment happy-dom

import { expect, it } from 'vitest';
import { renderSafeMusingMarkdown } from '../src/lib/blinko';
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

it('keeps server-generated badges intact without creating tags in code, headings or links', () => {
  const html = renderSafeMusingMarkdown('## #标题\n\n#摘抄/诗韵 #AI/API `#代码` [#链接](https://example.com)');
  expect(sanitizeHtml(html)).toBe(html);
  expect(html.match(/class="musing-inline-tag"/g)).toHaveLength(2);
});

it('unwraps arbitrary spans and strips unapproved attributes from badges', () => {
  expect(sanitizeHtml([
    '<p><span class="musing-inline-tag" data-tag="AI/工具" onclick="noop()" style="color:red">#AI/工具</span>',
    '<span class="musing-inline-tag extra" data-tag="extra">#extra</span>',
    '<span data-tag="plain"><strong>plain</strong></span>',
    '<span class="musing-inline-tag" data-tag="invalid value">invalid</span></p>',
    '<p> <img src="https://example.com/a.png"> </p>',
  ].join(''))).toBe('<p><span class="musing-inline-tag" data-tag="AI/工具">#AI/工具</span>#extra<strong>plain</strong>invalid</p>');
});
