import {
  DocumentDefinition,
  DocumentFieldDefinition,
  DocumentFormValue,
  DocumentMarkdown,
  PartyDetails,
} from '../models/document';
import { escapeInline, formatLongDate, todayIso } from './nda-builder';

const LINK_TOKEN = /<span class="(?:coverpage|keyterms|orderform|sow|businessterms)_link"[^>]*>([^<]+)<\/span>/g;

function normalizeNewlines(template: string): string {
  return template.replace(/\r\n?/g, '\n');
}

function normalizeParty(party?: Partial<PartyDetails>): PartyDetails {
  const printName = (party?.printName ?? '').trim();
  return {
    signature: (party?.signature ?? '').trim() || printName,
    printName,
    title: (party?.title ?? '').trim(),
    company: (party?.company ?? '').trim(),
    noticeAddress: (party?.noticeAddress ?? '').trim(),
    date: (party?.date ?? '').trim(),
  };
}

function normalizeFields(
  definition: DocumentDefinition,
  raw: Record<string, string> | undefined,
): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const field of definition.sections.flatMap((section) => section.fields)) {
    fields[field.key] = (raw?.[field.key] ?? '').trim();
  }
  return fields;
}

function normalizeParties(
  definition: DocumentDefinition,
  raw: Record<string, Partial<PartyDetails>> | undefined,
): Record<string, PartyDetails> {
  const parties: Record<string, PartyDetails> = {};
  for (const party of definition.parties) {
    parties[party.key] = normalizeParty(raw?.[party.key]);
  }
  return parties;
}

function normalizeValue(definition: DocumentDefinition, value: DocumentFormValue): DocumentFormValue {
  return {
    fields: normalizeFields(definition, value?.fields),
    parties: normalizeParties(definition, value?.parties),
  };
}

function formatFieldValue(field: DocumentFieldDefinition, rawValue: string): string {
  return field.kind === 'date' ? formatLongDate(rawValue) : rawValue;
}

function escapeFieldValue(field: DocumentFieldDefinition, rawValue: string): string {
  return escapeInline(formatFieldValue(field, rawValue));
}

function fieldLookup(definition: DocumentDefinition): Map<string, DocumentFieldDefinition> {
  const map = new Map<string, DocumentFieldDefinition>();
  for (const field of definition.sections.flatMap((section) => section.fields)) {
    map.set(field.variable ?? field.label, field);
  }
  return map;
}

function escapePartyName(party: PartyDetails): string {
  return escapeInline(party.company || party.printName);
}

function buildPartyTable(definition: DocumentDefinition, parties: Record<string, PartyDetails>): string {
  const columns = definition.parties;
  const header = `| | ${columns.map((party) => party.label.toUpperCase()).join(' | ')} |`;
  const separator = `| :--- | ${columns.map(() => ':----:').join(' | ')} |`;
  const rows: Array<[string, (party: PartyDetails) => string]> = [
    ['Signature', (party) => party.signature],
    ['Print Name', (party) => party.printName],
    ['Title', (party) => party.title],
    ['Company', (party) => party.company],
    ['Notice Address', (party) => party.noticeAddress],
    ['Date', (party) => formatLongDate(party.date)],
  ];
  const body = rows.map(([label, accessor]) => {
    const cells = columns.map((column) => escapeInline(accessor(parties[column.key] ?? normalizeParty())));
    return `| ${label} | ${cells.join(' | ')} |`;
  });
  return [header, separator, ...body].join('\n');
}

function buildCoverPage(definition: DocumentDefinition, value: DocumentFormValue): string {
  const lines: string[] = [
    `# ${definition.title}`,
    '',
    `This Cover Page sets out the key terms for the ${definition.title} and incorporates the Common Paper Standard Terms below.`,
  ];

  for (const section of definition.sections) {
    lines.push('', `## ${section.title}`, '', '| Term | Details |', '| :--- | :--- |');
    for (const field of section.fields) {
      const raw = value.fields[field.key] ?? '';
      lines.push(`| ${field.label} | ${escapeFieldValue(field, raw)} |`);
    }
  }

  if (definition.parties.length > 0) {
    lines.push('', '## Signatures', '', 'By signing this Cover Page, each party agrees to the terms of this Agreement.', '');
    lines.push(buildPartyTable(definition, value.parties));
  }

  return lines.join('\n');
}

