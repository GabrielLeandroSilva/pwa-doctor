import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { InputError } from './errors';
import {
  findServiceWorkerRegistration,
  getInlineScripts,
  getManifestHref,
  getScriptSources,
} from './html';
import type { IconCheck, PageSnapshot, SwInfo } from './types';
import { VERSION } from './version';

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_SCRIPTS = 12;
const MAX_SCRIPT_BYTES = 1_500_000;
const MAX_TOTAL_SCRIPT_BYTES = 6_000_000;
const MAX_ICONS = 12;
const MAX_JS_FILES = 200;

interface FetchResult {
  ok: boolean;
  status: number;
  url: string;
  contentType: string;
  text: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseManifest(text: string): Record<string, unknown> {
  const clean = text.replace(/^\uFEFF/, '').trim();
  const parsed: unknown = JSON.parse(clean);
  if (!isRecord(parsed)) {
    throw new Error('o manifest precisa ser um objeto JSON');
  }
  return parsed;
}

function looksLikeHtml(text: string, contentType: string): boolean {
  if (/text\/html/i.test(contentType)) return true;
  const head = text.trimStart().slice(0, 200).toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

function isJavaScriptContentType(contentType: string): boolean {
  return /(?:java|ecma)script/i.test(contentType);
}

export function isLocalhostHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.localhost')
  );
}

async function fetchText(url: string, timeoutMs: number): Promise<FetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        accept: '*/*',
        'user-agent': `pwa-doctor/${VERSION}`,
      },
    });
    const text = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      url: response.url || url,
      contentType: response.headers.get('content-type') ?? '',
      text,
    };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`timeout de ${timeoutMs} ms ao buscar ${url}`);
    }
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    const detail = cause?.code ?? cause?.message;
    throw new Error(`falha ao buscar ${url}: ${errorMessage(error)}${detail ? ` (${detail})` : ''}`);
  } finally {
    clearTimeout(timer);
  }
}

function describeSwFailure(candidate: string, response: FetchResult): SwInfo | null {
  if (!response.ok) {
    return {
      candidate,
      ok: false,
      status: response.status,
      contentType: response.contentType,
      error: `${candidate} respondeu HTTP ${response.status}`,
      body: null,
    };
  }
  const redirected = response.url !== candidate;
  let redirectNote = '';
  if (redirected) {
    try {
      redirectNote = ` (redirecionado para ${new URL(response.url).pathname})`;
    } catch {
      redirectNote = ' (após redirecionamento)';
    }
  }
  if (looksLikeHtml(response.text, response.contentType)) {
    return {
      candidate,
      ok: false,
      status: response.status,
      contentType: response.contentType,
      error: `${candidate} devolveu HTML${redirectNote} com Content-Type "${response.contentType || 'ausente'}"; o service worker precisa ser servido como JavaScript`,
      body: null,
    };
  }
  if (!isJavaScriptContentType(response.contentType)) {
    return {
      candidate,
      ok: false,
      status: response.status,
      contentType: response.contentType,
      error: `${candidate} respondeu com Content-Type "${response.contentType || 'ausente'}"; o navegador exige um tipo JavaScript (ex.: application/javascript)`,
      body: null,
    };
  }
  if (!response.text.trim()) {
    return {
      candidate,
      ok: false,
      status: response.status,
      contentType: response.contentType,
      error: `${candidate} está vazio`,
      body: null,
    };
  }
  return null;
}

function iconReason(response: FetchResult): string | undefined {
  if (!response.ok) return `HTTP ${response.status}`;
  if (looksLikeHtml(response.text, response.contentType)) return `devolveu HTML (${response.contentType || 'sem Content-Type'})`;
  if (response.text.length === 0) return 'arquivo vazio';
  return undefined;
}

function manifestIconSrcs(manifest: Record<string, unknown> | null): string[] {
  if (!manifest || !Array.isArray(manifest.icons)) return [];
  const seen = new Set<string>();
  for (const icon of manifest.icons) {
    if (isRecord(icon) && typeof icon.src === 'string' && icon.src.trim()) {
      seen.add(icon.src.trim());
    }
  }
  return [...seen];
}

