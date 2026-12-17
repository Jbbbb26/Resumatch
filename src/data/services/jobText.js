import { stripHiddenBlocks } from './richText.js';

/** Extract the readable words of either legacy plain text or HTML job copy. */
export function jobTextOnly(value) {
  const raw = String(value ?? '');
  if (!/<\/?[a-z][^>]*>/i.test(raw)) return raw;
  const input = stripHiddenBlocks(raw);
  if (typeof DOMParser === 'undefined') return input.replace(/<[^>]*>/g, ' ');
  const doc = new DOMParser().parseFromString(input, 'text/html');
  doc.querySelectorAll('script, style, noscript, template, textarea, iframe, object, svg, math').forEach((el) => el.remove());
  // Preserve breaks when reading formatted copy into search/matching fields.
  doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  doc.querySelectorAll('p, div, h1, h2, h3, li').forEach((el) => el.append(' '));
  return doc.body.textContent || '';
}