function resolveToken(
  token: string,
  fields: Map<string, DocumentFieldDefinition>,
  values: Record<string, string>,
  partyNames: Map<string, string>,
): string | null {
  if (fields.has(token)) {
    const field = fields.get(token)!;
    return escapeFieldValue(field, values[field.key] ?? '');
  }
  if (partyNames.has(token)) {
    return partyNames.get(token)!;
  }

  // Possessive forms such as "Provider's" or "Customer’s".
  const possessive = /^(.+?)(['’]s)$/.exec(token);
  if (possessive && partyNames.has(possessive[1])) {
    return `${partyNames.get(possessive[1])}'s`;
  }

  // Plural forms whose singular is a known token, e.g. "Provider Covered Claims".
  if (token.endsWith('s')) {
    const singular = token.slice(0, -1);
    if (fields.has(singular)) {
      const field = fields.get(singular)!;
      return escapeFieldValue(field, values[field.key] ?? '');
    }
    if (partyNames.has(singular)) {
      return partyNames.get(singular)!;
    }
  }

  // Singular forms whose plural is a known token, e.g. "Provider Covered Claim".
  if (fields.has(`${token}s`)) {
    const field = fields.get(`${token}s`)!;
    return escapeFieldValue(field, values[field.key] ?? '');
  }
  if (partyNames.has(`${token}s`)) {
    return partyNames.get(`${token}s`)!;
  }

  return null;
}

function fillTemplate(
  template: string,
  definition: DocumentDefinition,
  value: DocumentFormValue,
): string {
  const fields = fieldLookup(definition);
  const partyNames = new Map<string, string>();
  for (const party of definition.parties) {
    partyNames.set(party.variable ?? party.label, escapePartyName(value.parties[party.key] ?? normalizeParty()));
  }

  return normalizeNewlines(template).replace(LINK_TOKEN, (match, token: string) => {
    const resolved = resolveToken(token.trim(), fields, value.fields, partyNames);
    return resolved === null ? match : resolved;
  });
}

/** Creates an empty form value with today's date as the default for date fields. */
export function createEmptyDocumentValue(definition: DocumentDefinition): DocumentFormValue {
  const fields: Record<string, string> = {};
  for (const field of definition.sections.flatMap((section) => section.fields)) {
    fields[field.key] = field.kind === 'date' ? todayIso() : (field.defaultValue ?? '');
  }
  const parties: Record<string, PartyDetails> = {};
  for (const party of definition.parties) {
    parties[party.key] = {
      signature: '',
      printName: '',
      title: '',
      company: '',
      noticeAddress: '',
      date: todayIso(),
    };
  }
  return { fields, parties };
}

/** Creates a sample form value for the provided document definition. */
export function createSampleDocumentValue(definition: DocumentDefinition): DocumentFormValue {
  const fields: Record<string, string> = {};
  for (const field of definition.sections.flatMap((section) => section.fields)) {
    fields[field.key] = field.kind === 'date' ? todayIso() : field.sample;
  }
  const parties: Record<string, PartyDetails> = {};
  for (const party of definition.parties) {
    parties[party.key] = {
      ...party.sample,
      date: party.sample.date || todayIso(),
    };
  }
  return { fields, parties };
}

/**
 * Builds the cover page, standard terms, and combined markdown for a catalogued
 * document from its definition, template, and user supplied values.
 */
export function buildDocumentMarkdown(
  definition: DocumentDefinition,
  template: string,
  rawValue: DocumentFormValue,
): DocumentMarkdown {
  const value = normalizeValue(definition, rawValue);
  const cover = buildCoverPage(definition, value).trim();
  const terms = fillTemplate(template, definition, value).trim();
  return {
    cover,
    terms,
    combined: `${cover}\n\n---\n\n${terms}\n`,
  };
}
