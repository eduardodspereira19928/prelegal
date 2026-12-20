import { jsPDF } from 'jspdf';
import { Marked, Token, Tokens } from 'marked';
import { decodeEntities } from './nda-builder';

const marked = new Marked({ gfm: true, breaks: false });

type FontStyle = 'normal' | 'bold' | 'italic' | 'bolditalic';

interface TextRun {
  text: string;
  style: FontStyle;
  link?: string;
}

interface PdfContext {
  doc: jsPDF;
  pageWidth: number;
  pageHeight: number;
  marginX: number;
  marginBottom: number;
  y: number;
  maxWidth: number;
}

const PAGE_MARGIN_X = 56;
const PAGE_MARGIN_TOP = 56;
const PAGE_MARGIN_BOTTOM = 56;

// Matches the serif font stack used by the on-screen document preview.
const PDF_FONT = 'times';
const INK: [number, number, number] = [17, 24, 39];
const LINK_COLOR: [number, number, number] = [30, 64, 175];
const TABLE_BORDER: [number, number, number] = [209, 213, 219];
const TABLE_HEADER_FILL: [number, number, number] = [243, 244, 246];
const TABLE_LABEL_FILL: [number, number, number] = [249, 250, 251];

function plainText(tokens: Token[] | undefined, style: FontStyle = 'normal'): TextRun[] {
  if (!tokens) {
    return [];
  }
  const runs: TextRun[] = [];
  for (const token of tokens) {
    if (token.type === 'strong') {
      const strong = token as Tokens.Strong;
      runs.push(...plainText(strong.tokens, style === 'italic' ? 'bolditalic' : 'bold'));
    } else if (token.type === 'em') {
      const em = token as Tokens.Em;
      runs.push(...plainText(em.tokens, style === 'bold' ? 'bolditalic' : 'italic'));
    } else if (token.type === 'link') {
      const link = token as Tokens.Link;
      const children = plainText(link.tokens, style);
      const label = children.map((run) => run.text).join('');
      runs.push(
        ...(label && label !== link.href
          ? children
          : [{ text: link.href, style, link: link.href }]),
      );
    } else if (token.type === 'escape' || token.type === 'text' || token.type === 'codespan') {
      // Soft line breaks collapse to whitespace in HTML, as in the preview.
      runs.push({ text: decodeEntities(token.text).replace(/\r?\n/g, ' '), style });
    } else if (token.type === 'br') {
      runs.push({ text: '\n', style });
    } else if (token.type === 'html') {
      // Inline HTML spans (e.g. <span class="header_2">) render as their text
      // content in the preview; keep only that text in the PDF.
      const html = token as Tokens.HTML;
      const text = decodeEntities(
        html.text.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''),
      );
      if (text) {
        runs.push({ text, style });
      }
    } else if (token.type === 'del') {
      runs.push(...plainText((token as Tokens.Del).tokens, style));
    } else if ('tokens' in token && Array.isArray(token.tokens)) {
      runs.push(...plainText(token.tokens, style));
    } else if ('text' in token && typeof token.text === 'string') {
      runs.push({ text: decodeEntities(token.text).replace(/\r?\n/g, ' '), style });
    }
  }
  return runs;
}

// Invisible format characters (bidi controls, zero-width spaces, soft hyphens,
// BOM) that jsPDF's built-in WinAnsi fonts cannot encode; leaving them in makes
// jsPDF emit NUL-separated UTF-16 garbage and drop part of the run.
const FORMAT_CHARS = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;

function sanitizeText(text: string): string {
  return text.replace(FORMAT_CHARS, '');
}

/**
 * Measures text using the current font and font size without kerning.
 * jsPDF's getTextWidth applies kerning adjustments that are never written to
 * the PDF (text is emitted as plain Tj strings), so it under-measures runs and
 * places following text on top of the previous run.
 */
function measureWidth(doc: jsPDF, text: string): number {
  return (
    (doc.getStringUnitWidth(text, { doKerning: false }) * doc.getFontSize()) /
    doc.internal.scaleFactor
  );
}

