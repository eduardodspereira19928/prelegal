import { describe, expect, it } from 'vitest';
import { NdaDetails } from '../models/nda';
import {
  buildNdaMarkdown,
  escapeInline,
  escapeMarkdown,
  formatLongDate,
} from './nda-builder';

const COVER = `# Mutual Non-Disclosure Agreement

### Purpose

<label>How Confidential Information may be used</label>

[Evaluating whether to enter into a business relationship with the other party.]

### Effective Date

[Today’s date]

### MNDA Term

<label>The length of this MNDA</label>

- [x]     Expires [1 year(s)] from Effective Date.
- [ ]     Continues until terminated in accordance with the terms of the MNDA.

### Term of Confidentiality

<label>How long Confidential Information is protected</label>

- [x]     [1 year(s)] from Effective Date, but in the case of trade secrets until Confidential Information is no longer considered a trade secret under applicable laws.
- [ ]     In perpetuity.

### Governing Law & Jurisdiction

Governing Law: [Fill in state]

Jurisdiction: [Fill in city or county and state, i.e. “courts located in New Castle, DE”]

### MNDA Modifications

List any modifications to the MNDA

By signing this Cover Page, each party agrees to enter into this MNDA as of the Effective Date.

| | PARTY 1 | PARTY 2 |
| :--- | :----: | :----: |
| Signature | | |
| Print Name | | |
| Title | | |
| Company | | |
| Notice Address <label>Use either email or postal address</label> | | |
| Date | | |
`;

const TERMS = `# Standard Terms

1. **Introduction**. Information in connection with the <span class="coverpage_link">Purpose</span> and the <span class="coverpage_link">Effective Date</span>.

5. **Term and Termination**. Commences on the <span class="coverpage_link">Effective Date</span> and expires at the end of the <span class="coverpage_link">MNDA Term</span>. Survives for the <span class="coverpage_link">Term of Confidentiality</span>.

9. **Governing Law and Jurisdiction**. Laws of the State of <span class="coverpage_link">Governing Law</span>. Courts located in <span class="coverpage_link">Jurisdiction</span>.
`;

function sampleDetails(overrides: Partial<NdaDetails> = {}): NdaDetails {
  return {
    purpose: 'Evaluating a partnership.',
    effectiveDate: '2026-12-19',
    mndaTermType: 'expires',
    mndaTermYears: 2,
    confidentialityTermType: 'years',
    confidentialityYears: 3,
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
      signature: '',
      printName: 'John Smith',
      title: 'COO',
      company: 'Globex Inc',
      noticeAddress: 'legal@globex.example',
      date: '2026-12-20',
    },
    ...overrides,
  };
}

describe('nda-builder', () => {
  it('fills the cover page placeholders with the user details', () => {
    const { cover } = buildNdaMarkdown(COVER, TERMS, sampleDetails());

    expect(cover).toContain('Evaluating a partnership.');
    expect(cover).toContain('December 19, 2026');
    expect(cover).toContain('- [x]     Expires 2 year(s) from Effective Date.');
    expect(cover).toContain('- [ ]     Continues until terminated in accordance with the terms of the MNDA.');
    expect(cover).toContain('- [x]     3 year(s) from Effective Date');
    expect(cover).toContain('- [ ]     In perpetuity.');
    expect(cover).toContain('Governing Law: Delaware');
    expect(cover).toContain('Jurisdiction: New Castle, DE');
    expect(cover).not.toContain('<label>');
    expect(cover).not.toContain('[Fill in state]');
    expect(cover).not.toContain('[Today’s date]');
    expect(cover).not.toContain('[Evaluating whether');
  });

  it('marks alternate checkbox options when selected', () => {
    const { cover } = buildNdaMarkdown(
      COVER,
      TERMS,
      sampleDetails({ mndaTermType: 'untilTerminated', confidentialityTermType: 'perpetuity' }),
    );

    expect(cover).toContain('- [ ]     Expires 2 year(s) from Effective Date.');
    expect(cover).toContain('- [x]     Continues until terminated');
    expect(cover).toContain('- [ ]     3 year(s) from Effective Date');
    expect(cover).toContain('- [x]     In perpetuity.');
  });

  it('fills the party table and falls back to the print name for the signature', () => {
    const { cover } = buildNdaMarkdown(COVER, TERMS, sampleDetails());
    const table = cover.slice(cover.indexOf('| | PARTY 1 | PARTY 2 |'));

    expect(table).toContain('| Signature | Jane Doe | John Smith |');
    expect(table).toContain('| Print Name | Jane Doe | John Smith |');
    expect(table).toContain('| Title | CEO | COO |');
    expect(table).toContain('| Company | Acme Corp | Globex Inc |');
    expect(table).toContain('| Notice Address | jane@acme.example | legal@globex.example |');
    expect(table).toContain('| Date | December 19, 2026 | December 20, 2026 |');
  });

  it('fills the standard terms cover page links', () => {
    const { terms } = buildNdaMarkdown(COVER, TERMS, sampleDetails());

    expect(terms).not.toContain('coverpage_link');
    expect(terms).toContain('Information in connection with the Evaluating a partnership.');
    expect(terms).toContain(
      'expires at the end of the 2 year(s) following the Effective Date.',
    );
    expect(terms).toContain('Survives for the 3 year(s) following the Effective Date.');
    expect(terms).toContain('Laws of the State of Delaware.');
    expect(terms).toContain('Courts located in New Castle, DE.');
  });

  it('uses the alternate term wording for standard terms', () => {
    const { terms } = buildNdaMarkdown(
      COVER,
      TERMS,
      sampleDetails({ mndaTermType: 'untilTerminated', confidentialityTermType: 'perpetuity' }),
    );

    expect(terms).toContain(
      'expires at the end of the period ending when this MNDA is terminated in accordance with its terms.',
    );
    expect(terms).toContain('Survives for the in perpetuity.');
  });

  it('escapes special markdown characters from user input', () => {
    const { cover } = buildNdaMarkdown(
      COVER,
      TERMS,
      sampleDetails({
        purpose: 'Use *confidential* <b>stuff</b> | [link](x)',
        modifications: 'Line one\nLine two',
      }),
    );

    expect(cover).toContain('Use \\*confidential\\* &lt;b&gt;stuff&lt;/b&gt; \\| \\[link\\](x)');
    expect(cover).toContain('Line one  \nLine two');
    expect(cover).not.toContain('<b>stuff</b>');
  });

  it('combines the cover page and standard terms', () => {
    const doc = buildNdaMarkdown(COVER, TERMS, sampleDetails());

    expect(doc.combined).toBe(`${doc.cover}\n\n---\n\n${doc.terms}\n`);
  });

  it('keeps apostrophes and double quotes readable in inline text', () => {
    const { cover } = buildNdaMarkdown(
      COVER,
      TERMS,
      sampleDetails({
        purpose: "Client's \"secret\" data",
        party1: { ...sampleDetails().party1, company: "O'Reilly & Sons" },
      }),
    );

    expect(cover).toContain('Client\'s "secret" data');
    expect(cover).not.toContain('&#39;');
    expect(cover).not.toContain('&quot;');
    expect(cover).toContain("O'Reilly &amp; Sons");
  });

  it('escapes inline special characters and formats dates', () => {
    expect(escapeInline('a *b* _c_')).toBe('a \\*b\\* \\_c\\_');
    expect(escapeMarkdown('first\n\nsecond')).toBe('first  \nsecond');
    expect(formatLongDate('2026-01-05')).toBe('January 5, 2026');
    expect(formatLongDate('')).toBe('');
  });
});