export async function loadUrlSnapshot(target: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<PageSnapshot> {
  let initialUrl: URL;
  try {
    initialUrl = new URL(target);
  } catch {
    throw new InputError(`URL inválida: "${target}"`);
  }
  if (initialUrl.protocol !== 'http:' && initialUrl.protocol !== 'https:') {
    throw new InputError(`URL inválida: "${target}" (use http:// ou https://)`);
  }

  let page: FetchResult;
  try {
    page = await fetchText(initialUrl.href, timeoutMs);
  } catch (error) {
    throw new InputError(`não foi possível carregar ${target}: ${errorMessage(error)}`);
  }
  if (!page.ok) {
    throw new InputError(`não foi possível carregar ${target}: HTTP ${page.status}`);
  }

  const pageUrl = page.url;
  const pageOrigin = new URL(pageUrl).origin;
  const html = page.text;
  const manifestHref = getManifestHref(html);

  let manifest: Record<string, unknown> | null = null;
  let manifestError: string | null = null;
  let manifestUrl: string | undefined;

  if (manifestHref) {
    try {
      manifestUrl = new URL(manifestHref, pageUrl).href;
    } catch {
      manifestError = `href do manifest inválido: "${manifestHref}"`;
    }
    if (manifestUrl) {
      try {
        const response = await fetchText(manifestUrl, timeoutMs);
        if (!response.ok) {
          manifestError = `manifest em ${manifestHref} respondeu HTTP ${response.status}`;
        } else {
          try {
            manifest = parseManifest(response.text);
          } catch (error) {
            manifestError = `manifest em ${manifestHref} não é JSON válido: ${errorMessage(error)}`;
          }
        }
      } catch (error) {
        manifestError = `não foi possível carregar o manifest ${manifestHref}: ${errorMessage(error)}`;
      }
    }
  }

  // Scripts: inline + até 12 scripts de mesma origem (o registro do SW pode estar em um chunk).
  const inlineScripts = getInlineScripts(html);
  let registration = findServiceWorkerRegistration(inlineScripts);
  let scannedScripts = inlineScripts.length;
  if (!registration.found) {
    const seen = new Set<string>();
    const scriptUrls: string[] = [];
    for (const src of getScriptSources(html)) {
      try {
        const url = new URL(src, pageUrl);
        if (url.origin !== pageOrigin) continue;
        if (!seen.has(url.href)) {
          seen.add(url.href);
          scriptUrls.push(url.href);
        }
      } catch {
        // src inválido: ignora
      }
    }
    let totalBytes = 0;
    for (const scriptUrl of scriptUrls.slice(0, MAX_SCRIPTS)) {
      if (totalBytes >= MAX_TOTAL_SCRIPT_BYTES) break;
      try {
        const response = await fetchText(scriptUrl, timeoutMs);
        scannedScripts += 1;
        if (!response.ok || looksLikeHtml(response.text, response.contentType)) continue;
        if (response.text.length > MAX_SCRIPT_BYTES) continue;
        totalBytes += response.text.length;
        const found = findServiceWorkerRegistration([response.text], { requireUrlLiteral: true });
        if (found.found) {
          registration = found;
          break;
        }
      } catch {
        // script inacessível: a detecção é heurística, segue o jogo
      }
    }
  }

  // Service worker: URL do registro (se houver literal) ou candidatos padrão.
  const candidates: string[] = [];
  if (registration.url) {
    try {
      candidates.push(new URL(registration.url, pageUrl).href);
    } catch {
      // literal inválido: cai nos candidatos padrão
    }
  }
  if (candidates.length === 0) {
    candidates.push(new URL('/sw.js', pageUrl).href, new URL('/service-worker.js', pageUrl).href);
  }

  let sw: SwInfo = { candidate: candidates[0] ?? null, ok: false, body: null };
  let firstFailure: SwInfo | null = null;
  for (const candidate of candidates) {
    let response: FetchResult;
    try {
      response = await fetchText(candidate, timeoutMs);
    } catch (error) {
      const failure: SwInfo = { candidate, ok: false, error: errorMessage(error), body: null };
      if (!firstFailure) firstFailure = failure;
      if (registration.url) break;
      continue;
    }
    const failure = describeSwFailure(candidate, response);
    if (!failure) {
      sw = {
        candidate,
        ok: true,
        status: response.status,
        contentType: response.contentType,
        body: response.text,
      };
      break;
    }
    if (!firstFailure) firstFailure = failure;
  }
  if (!sw.ok && firstFailure) sw = firstFailure;

  const icons: Record<string, IconCheck> = {};
  for (const src of manifestIconSrcs(manifest).slice(0, MAX_ICONS)) {
    try {
      const iconUrl = new URL(src, manifestUrl ?? pageUrl).href;
      const response = await fetchText(iconUrl, timeoutMs);
      const reason = iconReason(response);
      icons[src] = reason ? { ok: false, reason } : { ok: true };
    } catch (error) {
      icons[src] = { ok: false, reason: errorMessage(error) };
    }
  }

  const finalUrl = new URL(pageUrl);
  const secureContext =
    finalUrl.protocol === 'https:' || isLocalhostHost(finalUrl.hostname);

  return {
    kind: 'url',
    target,
    pageUrl,
    html,
    manifestHref,
    manifest,
    manifestError,
    manifestUrl,
    icons,
    swRegistration: {
      found: registration.found,
      url: registration.url,
      scannedScripts,
    },
    sw,
    secureContext,
  };
}

function resolveLocal(buildDir: string, href: string): string | null {
  const raw = href.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  let clean = raw.split(/[?#]/)[0] ?? '';
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // mantém o caminho codificado
  }
  const joined = clean.startsWith('/')
    ? path.join(buildDir, clean.slice(1))
    : path.join(buildDir, clean);
  const relative = path.relative(buildDir, joined);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return joined;
}

async function listJsFiles(dir: string, limit = MAX_JS_FILES): Promise<string[]> {
  const files: string[] = [];
  async function walk(current: string): Promise<void> {
    if (files.length >= limit) return;
    const entries = await readdir(current, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= limit) break;
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && /\.m?js$/i.test(entry.name)) {
        files.push(full);
      }
    }
  }
  await walk(dir);
  return files;
}