function ensureSpace(ctx: PdfContext, needed: number): void {
  if (ctx.y + needed > ctx.pageHeight - PAGE_MARGIN_BOTTOM) {
    ctx.doc.addPage();
    ctx.y = PAGE_MARGIN_TOP;
  }
}

function writeRuns(
  ctx: PdfContext,
  runs: TextRun[],
  options: { fontSize: number; lineHeight: number; indent?: number; align?: 'left' | 'center' },
): void {
  const { doc } = ctx;
  const indent = options.indent ?? 0;
  const width = ctx.maxWidth - indent;
  const lineHeight = options.lineHeight;
  doc.setFontSize(options.fontSize);

  // Split runs into word chunks so wrapping works across styles.
  interface Chunk {
    text: string;
    style: FontStyle;
    link?: string;
    newline: boolean;
  }
  const chunks: Chunk[] = [];
  for (const run of runs) {
    const cleaned = sanitizeText(run.text);
    if (cleaned.length === 0 && run.text.length > 0) {
      continue;
    }
    const paragraphs = cleaned.split('\n');
    paragraphs.forEach((paragraph, index) => {
      if (index > 0) {
        chunks.push({ text: '', style: run.style, newline: true });
      }
      const parts = paragraph.split(/(\s+)/);
      for (const part of parts) {
        if (part.length > 0) {
          chunks.push({ text: part, style: run.style, link: run.link, newline: false });
        }
      }
    });
  }

  let line: Array<{ text: string; style: FontStyle; link?: string; width: number }> = [];
  let lineWidth = 0;

  const flush = () => {
    // Trim trailing whitespace on the line.
    while (line.length > 0 && line[line.length - 1].text.trim().length === 0) {
      lineWidth -= line[line.length - 1].width;
      line.pop();
    }
    if (line.length === 0) {
      lineWidth = 0;
      return;
    }
    ensureSpace(ctx, lineHeight);
    let x = ctx.marginX + indent;
    if (options.align === 'center') {
      x = ctx.marginX + indent + (width - lineWidth) / 2;
    }
    // Merge adjacent pieces that share the same style and link so a run of
    // words is drawn as a single Tj string; the PDF viewer then lays out the
    // spacing with the real font metrics.
    const groups: Array<{ text: string; style: FontStyle; link?: string }> = [];
    for (const piece of line) {
      const last = groups[groups.length - 1];
      if (last && last.style === piece.style && last.link === piece.link) {
        last.text += piece.text;
      } else {
        groups.push({ text: piece.text, style: piece.style, link: piece.link });
      }
    }
    for (const group of groups) {
      doc.setFont(PDF_FONT, group.style);
      const isLink = !!group.link;
      if (isLink) {
        doc.setTextColor(...LINK_COLOR);
      } else {
        doc.setTextColor(...INK);
      }
      doc.text(group.text, x, ctx.y, { baseline: 'top' });
      const groupWidth = measureWidth(doc, group.text);
      if (isLink) {
        doc.setDrawColor(...LINK_COLOR);
        doc.setLineWidth(0.4);
        doc.line(x, ctx.y + options.fontSize * 0.95, x + groupWidth, ctx.y + options.fontSize * 0.95);
      }
      x += groupWidth;
    }
    ctx.y += lineHeight;
    line = [];
    lineWidth = 0;
  };

  for (const chunk of chunks) {
    if (chunk.newline) {
      flush();
      continue;
    }
    if (chunk.text.trim().length === 0) {
      if (line.length > 0) {
        doc.setFont(PDF_FONT, chunk.style);
        const spaceWidth = measureWidth(doc, chunk.text);
        if (lineWidth + spaceWidth <= width) {
          line.push({ text: chunk.text, style: chunk.style, width: spaceWidth });
          lineWidth += spaceWidth;
        }
      }
      continue;
    }
    doc.setFont(PDF_FONT, chunk.style);
    const chunkWidth = measureWidth(doc, chunk.text);
    if (line.length > 0 && lineWidth + chunkWidth > width) {
      flush();
    }
    if (chunkWidth > width) {
      // Break an overly long word character by character.
      let current = '';
      for (const char of chunk.text) {
        doc.setFont(PDF_FONT, chunk.style);
        if (current && measureWidth(doc, current + char) > width) {
          line.push({ text: current, style: chunk.style, link: chunk.link, width: measureWidth(doc, current) });
          lineWidth += measureWidth(doc, current);
          flush();
          current = char;
        } else {
          current += char;
        }
      }
      if (current) {
        doc.setFont(PDF_FONT, chunk.style);
        const currentWidth = measureWidth(doc, current);
        line.push({ text: current, style: chunk.style, link: chunk.link, width: currentWidth });
        lineWidth += currentWidth;
      }
    } else {
      line.push({ text: chunk.text, style: chunk.style, link: chunk.link, width: chunkWidth });
      lineWidth += chunkWidth;
    }
  }
  flush();
}

