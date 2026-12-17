// Rules for the rich text recruiters write in job descriptions. Shared by the
// editor (what it can produce) and the job pages (what they will display).

// Pixel sizes produce inline font-size styles, so they also appear in candidate job descriptions.
export const JOB_FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '32px'];

// Elements whose text is never shown, so it must not reach previews, search or matching.
const HIDDEN_BLOCKS = /<(script|style|noscript|template|textarea|iframe|object|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
export const stripHiddenBlocks = (html) => String(html ?? '').replace(HIDDEN_BLOCKS, ' ');

// Keep only the font sizes the editor offers. Anything else (position, size,
// colours, backgrounds) could let a description cover the rest of the page.
export function allowedStyle(style) {
  const sizes = String(style ?? '').split(';')
    .map((rule) => rule.split(':').map((part) => part.trim().toLowerCase()))
    .filter(([name, value]) => name === 'font-size' && JOB_FONT_SIZES.includes(value));
  return sizes.length ? `font-size: ${sizes[sizes.length - 1][1]}` : '';
}

// Keep only the editor's own classes (ql-indent-1, ql-size-small, …). The page's
// layout classes (fixed, inset-0, z-50, …) would otherwise work inside a description.
export const allowedClasses = (value) => String(value ?? '').split(/\s+/)
  .filter((name) => /^ql-[a-z0-9-]+$/.test(name)).join(' ');
