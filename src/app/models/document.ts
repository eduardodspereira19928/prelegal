export type DocumentFieldKind = 'text' | 'textarea' | 'date';

export interface DocumentFieldDefinition {
  /** Unique key used as the form control name. */
  key: string;
  /** Placeholder token in the Common Paper template (defaults to the label). */
  variable?: string;
  label: string;
  hint?: string;
  kind?: DocumentFieldKind;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  sample: string;
}

export interface DocumentSectionDefinition {
  title: string;
  fields: DocumentFieldDefinition[];
}

export interface PartyDetails {
  signature: string;
  printName: string;
  title: string;
  company: string;
  noticeAddress: string;
  /** ISO date (yyyy-MM-dd) */
  date: string;
}

export interface PartyDefinition {
  /** Form group key, e.g. `provider`. */
  key: string;
  /** Display label, e.g. `Provider`. */
  label: string;
  /** Variable token used for this party in the template (defaults to the label). */
  variable?: string;
  sample: PartyDetails;
}

export interface DocumentDefinition {
  id: string;
  title: string;
  shortTitle: string;
  description: string;
  fileNamePrefix: string;
  /** Catalogued template files loaded for this document. */
  catalogFilenames: string[];
  kind: 'nda' | 'generic';
  sections: DocumentSectionDefinition[];
  parties: PartyDefinition[];
  defaultVariables?: Record<string, string>;
}

export interface DocumentFormValue {
  fields: Record<string, string>;
  parties: Record<string, PartyDetails>;
}

export interface DocumentMarkdown {
  cover: string;
  terms: string;
  combined: string;
}
