import { useState } from 'react';
import DOMPurify from 'dompurify';
import { jobTextOnly } from '../../data/services/jobText';
import { allowedClasses, allowedStyle } from '../../data/services/richText';

// A separate instance, so these rules do not change DOMPurify for the rest of the app.
const purifier = typeof window === 'undefined' ? null : DOMPurify(window);
purifier?.addHook('uponSanitizeAttribute', (_node, data) => {
  if (data.attrName === 'style') data.attrValue = allowedStyle(data.attrValue);
  if (data.attrName === 'class') data.attrValue = allowedClasses(data.attrValue);
  if ((data.attrName === 'style' || data.attrName === 'class') && !data.attrValue) data.keepAttr = false;
});
const sanitizeJobHtml = (html) => purifier?.sanitize(
  // The editor saves spaces as &nbsp;, which stops lines from wrapping between words.
  String(html).replace(/&nbsp;| /g, ' '),
  {
    ALLOWED_TAGS: ['p', 'div', 'br', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'span', 'blockquote', 'ol', 'ul', 'li', 'a'],
    ALLOWED_ATTR: ['class', 'style', 'href', 'target', 'rel', 'data-list'],
  },
) ?? '';

export function JobDescription({ text, isDarkMode, label = 'Description', collapsed = true }) {
  const [isExpanded, setIsExpanded] = useState(!collapsed);
  const readable = jobTextOnly(text);
  if (!readable.trim()) return null;
  const canCollapse = readable.length > 240 || readable.split(/\r?\n/).length > 4;
  const isHtml = /<\/?(?:p|h[1-3]|strong|em|span|ol|ul|li|blockquote|div|br|a)\b/i.test(text);
  const contentClass = `job-rich-text ql-editor !p-0 text-sm leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`;
  const collapseStyle = !isExpanded ? {
    display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 4, overflow: 'hidden',
  } : undefined;

  return (
    <div className="min-w-0 max-w-full">
      {label && <h4 className={`mb-2 text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{label}</h4>}
      {isHtml ? (
        <div className={contentClass} style={collapseStyle} dangerouslySetInnerHTML={{ __html: sanitizeJobHtml(text) }} />
      ) : (
        <div className={`${contentClass} whitespace-pre-wrap`} style={collapseStyle}>{text}</div>
      )}
      {canCollapse && (
        <button type="button" onClick={() => setIsExpanded((expanded) => !expanded)}
          className="mt-2 text-xs font-bold text-[#ea6036] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ea6036]">
          {isExpanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}
