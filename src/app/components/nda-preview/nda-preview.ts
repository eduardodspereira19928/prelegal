import {
  ChangeDetectionStrategy,
  Component,
  ViewEncapsulation,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { DocumentMarkdown } from '../../models/document';
import { MarkdownService } from '../../services/markdown.service';

type PreviewTab = 'document' | 'cover' | 'terms';

@Component({
  selector: 'app-nda-preview',
  templateUrl: './nda-preview.html',
  styleUrl: './nda-preview.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The document markup comes from [innerHTML], so emulated encapsulation
  // attributes are not applied to its elements; styles are scoped manually
  // under the app-nda-preview selector instead.
  encapsulation: ViewEncapsulation.None,
})
export class NdaPreview {
  private readonly markdown = inject(MarkdownService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly document = input.required<DocumentMarkdown>();
  readonly title = input<string>('Document');
  readonly activeTab = signal<PreviewTab>('document');

  readonly tabs: Array<{ id: PreviewTab; label: string }> = [
    { id: 'document', label: 'Full document' },
    { id: 'cover', label: 'Cover page' },
    { id: 'terms', label: 'Standard terms' },
  ];

  readonly html = computed<SafeHtml>(() => {
    const doc = this.document();
    const source =
      this.activeTab() === 'cover'
        ? doc.cover
        : this.activeTab() === 'terms'
          ? doc.terms
          : doc.combined;
    return this.sanitizer.bypassSecurityTrustHtml(this.markdown.toHtml(source));
  });

  selectTab(tab: PreviewTab): void {
    this.activeTab.set(tab);
  }
}