function renderTable(ctx: PdfContext, token: Tokens.Table): void {
  const { doc } = ctx;
  const columnCount = token.header.length;
  // The preview gives the first (label) column a fixed 28% width.
  const labelWidth = columnCount > 1 ? ctx.maxWidth * 0.28 : ctx.maxWidth;
  const valueWidth =
    columnCount > 1 ? (ctx.maxWidth - labelWidth) / (columnCount - 1) : labelWidth;
  const widths = token.header.map((_, index) => (index === 0 ? labelWidth : valueWidth));

  interface CellLayout {
    lines: string[];
    style: FontStyle;
    align: 'left' | 'center';
    fill: [number, number, number];
  }

  interface RowLayout {
    cells: CellLayout[];
    height: number;
  }

  const layoutRow = (
    cells: Tokens.TableCell[],
    options: { header: boolean },
  ): RowLayout => {
    doc.setFontSize(9.5);
    const cellLayouts: CellLayout[] = cells.map((cell, index) => {
      // Header cells are bold; in body rows only the first (label) column is.
      const style: FontStyle = options.header || index === 0 ? 'bold' : 'normal';
      const text = sanitizeText(
        plainText(cell.tokens, style)
          .map((run) => run.text)
          .join(''),
      )
        .replace(/\s+/g, ' ')
        .trim();
      doc.setFont(PDF_FONT, style);
      const fill = options.header
        ? TABLE_HEADER_FILL
        : index === 0
          ? TABLE_LABEL_FILL
          : ([255, 255, 255] as [number, number, number]);
      return {
        lines: doc.splitTextToSize(text, widths[index] - 12) as string[],
        style,
        align: options.header ? 'center' : index === 0 ? 'left' : 'center',
        fill,
      };
    });
    const maxLines = Math.max(1, ...cellLayouts.map((cell) => cell.lines.length));
    return { cells: cellLayouts, height: maxLines * 12 + 10 };
  };

  const rows: RowLayout[] = [
    layoutRow(token.header, { header: true }),
    ...token.rows.map((row) => layoutRow(row, { header: false })),
  ];

  // Keep the whole table on one page when it fits on a single page.
  const totalHeight = rows.reduce((sum, row) => sum + row.height, 0);
  if (totalHeight <= ctx.pageHeight - PAGE_MARGIN_TOP - PAGE_MARGIN_BOTTOM) {
    ensureSpace(ctx, totalHeight + 10);
  }

  const drawRow = (row: RowLayout) => {
    ensureSpace(ctx, row.height);
    doc.setDrawColor(...TABLE_BORDER);
    doc.setLineWidth(0.5);
    let x = ctx.marginX;
    row.cells.forEach((cell, index) => {
      const cellWidth = widths[index];
      // Fill and border each cell individually so the label column keeps its
      // tint and vertical lines separate the columns.
      doc.setFillColor(...cell.fill);
      doc.rect(x, ctx.y, cellWidth, row.height, 'FD');
      doc.setFont(PDF_FONT, cell.style);
      doc.setTextColor(...INK);
      cell.lines.forEach((line, lineIndex) => {
        const textX = cell.align === 'left' ? x + 6 : x + cellWidth / 2;
        doc.text(line, textX, ctx.y + 6 + lineIndex * 12, {
          baseline: 'top',
          align: cell.align,
        });
      });
      x += cellWidth;
    });
    ctx.y += row.height;
  };

  for (const row of rows) {
    drawRow(row);
  }
  ctx.y += 10;
}

