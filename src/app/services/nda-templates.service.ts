import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map, shareReplay } from 'rxjs';
import { NdaTemplates } from '../models/nda';

const TEMPLATE_BASE = 'templates/';

@Injectable({ providedIn: 'root' })
export class NdaTemplatesService {
  private readonly http = inject(HttpClient);
  private cache$?: Observable<NdaTemplates>;

  /** Loads the Common Paper Mutual NDA cover page and standard terms markdown. */
  load(): Observable<NdaTemplates> {
    if (!this.cache$) {
      this.cache$ = forkJoin({
        cover: this.http.get(`${TEMPLATE_BASE}mutual-nda-cover-page.md`, { responseType: 'text' }),
        terms: this.http.get(`${TEMPLATE_BASE}mutual-nda.md`, { responseType: 'text' }),
      }).pipe(shareReplay(1));
    }
    return this.cache$;
  }
}
