import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DocumentForm } from './components/document-form/document-form';
import { NdaForm } from './components/nda-form/nda-form';
import { NdaPreview } from './components/nda-preview/nda-preview';
import { DocumentDefinition, DocumentFormValue, DocumentMarkdown } from './models/document';
import { DOCUMENT_DEFINITIONS, getDocumentDefinition } from './models/document-catalog';
import { NdaDetails, NdaMarkdown, NdaTemplates } from './models/nda';
import { DocumentTemplatesService } from './services/document-templates.service';
import { NdaTemplatesService } from './services/nda-templates.service';
import { buildDocumentMarkdown } from './utils/document-builder';
import { buildNdaMarkdown } from './utils/nda-builder';

const DEFAULT_DOCUMENT_ID = 'mutual-nda';

@Component({
  selector: 'app-root',
  imports: [DocumentForm, NdaForm, NdaPreview],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly templatesService = inject(NdaTemplatesService);
  private readonly documentTemplatesService = inject(DocumentTemplatesService);

  readonly definitions = DOCUMENT_DEFINITIONS;
  readonly selectedId = signal<string>(DEFAULT_DOCUMENT_ID);
  readonly selectedDefinition = computed<DocumentDefinition>(
    () => getDocumentDefinition(this.selectedId()) ?? getDocumentDefinition(DEFAULT_DOCUMENT_ID)!,
  );
  readonly isNda = computed(() => this.selectedDefinition().kind === 'nda');

  // Mutual NDA state
  readonly templates = toSignal(this.templatesService.load(), { initialValue: null });
  readonly loadError = signal(false);
  readonly details = signal<NdaDetails | null>(null);
  readonly isValid = signal(false);
  readonly downloadMessage = signal<string | null>(null);

  // Generic document state
  readonly genericTemplate = signal<string | null>(null);
  readonly genericValue = signal<DocumentFormValue | null>(null);
  readonly genericValid = signal(false);
  readonly genericLoadError = signal(false);

  readonly ndaDocument = computed<NdaMarkdown | null>(() => {
    const templates = this.templates() as NdaTemplates | null;
    const details = this.details();
    if (!templates || !details) {
      return null;
    }
    return buildNdaMarkdown(templates.cover, templates.terms, details);
  });

  readonly genericDocument = computed<DocumentMarkdown | null>(() => {
    const template = this.genericTemplate();
    const value = this.genericValue();
    if (template === null || !value) {
      return null;
    }
    return buildDocumentMarkdown(this.selectedDefinition(), template, value);
  });

  readonly document = computed<DocumentMarkdown | null>(() =>
    this.isNda() ? this.ndaDocument() : this.genericDocument(),
  );

  readonly canDownload = computed(() => {
    if (this.isNda()) {
      return this.isValid() && this.document() !== null;
    }
    return this.genericValid() && this.document() !== null;
  });

  constructor() {
    this.templatesService.load().subscribe({
      error: () => this.loadError.set(true),
    });
    this.loadGenericTemplate(this.selectedDefinition());
  }

  selectDocument(id: string): void {
    if (id === this.selectedId()) {
      return;
    }
    this.selectedId.set(id);
    this.downloadMessage.set(null);
    this.genericTemplate.set(null);
    this.genericValue.set(null);
    this.genericValid.set(false);
    this.genericLoadError.set(false);
    this.loadGenericTemplate(this.selectedDefinition());
  }

  onDetailsChange(details: NdaDetails): void {
    this.details.set(details);
    this.downloadMessage.set(null);
  }

  onValidityChange(valid: boolean): void {
    this.isValid.set(valid);
  }

  onGenericValueChange(value: DocumentFormValue): void {
    this.genericValue.set(value);
    this.downloadMessage.set(null);
  }

  onGenericValidityChange(valid: boolean): void {
    this.genericValid.set(valid);
  }

  downloadMarkdown(): void {
    const doc = this.document();
    if (!doc || !this.canDownload()) {
      return;
    }
    this.saveBlob(
      new Blob([doc.combined], { type: 'text/markdown;charset=utf-8' }),
      this.fileName('md'),
    );
    this.notify('Markdown document downloaded.');
  }

  downloadPdf(): void {
    const doc = this.document();
    if (!doc || !this.canDownload()) {
      return;
    }
    const title = this.selectedDefinition().title;
    void import('./utils/pdf-export')
      .then(({ buildNdaPdf }) => {
        const pdf = buildNdaPdf(doc.combined, title);
        pdf.save(this.fileName('pdf'));
        this.notify('PDF document downloaded.');
      })
      .catch(() => this.notify('Unable to generate the PDF. Please try again.'));
  }

  private loadGenericTemplate(definition: DocumentDefinition): void {
    if (definition.kind === 'nda') {
      return;
    }
    const requestedId = definition.id;
    this.documentTemplatesService.loadDocumentTemplate(definition).subscribe({
      next: (template) => {
        if (this.selectedId() !== requestedId || this.selectedDefinition().kind === 'nda') {
          return;
        }
        this.genericTemplate.set(template);
      },
      error: () => {
        if (this.selectedId() !== requestedId || this.selectedDefinition().kind === 'nda') {
          return;
        }
        this.genericLoadError.set(true);
      },
    });
  }

  private fileName(extension: string): string {
    const definition = this.selectedDefinition();
    const details = this.details();
    const value = this.genericValue();
    const parties = this.isNda()
      ? [details?.party1.company, details?.party2.company]
      : definition.parties.map((party) => value?.parties?.[party.key]?.company ?? '');
    const names = parties
      .map((name) => (name ?? '').trim())
      .filter((name) => name.length > 0)
      .join('-and-');
    const slug =
      names
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'parties';
    return `${definition.fileNamePrefix}-${slug}.${extension}`;
  }

  private saveBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  private notify(message: string): void {
    this.downloadMessage.set(message);
  }
}
