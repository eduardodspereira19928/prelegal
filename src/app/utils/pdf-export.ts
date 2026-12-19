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
      runs.push({ text: decodeEntities(token.text), style });
    } else if (token.type === 'br') {
      runs.push({ text: '\n', style });
    } else if (token.type === 'del') {
      runs.push(...plainText((token as Tokens.Del).tokens, style));
    } else if ('tokens' in token && Array.isArray(token.tokens)) {
      runs.push(...plainText(token.tokens, style));
    } else if ('text' in token && typeof token.text === 'string') {
      runs.push({ text: decodeEntities(token.text), style });
    }
  }
  return runs;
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
    const paragraphs = run.text.split('\n');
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
    for (const piece of line) {
      doc.setFont('helvetica', piece.style);
      const isLink = !!piece.link;
      if (isLink) {
        doc.setTextColor(30, 64, 175);
      } else {
        doc.setTextColor(17, 24, 39);
      }
      doc.text(piece.text, x, ctx.y, { baseline: 'top' });
      const pieceWidth = doc.getTextWidth(piece.text);
      if (isLink) {
        doc.setDrawColor(30, 64, 175);
        doc.setLineWidth(0.4);
        doc.line(x, ctx.y + options.fontSize * 0.95, x + pieceWidth, ctx.y + options.fontSize * 0.95);
      }
      x += pieceWidth;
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
        doc.setFont('helvetica', chunk.style);
        const spaceWidth = doc.getTextWidth(chunk.text);
        if (lineWidth + spaceWidth <= width) {
          line.push({ text: chunk.text, style: chunk.style, width: spaceWidth });
          lineWidth += spaceWidth;
        }
      }
      continue;
    }
    doc.setFont('helvetica', chunk.style);
    const chunkWidth = doc.getTextWidth(chunk.text);
    if (line.length > 0 && lineWidth + chunkWidth > width) {
      flush();
    }
    if (chunkWidth > width) {
      // Break an overly long word character by character.
      let current = '';
      for (const char of chunk.text) {
        doc.setFont('helvetica', chunk.style);
        if (current && doc.getTextWidth(current + char) > width) {
          line.push({ text: current, style: chunk.style, link: chunk.link, width: doc.getTextWidth(current) });
          lineWidth += doc.getTextWidth(current);
          flush();
          current = char;
        } else {
          current += char;
        }
      }
      if (current) {
        doc.setFont('helvetica', chunk.style);
        const currentWidth = doc.getTextWidth(current);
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
  const labelWidth = columnCount === 3 ? ctx.maxWidth * 0.28 : ctx.maxWidth / columnCount;
  const valueWidth =
    columnCount > 1 ? (ctx.maxWidth - labelWidth) / (columnCount - 1) : labelWidth;
  const widths = token.header.map((_, index) => (index === 0 ? labelWidth : valueWidth));

  interface RowLayout {
    cells: string[][];
    style: FontStyle;
    height: number;
    fill?: [number, number, number];
  }

  const layoutRow = (
    cells: Tokens.TableCell[],
    style: FontStyle,
    fill?: [number, number, number],
  ): RowLayout => {
    doc.setFontSize(9.5);
    const cellLines = cells.map((cell, index) => {
      const text = plainText(cell.tokens, style)
        .map((run) => run.text)
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      doc.setFont('helvetica', style);
      return doc.splitTextToSize(text, widths[index] - 12) as string[];
    });
    const maxLines = Math.max(1, ...cellLines.map((lines) => lines.length));
    return { cells: cellLines, style, height: maxLines * 12 + 10, fill };
  };

  const rows: RowLayout[] = [
    layoutRow(token.header, 'bold', [243, 244, 246]),
    ...token.rows.map((row) => layoutRow(row, 'normal')),
  ];

  // Keep the whole table on one page when it fits on a single page.
  const totalHeight = rows.reduce((sum, row) => sum + row.height, 0);
  if (totalHeight <= ctx.pageHeight - PAGE_MARGIN_TOP - PAGE_MARGIN_BOTTOM) {
    ensureSpace(ctx, totalHeight + 10);
  }

  const drawRow = (row: RowLayout) => {
    ensureSpace(ctx, row.height);
    if (row.fill) {
      doc.setFillColor(...row.fill);
      doc.rect(ctx.marginX, ctx.y, ctx.maxWidth, row.height, 'F');
    }
    let x = ctx.marginX;
    doc.setDrawColor(209, 213, 219);
    doc.setLineWidth(0.5);
    row.cells.forEach((lines, index) => {
      const cellWidth = widths[index];
      // Border each cell individually so vertical lines separate the columns.
      doc.rect(x, ctx.y, cellWidth, row.height);
      doc.setFont('helvetica', row.style);
      doc.setTextColor(17, 24, 39);
      const align = index === 0 && columnCount === 3 ? 'left' : 'center';
      lines.forEach((line, lineIndex) => {
        const textX = align === 'left' ? x + 6 : x + cellWidth / 2;
        doc.text(line, textX, ctx.y + 6 + lineIndex * 12, {
          baseline: 'top',
          align: align === 'left' ? 'left' : 'center',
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
        writeRuns(ctx, plainText(heading.tokens, 'bold'), {
          fontSize,
          lineHeight: fontSize * 1.35,
          indent,
        });
        ctx.y += heading.depth === 1 ? 6 : 2;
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
      case 'list': {
        const list = token as Tokens.List;
        const taskItem = (item: Tokens.ListItem) => {
          const candidate = item as Tokens.ListItem & { task?: boolean; checked?: boolean };
          return candidate.task === true;
        };
        list.items.forEach((item, index) => {
          let listIndent = indent;
          if (taskItem(item)) {
            // Align checkboxes with the checkbox glyph of non-task bullet lists.
            listIndent = indent + 1.5;
          }
          const itemRuns = plainText(item.tokens, 'normal');
          const bulletWidth = 24;
          ensureSpace(ctx, 13.5);
          if (taskItem(item)) {
            const checked = !!(item as Tokens.ListItem & { checked?: boolean }).checked;
            drawCheckbox(ctx, ctx.marginX + listIndent, ctx.y + 2, checked);
          } else {
            const bullet = list.ordered
              ? `${(typeof list.start === 'number' ? list.start : 1) + index}.`
              : '•';
            doc.setFont('helvetica', list.ordered ? 'normal' : 'bold');
            doc.setFontSize(10);
            doc.setTextColor(17, 24, 39);
            doc.text(bullet, ctx.marginX + listIndent, ctx.y, { baseline: 'top' });
          }
          writeRuns(ctx, itemRuns, {
            fontSize: 10,
            lineHeight: 13.5,
            indent: listIndent + bulletWidth,
          });
          ctx.y += 3;
        });
        ctx.y += 6;
        break;
      }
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
          writeRuns(ctx, [{ text: decodeEntities(text.text), style: 'normal' }], {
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
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(
      `${title} — Page ${page} of ${pageCount}`,
      ctx.pageWidth / 2,
      ctx.pageHeight - 28,
      { align: 'center' },
    );
  }
  return doc;
}
