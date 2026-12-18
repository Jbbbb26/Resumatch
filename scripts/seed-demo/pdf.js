// Minimal text-only PDF writer for demo resumes (no dependencies).
// Produces a real, unencrypted, text-based PDF that Gemini and PDF viewers can read.

const PAGE_WIDTH = 612; // US Letter, points
const PAGE_HEIGHT = 792;
const MARGIN = 54;
const MAX_CHARS = 92;

// PDF standard fonts use WinAnsi; replace characters outside it.
function toWinAnsi(value) {
  return String(value ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/•/g, '-')
    .replace(/[^\x20-\x7E -ÿ]/g, '');
}

const escapeText = (value) => toWinAnsi(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

function wrap(line, width = MAX_CHARS) {
  const words = String(line).split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    if (current && (current + ' ' + word).length > width) {
      lines.push(current);
      current = word;
    } else current = current ? current + ' ' + word : word;
  }
  if (current || !lines.length) lines.push(current);
  return lines;
}

/**
 * blocks: [{ text, size?, bold?, gap? }] — each block is wrapped and laid out top to bottom.
 * Returns a Buffer containing the PDF.
 */
export function renderPdf(blocks) {
  const pages = [[]];
  let y = PAGE_HEIGHT - MARGIN;
  for (const block of blocks) {
    const size = block.size || 10.5;
    const leading = size * 1.35;
    y -= block.gap || 0;
    for (const line of wrap(block.text, Math.floor(MAX_CHARS * 10.5 / size))) {
      if (y - leading < MARGIN) { pages.push([]); y = PAGE_HEIGHT - MARGIN; }
      y -= leading;
      pages.at(-1).push(`BT /${block.bold ? 'F2' : 'F1'} ${size} Tf ${MARGIN} ${y.toFixed(1)} Td (${escapeText(line)}) Tj ET`);
    }
  }

  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  const catalog = add(null);
  const pagesObj = add(null);
  const fontRegular = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pageIds = pages.map((commands) => {
    const stream = commands.join('\n');
    const content = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    return add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] `
      + `/Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${content} 0 R >>`);
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A one-column resume for a demo applicant (see data.js). */
export function renderResume(person, email) {
  const blocks = [
    { text: person.fullName, size: 20, bold: true },
    { text: person.headline, size: 12, gap: 2 },
    { text: [person.location, person.phone, email].filter(Boolean).join('  |  '), size: 9.5, gap: 4 },
    ...Object.values(person.links || {}).filter(Boolean).map((url) => ({ text: url, size: 9.5 })),
    { text: 'Professional Summary', size: 12.5, bold: true, gap: 14 },
    { text: person.summary, gap: 2 },
    { text: 'Work Experience', size: 12.5, bold: true, gap: 14 },
  ];
  for (const job of person.experience) {
    blocks.push({ text: `${job.title} - ${job.company}`, bold: true, gap: 6 });
    blocks.push({ text: `${job.startDate} to ${job.endDate}`, size: 9.5 });
    for (const duty of job.responsibilities || []) blocks.push({ text: `- ${duty}` });
  }
  blocks.push({ text: 'Education', size: 12.5, bold: true, gap: 14 });
  for (const item of person.education) {
    blocks.push({ text: item.degree, bold: true, gap: 4 });
    blocks.push({ text: `${item.school}, ${item.year}` });
  }
  blocks.push({ text: 'Skills', size: 12.5, bold: true, gap: 14 });
  blocks.push({ text: person.skills.join(', '), gap: 2 });
  return renderPdf(blocks);
}
