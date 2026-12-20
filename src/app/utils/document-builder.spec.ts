import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DocumentFormValue } from '../models/document';
import { DOCUMENT_DEFINITIONS, getDocumentDefinition } from '../models/document-catalog';
import {
  buildDocumentMarkdown,
  createEmptyDocumentValue,
  createSampleDocumentValue,
} from './document-builder';
import { buildNdaPdf } from './pdf-export';

const genericDefinitions = DOCUMENT_DEFINITIONS.filter((definition) => definition.kind === 'generic');

function templateFor(id: string): string {
  const definition = getDocumentDefinition(id)!;
  return readFileSync(
    resolve(process.cwd(), 'templates', definition.catalogFilenames[0]),
    'utf8',
  );
}

describe('document catalog', () => {
  it('covers every catalogued template file', () => {
    const catalog = JSON.parse(
      readFileSync(resolve(process.cwd(), 'catalog.json'), 'utf8'),
    ) as Array<{ filename: string }>;
    const catalogued = new Set(catalog.map((entry) => entry.filename));
    const covered = new Set(
      DOCUMENT_DEFINITIONS.flatMap((definition) => definition.catalogFilenames),
    );

    expect([...catalogued].filter((filename) => !covered.has(filename))).toEqual([]);
    expect(DOCUMENT_DEFINITIONS.length).toBe(11);
    expect(genericDefinitions.length).toBe(10);
  });
});

describe('document-builder', () => {
  it('generates complete documents for every generic template without leftover tokens', () => {
    for (const definition of genericDefinitions) {
      const template = templateFor(definition.id);
      const value = createSampleDocumentValue(definition);
      const doc = buildDocumentMarkdown(definition, template, value);

      expect(doc.cover, `${definition.id} cover`).toContain(definition.title);
      expect(doc.combined, `${definition.id} tokens`).not.toMatch(
        /<span class="[a-z_]+_link"[^>]*>[^<]+<\/span>/,
      );
      expect(doc.terms, `${definition.id} terms`).toContain('# ');
      expect(doc.combined).toBe(`${doc.cover}\n\n---\n\n${doc.terms}\n`);
    }
  });

  it('fills fields and party variables, including possessives and plurals', () => {
    const definition = getDocumentDefinition('cloud-service-agreement')!;
    const value = createSampleDocumentValue(definition);
    value.fields['subscriptionPeriod'] = '24 months';
    value.fields['governingLaw'] = 'California';
    value.fields['providerCoveredClaims'] = 'IP infringement claims';
    value.fields['customerCoveredClaims'] = 'Customer Content claims';
    value.parties['provider'].company = 'Initech LLC';
    value.parties['customer'].company = 'Umbrella Corp';

    const doc = buildDocumentMarkdown(definition, templateFor(definition.id), value);

    expect(doc.terms).toContain('24 months');
    expect(doc.terms).toContain('The California will govern');
    expect(doc.terms).toContain('IP infringement claims');
    expect(doc.terms).toContain('Customer Content claims');
    expect(doc.terms).toContain('Initech LLC');
    expect(doc.terms).toContain('Umbrella Corp');
    expect(doc.terms).toContain("Initech LLC's");
    expect(doc.cover).toContain('| Subscription Period | 24 months |');
    expect(doc.cover).toContain('| Company | Initech LLC | Umbrella Corp |');
  });

  it('fills the SLA and AI Addendum templates', () => {
    const sla = getDocumentDefinition('service-level-agreement')!;
    const slaValue = createSampleDocumentValue(sla);
    slaValue.fields['targetUptime'] = '99.95%';
    slaValue.fields['supportChannel'] = 'help@acme.example';
    const slaDoc = buildDocumentMarkdown(sla, templateFor(sla.id), slaValue);
    expect(slaDoc.terms).toContain('99.95%');
    expect(slaDoc.terms).toContain('help@acme.example');

    const ai = getDocumentDefinition('ai-addendum')!;
    const aiValue = createSampleDocumentValue(ai);
    aiValue.fields['trainingData'] = 'Aggregated usage logs';
    aiValue.fields['improvementRestrictions'] = 'No raw Customer Content';
    const aiDoc = buildDocumentMarkdown(ai, templateFor(ai.id), aiValue);
    expect(aiDoc.terms).toContain('Aggregated usage logs');
    expect(aiDoc.terms).toContain('No raw Customer Content');
  });

  it('escapes markdown special characters and resolves party signatures', () => {
    const definition = getDocumentDefinition('pilot-agreement')!;
    const value = createSampleDocumentValue(definition);
    value.fields['generalCapAmount'] = 'USD *5,000* <b>max</b>';
    value.parties['provider'].signature = '';
    value.parties['provider'].printName = 'Jane *Doe*';

    const doc = buildDocumentMarkdown(definition, templateFor(definition.id), value);

    expect(doc.cover).toContain('USD \\*5,000\\* &lt;b&gt;max&lt;/b&gt;');
    expect(doc.cover).not.toContain('<b>max</b>');
    expect(doc.cover).toContain('| Signature | Jane \\*Doe\\* |');
  });

  it('starts empty values with today as the default date and no party details', () => {
    const definition = getDocumentDefinition('design-partner-agreement')!;
    const value: DocumentFormValue = createEmptyDocumentValue(definition);

    expect(value.fields['effectiveDate']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(value.fields['program']).toBe('');
    expect(value.parties['provider']).toEqual({
      signature: '',
      printName: '',
      title: '',
      company: '',
      noticeAddress: '',
      date: value.fields['effectiveDate'],
    });
  });

  it('produces a multi-page PDF for a generic agreement', () => {
    const definition = getDocumentDefinition('cloud-service-agreement')!;
    const doc = buildDocumentMarkdown(
      definition,
      templateFor(definition.id),
      createSampleDocumentValue(definition),
    );
    const pdf = buildNdaPdf(doc.combined, definition.title);
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    expect(pdf.output('arraybuffer').byteLength).toBeGreaterThan(5000);
  });

  it('only replaces known tokens and leaves unknown markup untouched', () => {
    const definition = getDocumentDefinition('ai-addendum')!;
    const template = '# AI\n\n<span class="coverpage_link">Provider</span> and <span class="coverpage_link">Unknown Token</span>';
    const value = createSampleDocumentValue(definition);
    value.parties['provider'].company = 'Acme Corp';

    const doc = buildDocumentMarkdown(definition, template, value);

    expect(doc.terms).toContain('Acme Corp');
    expect(doc.terms).toContain('Unknown Token');
  });
});
