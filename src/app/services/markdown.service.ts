import { Injectable } from '@angular/core';
import { Marked } from 'marked';

@Injectable({ providedIn: 'root' })
export class MarkdownService {
  private readonly marked = new Marked({
    gfm: true,
    breaks: false,
  });

  toHtml(markdown: string): string {
    return this.marked.parse(markdown, { async: false }) as string;
  }
}
