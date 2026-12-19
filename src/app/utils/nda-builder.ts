import { NdaDetails, NdaMarkdown } from '../models/nda';

const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

/** Escapes characters that have special meaning in HTML. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escapes markdown/HTML special characters in single-line user supplied text. */
export function escapeInline(value: string): string {
  return (value ?? '')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}[\]<>#|~])/g, '\\$1')
    .replace(/^(\s*)([-+=]|\d+[.)])(\s)/, '$1\\$2$3')
    .replace(/\s*\r?\n\s*/g, ' ');
}

/** Escapes user supplied text, preserving line breaks as markdown hard breaks. */
export function escapeMarkdown(value: string): string {
  const lines = (value ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => escapeInline(line))
    .filter((line) => line.length > 0);
  return lines.join('  \n');
}

/** Formats an ISO (yyyy-MM-dd) date as e.g. "December 19, 2026". */
export function formatLongDate(isoDate: string): string {
  if (!isoDate) {
    return '';
  }
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((part) => Number.isNaN(part))) {
    return isoDate;
  }
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** Today's date as an ISO date string in the user's local timezone. */
export function todayIso(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function normalizeYears(years: number): number {
  const parsed = Math.floor(Number(years));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function normalizeDetails(details: NdaDetails): NdaDetails {
  const party = (p: NdaDetails['party1']) => {
    const printName = (p.printName ?? '').trim();
    return {
      signature: (p.signature ?? '').trim() || printName,
      printName,
      title: (p.title ?? '').trim(),
      company: (p.company ?? '').trim(),
      noticeAddress: (p.noticeAddress ?? '').trim(),
      date: (p.date ?? '').trim(),
    };
  };

  return {
    purpose: (details.purpose ?? '').trim(),
    effectiveDate: (details.effectiveDate ?? '').trim(),
    mndaTermType: details.mndaTermType === 'untilTerminated' ? 'untilTerminated' : 'expires',
    mndaTermYears: normalizeYears(details.mndaTermYears),
    confidentialityTermType:
      details.confidentialityTermType === 'perpetuity' ? 'perpetuity' : 'years',
    confidentialityYears: normalizeYears(details.confidentialityYears),
    governingLaw: (details.governingLaw ?? '').trim(),
    jurisdiction: (details.jurisdiction ?? '').trim(),
    modifications: (details.modifications ?? '').trim(),
    party1: party(details.party1),
    party2: party(details.party2),
  };
}

function buildPartyTable(details: NdaDetails): string {
  const rows: Array<[string, string, string]> = [
    ['Signature', details.party1.signature, details.party2.signature],
    ['Print Name', details.party1.printName, details.party2.printName],
    ['Title', details.party1.title, details.party2.title],
    ['Company', details.party1.company, details.party2.company],
    ['Notice Address', details.party1.noticeAddress, details.party2.noticeAddress],
    ['Date', formatLongDate(details.party1.date), formatLongDate(details.party2.date)],
  ];
  const lines = [
    '| | PARTY 1 | PARTY 2 |',
    '| :--- | :----: | :----: |',
    ...rows.map(
      ([label, p1, p2]) =>
        `| ${label} | ${escapeInline(p1)} | ${escapeInline(p2)} |`,
    ),
  ];
  return lines.join('\n');
}

function normalizeNewlines(template: string): string {
  return template.replace(/\r\n?/g, '\n');
}

function fillCoverPage(template: string, details: NdaDetails): string {
  let md = normalizeNewlines(template).replace(/<label>[\s\S]*?<\/label>/g, '');

  md = md.replace(
    '[Evaluating whether to enter into a business relationship with the other party.]',
    () => escapeMarkdown(details.purpose),
  );
  md = md.replace(
    '[Today’s date]',
    () => escapeInline(formatLongDate(details.effectiveDate)),
  );

  const expiresSelected = details.mndaTermType === 'expires';
  md = md.replace(
    /- \[x\]\s+Expires \[1 year\(s\)\] from Effective Date\.\n- \[ \]\s+Continues until terminated in accordance with the terms of the MNDA\./,
    () => {
      const expiresLine = `Expires ${details.mndaTermYears} year(s) from Effective Date.`;
      const continuesLine = 'Continues until terminated in accordance with the terms of the MNDA.';
      return expiresSelected
        ? `- [x]     ${expiresLine}\n- [ ]     ${continuesLine}`
        : `- [ ]     ${expiresLine}\n- [x]     ${continuesLine}`;
    },
  );

  const yearsSelected = details.confidentialityTermType === 'years';
  md = md.replace(
    /- \[x\]\s+\[1 year\(s\)\] from Effective Date, but in the case of trade secrets until Confidential Information is no longer considered a trade secret under applicable laws\.\n- \[ \]\s+In perpetuity\./,
    () => {
      const yearsLine = `${details.confidentialityYears} year(s) from Effective Date, but in the case of trade secrets until Confidential Information is no longer considered a trade secret under applicable laws.`;
      const perpetuityLine = 'In perpetuity.';
      return yearsSelected
        ? `- [x]     ${yearsLine}\n- [ ]     ${perpetuityLine}`
        : `- [ ]     ${yearsLine}\n- [x]     ${perpetuityLine}`;
    },
  );

  md = md.replace(
    'Governing Law: [Fill in state]',
    () => `Governing Law: ${escapeInline(details.governingLaw)}`,
  );
  md = md.replace(
    'Jurisdiction: [Fill in city or county and state, i.e. “courts located in New Castle, DE”]',
    () => `Jurisdiction: ${escapeInline(details.jurisdiction)}`,
  );
  md = md.replace(
    'List any modifications to the MNDA',
    () => escapeMarkdown(details.modifications) || 'None.',
  );

  const tableStart = md.indexOf('| | PARTY 1 | PARTY 2 |');
  const dateRowStart = tableStart === -1 ? -1 : md.indexOf('| Date | | |', tableStart);
  if (tableStart !== -1 && dateRowStart !== -1) {
    const lineEnd = md.indexOf('\n', dateRowStart);
    const tableEnd = lineEnd === -1 ? md.length : lineEnd;
    md = md.slice(0, tableStart) + buildPartyTable(details) + md.slice(tableEnd);
  }

  return md.replace(/\n{3,}/g, '\n\n');
}

function fillStandardTerms(template: string, details: NdaDetails): string {
  const purpose = escapeInline(details.purpose);
  const effectiveDate = escapeInline(formatLongDate(details.effectiveDate));
  const mndaTerm =
    details.mndaTermType === 'expires'
      ? `${details.mndaTermYears} year(s) following the Effective Date`
      : 'period ending when this MNDA is terminated in accordance with its terms';
  const confidentialityTerm =
    details.confidentialityTermType === 'years'
      ? `${details.confidentialityYears} year(s) following the Effective Date`
      : 'in perpetuity';

  const replacements: Array<[string, string]> = [
    ['Purpose', purpose],
    ['Effective Date', effectiveDate],
    ['MNDA Term', mndaTerm],
    ['Term of Confidentiality', confidentialityTerm],
    ['Governing Law', escapeInline(details.governingLaw)],
    ['Jurisdiction', escapeInline(details.jurisdiction)],
  ];

  let md = normalizeNewlines(template);
  for (const [key, value] of replacements) {
    const token = `<span class="coverpage_link">${key}</span>`;
    md = md.split(token).join(value);
  }
  return md;
}

/** Fills the Mutual NDA cover page and standard terms templates with the user's details. */
export function buildNdaMarkdown(
  coverTemplate: string,
  termsTemplate: string,
  rawDetails: NdaDetails,
): NdaMarkdown {
  const details = normalizeDetails(rawDetails);
  const cover = fillCoverPage(coverTemplate, details).trim();
  const terms = fillStandardTerms(termsTemplate, details).trim();
  return {
    cover,
    terms,
    combined: `${cover}\n\n---\n\n${terms}\n`,
  };
}

/** Decodes the HTML entities produced by escapeHtml/escapeInline. */
export function decodeEntities(value: string): string {
  return value.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => HTML_ENTITIES[entity] ?? entity);
}

/** Removes inline markdown escapes and links, returning readable plain text. */
export function stripInlineMarkdown(value: string): string {
  return decodeEntities(
    value
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1'),
  ).trim();
}
