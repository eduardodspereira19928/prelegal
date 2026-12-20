import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, shareReplay } from 'rxjs';
import { DocumentDefinition } from '../models/document';

const TEMPLATE_BASE = 'templates/';

@Injectable({ providedIn: 'root' })
export class DocumentTemplatesService {
  private readonly http = inject(HttpClient);
  private readonly cache = new Map<string, Observable<string>>();

  /** Loads the raw markdown for a catalogued template file. */
  loadTemplate(filename: string): Observable<string> {
    let request = this.cache.get(filename);
    if (!request) {
      request = this.http
        .get(`${TEMPLATE_BASE}${filename}`, { responseType: 'text' })
        .pipe(shareReplay(1));
      this.cache.set(filename, request);
    }
    return request;
  }

  /**
   * Loads the combined template markdown for a document definition. For
   * multi-file documents (the Mutual NDA) the cover page comes first and the
   * standard terms follow; for single-file documents the raw template is used.
   */
  loadDocumentTemplate(definition: DocumentDefinition): Observable<string> {
    if (definition.catalogFilenames.length === 1) {
      return this.loadTemplate(definition.catalogFilenames[0]);
    }

    return forkJoin(
      definition.catalogFilenames.map((filename) =>
        this.loadTemplate(filename).pipe(catchError(() => of(''))),
      ),
    ).pipe(map((parts) => parts.join('\n\n')));
  }
}