function drawCheckbox(ctx: PdfContext, x: number, y: number, checked: boolean): void {
  const { doc } = ctx;
  const size = 8;
  doc.setDrawColor(55, 65, 81);
  doc.setLineWidth(0.7);
  doc.rect(x, y, size, size);
  if (checked) {
    doc.setLineWidth(1.1);
    doc.line(x + 1.6, y + 4.2, x + 3.4, y + 6.3);
    doc.line(x + 3.4, y + 6.3, x + 6.6, y + 1.6);
  }
}

function listBlockRuns(token: Token): TextRun[] {
  if (token.type === 'text') {
    const text = token as Tokens.Text;
    return text.tokens
      ? plainText(text.tokens)
      : [{ text: decodeEntities(text.text).replace(/\r?\n/g, ' '), style: 'normal' }];
  }
  if (token.type === 'paragraph') {
    return plainText((token as Tokens.Paragraph).tokens);
  }
  if (token.type === 'html') {
    const html = token as Tokens.HTML;
    const text = decodeEntities(html.text.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).trim();
    return text ? [{ text, style: 'normal' }] : [];
  }
  if ('tokens' in token && Array.isArray(token.tokens)) {
    return plainText(token.tokens);
  }
  if ('text' in token && typeof token.text === 'string') {
    return [{ text: decodeEntities(token.text), style: 'normal' }];
  }
  return [];
}

function renderList(ctx: PdfContext, list: Tokens.List, indent: number): void {
  const { doc } = ctx;
  const bulletWidth = 24;
  const start = typeof list.start === 'number' ? list.start : 1;

  list.items.forEach((item, index) => {
    const candidate = item as Tokens.ListItem & { task?: boolean; checked?: boolean };
    const isTask = candidate.task === true;
    // Align checkboxes with the checkbox glyph of non-task bullet lists.
    const itemIndent = indent + (isTask ? 1.5 : 0);
    const contentIndent = itemIndent + bulletWidth;

    ensureSpace(ctx, 13.5);
    if (isTask) {
      drawCheckbox(ctx, ctx.marginX + itemIndent, ctx.y + 2, !!candidate.checked);
    } else {
      const marker = list.ordered ? `${start + index}.` : '•';
      doc.setFont(PDF_FONT, list.ordered ? 'normal' : 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...INK);
      doc.text(marker, ctx.marginX + itemIndent, ctx.y, { baseline: 'top' });
    }

    let hasContent = false;
    for (const child of item.tokens) {
      if (child.type === 'checkbox' || child.type === 'space') {
        continue;
      }
      if (child.type === 'list') {
        // Common Paper terms nest their clause bodies in a sub-list under
        // each section heading item.
        ctx.y += 2;
        renderList(ctx, child as Tokens.List, contentIndent);
        hasContent = true;
        continue;
      }
      if (child.type === 'paragraph' || child.type === 'text' || child.type === 'html') {
        if (hasContent) {
          ctx.y += 4;
        }
        writeRuns(ctx, listBlockRuns(child), { fontSize: 10, lineHeight: 13.5, indent: contentIndent });
        hasContent = true;
        continue;
      }
      if (hasContent) {
        ctx.y += 4;
      }
      renderTokens(ctx, [child], contentIndent);
      hasContent = true;
    }
    ctx.y += 3;
  });
  ctx.y += 6;
}

