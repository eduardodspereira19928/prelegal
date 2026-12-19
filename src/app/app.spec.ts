import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './app';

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

1. **Introduction**. This MNDA allows each party to disclose information in connection with the <span class="coverpage_link">Purpose</span>.

5. **Term and Termination**. This MNDA commences on the <span class="coverpage_link">Effective Date</span> and expires at the end of the <span class="coverpage_link">MNDA Term</span>. The Receiving Party’s obligations will survive for the <span class="coverpage_link">Term of Confidentiality</span>.

9. **Governing Law and Jurisdiction**. This MNDA is governed by the laws of the State of <span class="coverpage_link">Governing Law</span>. Courts located in <span class="coverpage_link">Jurisdiction</span>.
`;

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(App);
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();

    const coverReq = httpMock.expectOne('templates/mutual-nda-cover-page.md');
    coverReq.flush(COVER);
    const termsReq = httpMock.expectOne('templates/mutual-nda.md');
    termsReq.flush(TERMS);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should create the app and render the header', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand h1')?.textContent).toContain('PreLegal');
    expect(compiled.querySelector('app-nda-form')).toBeTruthy();
    expect(compiled.querySelector('app-nda-preview')).toBeTruthy();
  });

  it('renders the filled Mutual NDA preview after loading sample data', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const sampleButton = Array.from(compiled.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Load sample data'),
    );
    expect(sampleButton).toBeTruthy();
    sampleButton!.click();
    fixture.detectChanges();

    const preview = compiled.querySelector('app-nda-preview') as HTMLElement;
    expect(preview.textContent).toContain('Acme Corp');
    expect(preview.textContent).toContain('Globex Inc');
    expect(preview.textContent).toContain('Delaware');
    expect(preview.textContent).not.toContain('[Fill in state]');

    const downloadButtons = Array.from(compiled.querySelectorAll('.download-actions button')) as HTMLButtonElement[];
    expect(downloadButtons.every((button) => !button.disabled)).toBe(true);
  });

  it('disables downloads while the form is incomplete', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const downloadButtons = Array.from(compiled.querySelectorAll('.download-actions button')) as HTMLButtonElement[];
    expect(downloadButtons.length).toBe(2);
    expect(downloadButtons.every((button) => button.disabled)).toBe(true);
  });

  it('switches preview tabs', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(compiled.querySelectorAll('.tabs button')) as HTMLButtonElement[];
    expect(tabs.length).toBe(3);

    tabs[1].click();
    fixture.detectChanges();
    const preview = compiled.querySelector('app-nda-preview') as HTMLElement;
    expect(preview.textContent).not.toContain('Standard Terms');
    expect(preview.textContent).toContain('Mutual Non-Disclosure Agreement');

    tabs[2].click();
    fixture.detectChanges();
    expect(preview.textContent).toContain('Standard Terms');
    expect(preview.textContent).not.toContain('Cover Page');
  });
});
