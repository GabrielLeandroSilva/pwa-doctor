/** Utilidades de leitura de HTML e de detecção estática (sem DOM/browser). */

export interface Tag {
  attrs: Record<string, string>;
  raw: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

export function stripComments(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

export function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const name = match[1]!.toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

export function findTags(html: string, tagName: string): Tag[] {
  const clean = stripComments(html);
  const re = new RegExp(`<${tagName}\\b([^>]*)>`, 'gi');
  const tags: Tag[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(clean)) !== null) {
    const raw = match[0];
    tags.push({ raw, attrs: parseAttrs(match[1] ?? '') });
  }
  return tags;
}

export function getManifestHref(html: string): string | null {
  for (const tag of findTags(html, 'link')) {
    const rel = (tag.attrs.rel ?? '').toLowerCase().split(/\s+/);
    const href = (tag.attrs.href ?? '').trim();
    if (rel.includes('manifest') && href) return href;
  }
  return null;
}

export function getMetaContent(html: string, name: string): string | null {
  const wanted = name.toLowerCase();
  for (const tag of findTags(html, 'meta')) {
    if ((tag.attrs.name ?? '').toLowerCase() === wanted) {
      const content = (tag.attrs.content ?? '').trim();
      return content.length > 0 ? content : null;
    }
  }
  return null;
}

export function hasAppleTouchIcon(html: string): boolean {
  for (const tag of findTags(html, 'link')) {
    const rel = (tag.attrs.rel ?? '').toLowerCase().split(/\s+/);
    const href = (tag.attrs.href ?? '').trim();
    if (
      (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) &&
      href
    ) {
      return true;
    }
  }
  return false;
}

export function getInlineScripts(html: string): string[] {
  const clean = stripComments(html);
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  const scripts: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(clean)) !== null) {
    const attrs = parseAttrs(match[1] ?? '');
    if ((attrs.src ?? '').trim()) continue;
    scripts.push(match[2] ?? '');
  }
  return scripts;
}

export function getScriptSources(html: string): string[] {
  const sources: string[] = [];
  for (const tag of findTags(html, 'script')) {
    const src = (tag.attrs.src ?? '').trim();
    if (src) sources.push(src);
  }
  return sources;
}

export interface SwRegistrationMatch {
  found: boolean;
  url: string | null;
}

/**
 * Procura chamadas `serviceWorker.register(...)` em HTML/scripts.
 * Heurística estática: registro feito por bundler pode não aparecer nos scripts iniciais.
 */
export function findServiceWorkerRegistration(
  texts: readonly string[],
  options: { requireUrlLiteral?: boolean } = {},
): SwRegistrationMatch {
  const callRe = /serviceWorker\s*\.\s*register\s*\(/;
  const urlRe = /serviceWorker\s*\.\s*register\s*\(\s*(['"`])([^'"`]+)\1/;
  for (const text of texts) {
    const withUrl = urlRe.exec(text);
    if (withUrl) return { found: true, url: withUrl[2] ?? null };
    // Em bundles de terceiros (workbox-window etc.) a chamada interna usa variável;
    // só contamos registro sem URL literal em scripts inline da página.
    if (!options.requireUrlLiteral && callRe.test(text)) return { found: true, url: null };
  }
  return { found: false, url: null };
}
