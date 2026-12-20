import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NdaDetails } from '../models/nda';
import { buildNdaMarkdown } from './nda-builder';
import { buildNdaPdf } from './pdf-export';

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
