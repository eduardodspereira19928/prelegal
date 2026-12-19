export type MndaTermType = 'expires' | 'untilTerminated';
export type ConfidentialityTermType = 'years' | 'perpetuity';

export interface NdaParty {
  signature: string;
  printName: string;
  title: string;
  company: string;
  noticeAddress: string;
  /** ISO date (yyyy-MM-dd) */
  date: string;
}

export interface NdaDetails {
  purpose: string;
  /** ISO date (yyyy-MM-dd) */
  effectiveDate: string;
  mndaTermType: MndaTermType;
  mndaTermYears: number;
  confidentialityTermType: ConfidentialityTermType;
  confidentialityYears: number;
  governingLaw: string;
  jurisdiction: string;
  modifications: string;
  party1: NdaParty;
  party2: NdaParty;
}

export interface NdaTemplates {
  cover: string;
  terms: string;
}

export interface NdaMarkdown {
  cover: string;
  terms: string;
  combined: string;
}

export const SAMPLE_NDA: NdaDetails = {
  purpose: 'Evaluating whether to enter into a business relationship with the other party',
  effectiveDate: '',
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
    title: 'Chief Executive Officer',
    company: 'Acme Corp',
    noticeAddress: 'jane.doe@acme.example',
    date: '',
  },
  party2: {
    signature: 'John Smith',
    printName: 'John Smith',
    title: 'Chief Operating Officer',
    company: 'Globex Inc',
    noticeAddress: 'legal@globex.example',
    date: '',
  },
};
