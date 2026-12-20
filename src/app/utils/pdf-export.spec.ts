import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DOCUMENT_DEFINITIONS } from '../models/document-catalog';
import { NdaDetails } from '../models/nda';
import { buildDocumentMarkdown, createSampleDocumentValue } from './document-builder';
import { buildNdaMarkdown } from './nda-builder';
import { buildNdaPdf } from './pdf-export';

/** Extracts the drawn text from every Flate-compressed content stream in a jsPDF file. */
function extractPdfText(pdf: ArrayBuffer): string {
  const raw = Buffer.from(pdf).toString('latin1');
  let text = '';
  let index = 0;
  while (true) {
    const start = raw.indexOf('stream', index);
    if (start < 0) {
      break;
    }
    let offset = start + 'stream'.length;
    if (raw[offset] === '\r') offset++;
    if (raw[offset] === '\n') offset++;
    const end = raw.indexOf('endstream', offset);
    if (end < 0) {
      break;
    }
    try {
      const content = inflateSync(Buffer.from(raw.slice(offset, end), 'latin1')).toString('latin1');
      for (const match of content.matchAll(/\((?:\\.|[^\\)])*\) Tj/g)) {
        text += match[0].slice(1, -4).replace(/\\([()\\])/g, '$1');
      }
    } catch {
      // Non-text streams (fonts, images) are not Flate-compressed page content.
    }
    index = end + 'endstream'.length;
  }
  return text;
}

const coverTemplate = readFileSync(resolve(process.cwd(), 'templates/mutual-nda-cover-page.md'), 'utf8');
const termsTemplate = readFileSync(resolve(process.cwd(), 'templates/mutual-nda.md'), 'utf8');

const details: NdaDetails = {
  purpose: 'Evaluating whether to enter into a business relationship with the other party.',
  effectiveDate: '2026-12-19',
  mndaTermType: 'expires',
  mndaTermYears: 1,
  confidentialityTermType: 'years',
  confidentialityYears: 1,
  governingLaw: 'Delaware',
  jurisdiction: 'New Castle, DE',
  modifications: 'None',
  party1: {
    signature: 'Jane Doe',
    printName: 'Jane Doe',
    title: 'CEO',
    company: 'Acme Corp',
    noticeAddress: 'jane@acme.example',
    date: '2026-12-19',
  },
  party2: {
    signature: 'John Smith',
    printName: 'John Smith',
    title: 'COO',
    company: 'Globex Inc',
    noticeAddress: 'legal@globex.example',
    date: '2026-12-19',
  },
};

describe('buildNdaPdf', () => {
  it('generates a multi-page PDF from the real Mutual NDA templates', () => {
    const doc = buildNdaMarkdown(coverTemplate, termsTemplate, details);
    expect(doc.cover).not.toContain('[Fill in state]');
    expect(doc.combined).not.toContain('coverpage_link');

    const pdf = buildNdaPdf(doc.combined);
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    const output = pdf.output('arraybuffer');
    expect(output.byteLength).toBeGreaterThan(5000);
    const header = String.fromCharCode(...new Uint8Array(output.slice(0, 5)));
    expect(header).toBe('%PDF-');
  });

  it('uses the same serif font family as the document preview', () => {
    const doc = buildNdaMarkdown(coverTemplate, termsTemplate, details);
    const pdfText = buildNdaPdf(doc.combined).output();
    // Times is jsPDF's built-in serif font, matching the preview's Georgia fallback.
    expect(pdfText).toContain('/BaseFont /Times-Roman');
    expect(pdfText).toContain('/BaseFont /Times-Bold');
  });
});

describe('buildNdaPdf for catalogued document types', () => {
  const nonNdaDefinitions = DOCUMENT_DEFINITIONS.filter((definition) => definition.kind !== 'nda');

  it.each(nonNdaDefinitions.map((definition) => [definition.id, definition] as const))(
    'renders the standard terms for %s, not just the cover page',
    (_id, definition) => {
      const template = readFileSync(
        resolve(process.cwd(), 'templates', definition.catalogFilenames[0]),
        'utf8',
      );
      const markdown = buildDocumentMarkdown(
        definition,
        template,
        createSampleDocumentValue(definition),
      ).combined;
      const pdf = buildNdaPdf(markdown, definition.title);
      const text = extractPdfText(pdf.output('arraybuffer'));

      // The terms are rendered as nested ordered lists; each top-level section
      // heading must be followed by its clause body text.
      expect(text).toContain('1.');
      expect(text).toContain('2.');
      expect(text.length).toBeGreaterThan(markdown.length * 0.5);
      // Inline HTML spans must never leak into the PDF as literal markup.
      expect(text).not.toContain('<span');
      expect(text).not.toContain('</span>');
      // The final definitions section is only reachable when every nested
      // clause list along the way is rendered.
      expect(text).toContain('Definitions');
    },
  );

  it('keeps spaces when drawing multi-word headings', () => {
    const definition = nonNdaDefinitions.find(
      (candidate) => candidate.id === 'professional-services-agreement',
    )!;
    const template = readFileSync(
      resolve(process.cwd(), 'templates', definition.catalogFilenames[0]),
      'utf8',
    );
    const markdown = buildDocumentMarkdown(
      definition,
      template,
      createSampleDocumentValue(definition),
    ).combined;
    const text = extractPdfText(buildNdaPdf(markdown, definition.title).output('arraybuffer'));
    // Headings are drawn in uppercase as a single run per line so the viewer
    // lays out word spacing with real font metrics.
    expect(text).toContain('STATEMENT OF WORK');
    expect(text).not.toContain('STATEMENTOF');
  });

  it('strips characters the built-in fonts cannot encode instead of emitting garbage', () => {
    const definition = nonNdaDefinitions.find(
      (candidate) => candidate.id === 'data-processing-agreement',
    )!;
    const template = readFileSync(
      resolve(process.cwd(), 'templates', definition.catalogFilenames[0]),
      'utf8',
    );
    const markdown = buildDocumentMarkdown(
      definition,
      template,
      createSampleDocumentValue(definition),
    ).combined;
    const output = buildNdaPdf(markdown, definition.title).output('arraybuffer');
    const text = extractPdfText(output);
    // The DPA template contains an invisible LEFT-TO-RIGHT MARK inside this
    // sentence; it must not break the run or leak into the PDF.
    expect(text).toContain(
      'Section 19 of the UK Addendum; to the extent ICO issues a revised Approved Addendum',
    );
    expect(text).not.toContain('\u0000');
    expect(text).not.toContain('\u200e');
  });

  it('renders nested clause sub-paragraphs and code blocks in the DPA', () => {
    const definition = nonNdaDefinitions.find((candidate) => candidate.id === 'data-processing-agreement')!;
    const template = readFileSync(
      resolve(process.cwd(), 'templates', definition.catalogFilenames[0]),
      'utf8',
    );
    const markdown = buildDocumentMarkdown(
      definition,
      template,
      createSampleDocumentValue(definition),
    ).combined;
    const text = extractPdfText(buildNdaPdf(markdown, definition.title).output('arraybuffer'));
    expect(text).toContain('The optional docking clause in Clause 7 does not apply');
    expect(text).toContain('Module Two (Controller to Processor)');
  });
});