function resolveBuildDir(target: string): string {
  const resolved = path.resolve(target);
  if (!existsSync(resolved)) {
    throw new InputError(`pasta não encontrada: ${target}`);
  }
  if (existsSync(path.join(resolved, 'index.html'))) return resolved;
  for (const candidate of ['out', 'dist', 'build']) {
    const dir = path.join(resolved, candidate);
    if (existsSync(path.join(dir, 'index.html'))) return dir;
  }
  throw new InputError(
    `nenhum index.html encontrado em ${target} (nem em out/, dist/ ou build/)`,
  );
}

export async function loadFolderSnapshot(target: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<PageSnapshot> {
  const buildDir = resolveBuildDir(target);
  const html = await readFile(path.join(buildDir, 'index.html'), 'utf8');
  const manifestHref = getManifestHref(html);

  let manifest: Record<string, unknown> | null = null;
  let manifestError: string | null = null;
  if (manifestHref) {
    const file = resolveLocal(buildDir, manifestHref);
    if (!file) {
      manifestError = `o caminho do manifest "${manifestHref}" aponta para fora da pasta de build`;
    } else {
      try {
        const text = await readFile(file, 'utf8');
        try {
          manifest = parseManifest(text);
        } catch (error) {
          manifestError = `manifest em ${manifestHref} não é JSON válido: ${errorMessage(error)}`;
        }
      } catch {
        manifestError = `manifest em ${manifestHref} não encontrado na pasta de build`;
      }
    }
  }

  // Registro: inline + arquivos .js/.mjs do build (limitado para manter a auditoria rápida).
  const inlineScripts = getInlineScripts(html);
  let registration = findServiceWorkerRegistration(inlineScripts);
  let scannedScripts = inlineScripts.length;
  if (!registration.found) {
    let totalBytes = 0;
    for (const file of await listJsFiles(buildDir)) {
      if (totalBytes >= MAX_TOTAL_SCRIPT_BYTES) break;
      try {
        const info = await stat(file);
        if (info.size > MAX_SCRIPT_BYTES) continue;
        const text = await readFile(file, 'utf8');
        scannedScripts += 1;
        totalBytes += text.length;
        const found = findServiceWorkerRegistration([text], { requireUrlLiteral: true });
        if (found.found) {
          registration = found;
          break;
        }
      } catch {
        // arquivo ilegível: ignora
      }
    }
  }

  const candidates: Array<{ label: string; file: string | null }> = [];
  if (registration.url) {
    candidates.push({ label: registration.url, file: resolveLocal(buildDir, registration.url) });
  } else {
    candidates.push(
      { label: 'sw.js', file: path.join(buildDir, 'sw.js') },
      { label: 'service-worker.js', file: path.join(buildDir, 'service-worker.js') },
    );
  }

  let sw: SwInfo = { candidate: candidates[0]?.label ?? null, ok: false, body: null };
  let firstFailure: SwInfo | null = null;
  for (const candidate of candidates) {
    if (!candidate.file) {
      const failure: SwInfo = {
        candidate: candidate.label,
        ok: false,
        error: `${candidate.label} aponta para fora da pasta de build`,
        body: null,
      };
      if (!firstFailure) firstFailure = failure;
      continue;
    }
    try {
      const info = await stat(candidate.file);
      if (!info.isFile()) throw new Error('não é arquivo');
      const text = await readFile(candidate.file, 'utf8');
      if (looksLikeHtml(text, '')) {
        const failure: SwInfo = {
          candidate: candidate.label,
          ok: false,
          error: `${candidate.label} contém HTML; o service worker precisa ser JavaScript`,
          body: null,
        };
        if (!firstFailure) firstFailure = failure;
        continue;
      }
      if (!text.trim()) {
        const failure: SwInfo = {
          candidate: candidate.label,
          ok: false,
          error: `${candidate.label} está vazio`,
          body: null,
        };
        if (!firstFailure) firstFailure = failure;
        continue;
      }
      sw = { candidate: candidate.label, ok: true, body: text };
      break;
    } catch {
      const failure: SwInfo = {
        candidate: candidate.label,
        ok: false,
        error: `${candidate.label} não encontrado na pasta de build`,
        body: null,
      };
      if (!firstFailure) firstFailure = failure;
    }
  }
  if (!sw.ok && firstFailure) sw = firstFailure;

  const icons: Record<string, IconCheck> = {};
  for (const src of manifestIconSrcs(manifest).slice(0, MAX_ICONS)) {
    const file = resolveLocal(buildDir, src);
    if (!file) {
      icons[src] = { ok: false, reason: 'fora da pasta de build' };
      continue;
    }
    try {
      const info = await stat(file);
      if (!info.isFile()) {
        icons[src] = { ok: false, reason: 'não é um arquivo' };
      } else if (info.size === 0) {
        icons[src] = { ok: false, reason: 'arquivo vazio' };
      } else {
        icons[src] = { ok: true };
      }
    } catch {
      icons[src] = { ok: false, reason: 'arquivo ausente' };
    }
  }

  return {
    kind: 'folder',
    target,
    buildDir,
    html,
    manifestHref,
    manifest,
    manifestError,
    icons,
    swRegistration: {
      found: registration.found,
      url: registration.url,
      scannedScripts,
    },
    sw,
    secureContext: null,
  };
}

export { DEFAULT_TIMEOUT_MS };
