import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NdaForm } from './components/nda-form/nda-form';
import { NdaPreview } from './components/nda-preview/nda-preview';
import { NdaDetails, NdaMarkdown } from './models/nda';
import { NdaTemplatesService } from './services/nda-templates.service';
import { buildNdaMarkdown } from './utils/nda-builder';

@Component({
  selector: 'app-root',
  imports: [NdaForm, NdaPreview],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly templatesService = inject(NdaTemplatesService);

  readonly templates = toSignal(this.templatesService.load(), { initialValue: null });
  readonly loadError = signal(false);
  readonly details = signal<NdaDetails | null>(null);
  readonly isValid = signal(false);
  readonly downloadMessage = signal<string | null>(null);

  readonly document = computed<NdaMarkdown | null>(() => {
    const templates = this.templates();
    const details = this.details();
    if (!templates || !details) {
      return null;
    }
    return buildNdaMarkdown(templates.cover, templates.terms, details);
  });

  readonly canDownload = computed(() => this.isValid() && this.document() !== null);

  constructor() {
    this.templatesService.load().subscribe({
      error: () => this.loadError.set(true),
    });
  }

  onDetailsChange(details: NdaDetails): void {
    this.details.set(details);
    this.downloadMessage.set(null);
  }

  onValidityChange(valid: boolean): void {
    this.isValid.set(valid);
  }

  downloadMarkdown(): void {
    const doc = this.document();
    if (!doc || !this.isValid()) {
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
    if (!doc || !this.isValid()) {
      return;
    }
    void import('./utils/pdf-export')
      .then(({ buildNdaPdf }) => {
        const pdf = buildNdaPdf(doc.combined);
        pdf.save(this.fileName('pdf'));
        this.notify('PDF document downloaded.');
      })
      .catch(() => this.notify('Unable to generate the PDF. Please try again.'));
  }

  private fileName(extension: string): string {
    const details = this.details();
    const parties = [details?.party1.company, details?.party2.company]
      .map((name) => (name ?? '').trim())
      .filter((name) => name.length > 0)
      .join('-and-');
    const slug =
      parties
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'parties';
    return `mutual-nda-${slug}.${extension}`;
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
