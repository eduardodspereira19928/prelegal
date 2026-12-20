import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

export interface CatalogEntry {
  name: string;
  description: string;
  filename: string;
}

function isCatalogEntry(value: unknown): value is CatalogEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    typeof entry['name'] === 'string' &&
    typeof entry['description'] === 'string' &&
    typeof entry['filename'] === 'string' &&
    entry['filename'].length > 0 &&
    basename(entry['filename']) === entry['filename']
  );
}

/** Reads and validates the document template catalog from `catalog.json`. */
export async function loadCatalog(rootDir: string): Promise<CatalogEntry[]> {
  const raw = await readFile(join(rootDir, 'catalog.json'), 'utf8');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every(isCatalogEntry)) {
    throw new Error('catalog.json must be an array of { name, description, filename } entries.');
  }
  return parsed;
}

/**
 * Reads the markdown source for a catalogued template. Returns `null` when the
 * filename is not part of the catalog, which also blocks path traversal.
 */
export async function loadTemplate(rootDir: string, filename: string): Promise<string | null> {
  if (basename(filename) !== filename) {
    return null;
  }
  const catalog = await loadCatalog(rootDir);
  if (!catalog.some((entry) => entry.filename === filename)) {
    return null;
  }
  return readFile(join(rootDir, 'templates', filename), 'utf8');
}