function renderTokens(ctx: PdfContext, tokens: Token[], indent = 0): void {
  const { doc } = ctx;
  for (const token of tokens) {
    switch (token.type) {
      case 'space':
        ctx.y += 6;
        break;
      case 'heading': {
        const heading = token as Tokens.Heading;
        const fontSize = heading.depth === 1 ? 18 : heading.depth === 2 ? 14 : 12;
        ensureSpace(ctx, fontSize * 1.5);
        ctx.y += heading.depth === 1 ? 4 : 8;
        const runs = plainText(heading.tokens, 'bold');
        // The preview renders h1/h2 in uppercase via CSS text-transform.
        if (heading.depth <= 2) {
          for (const run of runs) {
            run.text = run.text.toUpperCase();
          }
        }
        writeRuns(ctx, runs, {
          fontSize,
          lineHeight: fontSize * 1.35,
          indent,
          align: heading.depth === 1 ? 'center' : 'left',
        });
        if (heading.depth === 1) {
          // Mirror the preview's bottom rule under the document title.
          ctx.y += 2;
          doc.setDrawColor(...INK);
          doc.setLineWidth(1.5);
          doc.line(ctx.marginX, ctx.y, ctx.marginX + ctx.maxWidth, ctx.y);
          ctx.y += 10;
        } else {
          ctx.y += 2;
        }
        break;
      }
      case 'paragraph': {
        const paragraph = token as Tokens.Paragraph;
        const runs = plainText(paragraph.tokens);
        const isSignatureAttribution =
          runs.length === 2 && runs[0].link && runs[1].text.trim().length > 0;
        writeRuns(ctx, runs, { fontSize: 10, lineHeight: 13.5, indent });
        ctx.y += isSignatureAttribution ? 4 : 9;
        break;
      }
      case 'list':
        renderList(ctx, token as Tokens.List, indent);
        break;
      case 'table':
        renderTable(ctx, token as Tokens.Table);
        break;
      case 'hr':
        ensureSpace(ctx, 16);
        ctx.y += 6;
        doc.setDrawColor(209, 213, 219);
        doc.setLineWidth(0.5);
        doc.line(ctx.marginX, ctx.y, ctx.marginX + ctx.maxWidth, ctx.y);
        ctx.y += 14;
        break;
      case 'blockquote': {
        const quote = token as Tokens.Blockquote;
        renderTokens(ctx, quote.tokens, indent + 16);
        break;
      }
      case 'code': {
        const code = token as Tokens.Code;
        writeRuns(ctx, [{ text: code.text, style: 'normal' }], {
          fontSize: 9,
          lineHeight: 12,
          indent,
        });
        ctx.y += 8;
        break;
      }
      case 'html': {
        const html = token as Tokens.HTML;
        const text = html.text.replace(/<[^>]+>/g, '').trim();
        if (text) {
          writeRuns(ctx, [{ text: decodeEntities(text), style: 'normal' }], {
            fontSize: 10,
            lineHeight: 13.5,
            indent,
          });
          ctx.y += 8;
        }
        break;
      }
      case 'text': {
        const text = token as Tokens.Text;
        if (text.tokens) {
          writeRuns(ctx, plainText(text.tokens), { fontSize: 10, lineHeight: 13.5, indent });
        } else {
          writeRuns(ctx, [{ text: decodeEntities(text.text).replace(/\r?\n/g, ' '), style: 'normal' }], {
            fontSize: 10,
            lineHeight: 13.5,
            indent,
          });
        }
        ctx.y += 8;
        break;
      }
      default:
        break;
    }
  }
}

/** Renders the provided markdown documents into a single downloadable PDF. */
export function buildNdaPdf(markdown: string, title = 'Mutual Non-Disclosure Agreement'): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  const ctx: PdfContext = {
    doc,
    pageWidth: doc.internal.pageSize.getWidth(),
    pageHeight: doc.internal.pageSize.getHeight(),
    marginX: PAGE_MARGIN_X,
    marginBottom: PAGE_MARGIN_BOTTOM,
    y: PAGE_MARGIN_TOP,
    maxWidth: doc.internal.pageSize.getWidth() - PAGE_MARGIN_X * 2,
  };

  doc.setProperties({ title, creator: 'PreLegal' });

  const tokens = marked.lexer(markdown);
  renderTokens(ctx, tokens);

  // Footer with page numbers.
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page);
    doc.setFont(PDF_FONT, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(
      `${sanitizeText(title)} — Page ${page} of ${pageCount}`,
      ctx.pageWidth / 2,
      ctx.pageHeight - 28,
      { align: 'center' },
    );
  }
  return doc;
}
