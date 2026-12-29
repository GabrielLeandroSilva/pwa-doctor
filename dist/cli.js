#!/usr/bin/env node

// src/cli.ts
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// src/errors.ts
var InputError = class extends Error {
  name = "InputError";
};

// src/loader.ts
import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

// src/html.ts
var NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " "
};
function decodeEntities(value) {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}
function stripComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, "");
}
function parseAttrs(source) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = re.exec(source)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}
function findTags(html, tagName) {
  const clean = stripComments(html);
  const re = new RegExp(`<${tagName}\\b([^>]*)>`, "gi");
  const tags = [];
  let match;
  while ((match = re.exec(clean)) !== null) {
    const raw = match[0];
    tags.push({ raw, attrs: parseAttrs(match[1] ?? "") });
  }
  return tags;
}
function getManifestHref(html) {
  for (const tag of findTags(html, "link")) {
    const rel = (tag.attrs.rel ?? "").toLowerCase().split(/\s+/);
    const href = (tag.attrs.href ?? "").trim();
    if (rel.includes("manifest") && href) return href;
  }
  return null;
}
function getMetaContent(html, name) {
  const wanted = name.toLowerCase();
  for (const tag of findTags(html, "meta")) {
    if ((tag.attrs.name ?? "").toLowerCase() === wanted) {
      const content = (tag.attrs.content ?? "").trim();
      return content.length > 0 ? content : null;
    }
  }
  return null;
}
function hasAppleTouchIcon(html) {
  for (const tag of findTags(html, "link")) {
    const rel = (tag.attrs.rel ?? "").toLowerCase().split(/\s+/);
    const href = (tag.attrs.href ?? "").trim();
    if ((rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed")) && href) {
      return true;
    }
  }
  return false;
}
function getInlineScripts(html) {
  const clean = stripComments(html);
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  const scripts = [];
  let match;
  while ((match = re.exec(clean)) !== null) {
    const attrs = parseAttrs(match[1] ?? "");
    if ((attrs.src ?? "").trim()) continue;
    scripts.push(match[2] ?? "");
  }
  return scripts;
}
function getScriptSources(html) {
  const sources = [];
  for (const tag of findTags(html, "script")) {
    const src = (tag.attrs.src ?? "").trim();
    if (src) sources.push(src);
  }
  return sources;
}
function findServiceWorkerRegistration(texts, options = {}) {
  const callRe = /serviceWorker\s*\.\s*register\s*\(/;
  const urlRe = /serviceWorker\s*\.\s*register\s*\(\s*(['"`])([^'"`]+)\1/;
  for (const text of texts) {
    const withUrl = urlRe.exec(text);
    if (withUrl) return { found: true, url: withUrl[2] ?? null };
    if (!options.requireUrlLiteral && callRe.test(text)) return { found: true, url: null };
  }
  return { found: false, url: null };
}

// src/version.ts
var VERSION = "0.1.0";

// src/loader.ts
var DEFAULT_TIMEOUT_MS = 1e4;
var MAX_SCRIPTS = 12;
var MAX_SCRIPT_BYTES = 15e5;
var MAX_TOTAL_SCRIPT_BYTES = 6e6;
var MAX_ICONS = 12;
var MAX_JS_FILES = 200;
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseManifest(text) {
  const clean = text.replace(/^\uFEFF/, "").trim();
  const parsed = JSON.parse(clean);
  if (!isRecord(parsed)) {
    throw new Error("o manifest precisa ser um objeto JSON");
  }
  return parsed;
}
function looksLikeHtml(text, contentType) {
  if (/text\/html/i.test(contentType)) return true;
  const head = text.trimStart().slice(0, 200).toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}
function isJavaScriptContentType(contentType) {
  return /(?:java|ecma)script/i.test(contentType);
}
function isLocalhostHost(hostname) {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" || host.endsWith(".localhost");
}
async function fetchText(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        accept: "*/*",
        "user-agent": `pwa-doctor/${VERSION}`
      }
    });
    const text = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      url: response.url || url,
      contentType: response.headers.get("content-type") ?? "",
      text
    };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`timeout de ${timeoutMs} ms ao buscar ${url}`);
    }
    const cause = error.cause;
    const detail = cause?.code ?? cause?.message;
    throw new Error(`falha ao buscar ${url}: ${errorMessage(error)}${detail ? ` (${detail})` : ""}`);
  } finally {
    clearTimeout(timer);
  }
}
function describeSwFailure(candidate, response) {
  if (!response.ok) {
    return {
      candidate,
      ok: false,
      status: response.status,
      contentType: response.contentType,
      error: `${candidate} respondeu HTTP ${response.status}`,
      body: null
    };
  }
  const redirected = response.url !== candidate;
  let redirectNote = "";
  if (redirected) {
    try {
      redirectNote = ` (redirecionado para ${new URL(response.url).pathname})`;
    } catch {
      redirectNote = " (ap\xF3s redirecionamento)";
    }
  }
  if (looksLikeHtml(response.text, response.contentType)) {
    return {
      candidate,
      ok: false,
      status: response.status,
      contentType: response.contentType,
      error: `${candidate} devolveu HTML${redirectNote} com Content-Type "${response.contentType || "ausente"}"; o service worker precisa ser servido como JavaScript`,
      body: null
    };
  }
  if (!isJavaScriptContentType(response.contentType)) {
    return {
      candidate,
      ok: false,
      status: response.status,
      contentType: response.contentType,
      error: `${candidate} respondeu com Content-Type "${response.contentType || "ausente"}"; o navegador exige um tipo JavaScript (ex.: application/javascript)`,
      body: null
    };
  }
  if (!response.text.trim()) {
    return {
      candidate,
      ok: false,
      status: response.status,
      contentType: response.contentType,
      error: `${candidate} est\xE1 vazio`,
      body: null
    };
  }
  return null;
}
function iconReason(response) {
  if (!response.ok) return `HTTP ${response.status}`;
  if (looksLikeHtml(response.text, response.contentType)) return `devolveu HTML (${response.contentType || "sem Content-Type"})`;
  if (response.text.length === 0) return "arquivo vazio";
  return void 0;
}
function manifestIconSrcs(manifest) {
  if (!manifest || !Array.isArray(manifest.icons)) return [];
  const seen = /* @__PURE__ */ new Set();
  for (const icon of manifest.icons) {
    if (isRecord(icon) && typeof icon.src === "string" && icon.src.trim()) {
      seen.add(icon.src.trim());
    }
  }
  return [...seen];
}
async function loadUrlSnapshot(target, timeoutMs = DEFAULT_TIMEOUT_MS) {
  let initialUrl;
  try {
    initialUrl = new URL(target);
  } catch {
    throw new InputError(`URL inv\xE1lida: "${target}"`);
  }
  if (initialUrl.protocol !== "http:" && initialUrl.protocol !== "https:") {
    throw new InputError(`URL inv\xE1lida: "${target}" (use http:// ou https://)`);
  }
  let page;
  try {
    page = await fetchText(initialUrl.href, timeoutMs);
  } catch (error) {
    throw new InputError(`n\xE3o foi poss\xEDvel carregar ${target}: ${errorMessage(error)}`);
  }
  if (!page.ok) {
    throw new InputError(`n\xE3o foi poss\xEDvel carregar ${target}: HTTP ${page.status}`);
  }
  const pageUrl = page.url;
  const pageOrigin = new URL(pageUrl).origin;
  const html = page.text;
  const manifestHref = getManifestHref(html);
  let manifest = null;
  let manifestError = null;
  let manifestUrl;
  if (manifestHref) {
    try {
      manifestUrl = new URL(manifestHref, pageUrl).href;
    } catch {
      manifestError = `href do manifest inv\xE1lido: "${manifestHref}"`;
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
            manifestError = `manifest em ${manifestHref} n\xE3o \xE9 JSON v\xE1lido: ${errorMessage(error)}`;
          }
        }
      } catch (error) {
        manifestError = `n\xE3o foi poss\xEDvel carregar o manifest ${manifestHref}: ${errorMessage(error)}`;
      }
    }
  }
  const inlineScripts = getInlineScripts(html);
  let registration = findServiceWorkerRegistration(inlineScripts);
  let scannedScripts = inlineScripts.length;
  if (!registration.found) {
    const seen = /* @__PURE__ */ new Set();
    const scriptUrls = [];
    for (const src of getScriptSources(html)) {
      try {
        const url = new URL(src, pageUrl);
        if (url.origin !== pageOrigin) continue;
        if (!seen.has(url.href)) {
          seen.add(url.href);
          scriptUrls.push(url.href);
        }
      } catch {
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
      }
    }
  }
  const candidates = [];
  if (registration.url) {
    try {
      candidates.push(new URL(registration.url, pageUrl).href);
    } catch {
    }
  }
  if (candidates.length === 0) {
    candidates.push(new URL("/sw.js", pageUrl).href, new URL("/service-worker.js", pageUrl).href);
  }
  let sw = { candidate: candidates[0] ?? null, ok: false, body: null };
  let firstFailure = null;
  for (const candidate of candidates) {
    let response;
    try {
      response = await fetchText(candidate, timeoutMs);
    } catch (error) {
      const failure2 = { candidate, ok: false, error: errorMessage(error), body: null };
      if (!firstFailure) firstFailure = failure2;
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
        body: response.text
      };
      break;
    }
    if (!firstFailure) firstFailure = failure;
  }
  if (!sw.ok && firstFailure) sw = firstFailure;
  const icons = {};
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
  const secureContext = finalUrl.protocol === "https:" || isLocalhostHost(finalUrl.hostname);
  return {
    kind: "url",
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
      scannedScripts
    },
    sw,
    secureContext
  };
}
function resolveLocal(buildDir, href) {
  const raw = href.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  let clean = raw.split(/[?#]/)[0] ?? "";
  try {
    clean = decodeURIComponent(clean);
  } catch {
  }
  const joined = clean.startsWith("/") ? path.join(buildDir, clean.slice(1)) : path.join(buildDir, clean);
  const relative = path.relative(buildDir, joined);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return joined;
}
async function listJsFiles(dir, limit = MAX_JS_FILES) {
  const files = [];
  async function walk(current) {
    if (files.length >= limit) return;
    const entries = await readdir(current, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= limit) break;
      if (entry.name === "node_modules" || entry.name === ".git") continue;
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
function resolveBuildDir(target) {
  const resolved = path.resolve(target);
  if (!existsSync(resolved)) {
    throw new InputError(`pasta n\xE3o encontrada: ${target}`);
  }
  if (existsSync(path.join(resolved, "index.html"))) return resolved;
  for (const candidate of ["out", "dist", "build"]) {
    const dir = path.join(resolved, candidate);
    if (existsSync(path.join(dir, "index.html"))) return dir;
  }
  throw new InputError(
    `nenhum index.html encontrado em ${target} (nem em out/, dist/ ou build/)`
  );
}
async function loadFolderSnapshot(target, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const buildDir = resolveBuildDir(target);
  const html = await readFile(path.join(buildDir, "index.html"), "utf8");
  const manifestHref = getManifestHref(html);
  let manifest = null;
  let manifestError = null;
  if (manifestHref) {
    const file = resolveLocal(buildDir, manifestHref);
    if (!file) {
      manifestError = `o caminho do manifest "${manifestHref}" aponta para fora da pasta de build`;
    } else {
      try {
        const text = await readFile(file, "utf8");
        try {
          manifest = parseManifest(text);
        } catch (error) {
          manifestError = `manifest em ${manifestHref} n\xE3o \xE9 JSON v\xE1lido: ${errorMessage(error)}`;
        }
      } catch {
        manifestError = `manifest em ${manifestHref} n\xE3o encontrado na pasta de build`;
      }
    }
  }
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
        const text = await readFile(file, "utf8");
        scannedScripts += 1;
        totalBytes += text.length;
        const found = findServiceWorkerRegistration([text], { requireUrlLiteral: true });
        if (found.found) {
          registration = found;
          break;
        }
      } catch {
      }
    }
  }
  const candidates = [];
  if (registration.url) {
    candidates.push({ label: registration.url, file: resolveLocal(buildDir, registration.url) });
  } else {
    candidates.push(
      { label: "sw.js", file: path.join(buildDir, "sw.js") },
      { label: "service-worker.js", file: path.join(buildDir, "service-worker.js") }
    );
  }
  let sw = { candidate: candidates[0]?.label ?? null, ok: false, body: null };
  let firstFailure = null;
  for (const candidate of candidates) {
    if (!candidate.file) {
      const failure = {
        candidate: candidate.label,
        ok: false,
        error: `${candidate.label} aponta para fora da pasta de build`,
        body: null
      };
      if (!firstFailure) firstFailure = failure;
      continue;
    }
    try {
      const info = await stat(candidate.file);
      if (!info.isFile()) throw new Error("n\xE3o \xE9 arquivo");
      const text = await readFile(candidate.file, "utf8");
      if (looksLikeHtml(text, "")) {
        const failure = {
          candidate: candidate.label,
          ok: false,
          error: `${candidate.label} cont\xE9m HTML; o service worker precisa ser JavaScript`,
          body: null
        };
        if (!firstFailure) firstFailure = failure;
        continue;
      }
      if (!text.trim()) {
        const failure = {
          candidate: candidate.label,
          ok: false,
          error: `${candidate.label} est\xE1 vazio`,
          body: null
        };
        if (!firstFailure) firstFailure = failure;
        continue;
      }
      sw = { candidate: candidate.label, ok: true, body: text };
      break;
    } catch {
      const failure = {
        candidate: candidate.label,
        ok: false,
        error: `${candidate.label} n\xE3o encontrado na pasta de build`,
        body: null
      };
      if (!firstFailure) firstFailure = failure;
    }
  }
  if (!sw.ok && firstFailure) sw = firstFailure;
  const icons = {};
  for (const src of manifestIconSrcs(manifest).slice(0, MAX_ICONS)) {
    const file = resolveLocal(buildDir, src);
    if (!file) {
      icons[src] = { ok: false, reason: "fora da pasta de build" };
      continue;
    }
    try {
      const info = await stat(file);
      if (!info.isFile()) {
        icons[src] = { ok: false, reason: "n\xE3o \xE9 um arquivo" };
      } else if (info.size === 0) {
        icons[src] = { ok: false, reason: "arquivo vazio" };
      } else {
        icons[src] = { ok: true };
      }
    } catch {
      icons[src] = { ok: false, reason: "arquivo ausente" };
    }
  }
  return {
    kind: "folder",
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
      scannedScripts
    },
    sw,
    secureContext: null
  };
}

// src/rules.ts
var isRecord2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var nonEmptyString = (value) => typeof value === "string" && value.trim().length > 0;
var pass = (message) => ({ status: "pass", message });
var fail = (message, hint) => ({ status: "fail", message, hint });
var skip = (message) => ({ status: "skip", message });
var SKIP_MANIFEST = "manifest ausente ou inv\xE1lido \u2014 regra n\xE3o avaliada";
var SKIP_SW = "service worker indispon\xEDvel \u2014 regra n\xE3o avaliada";
function manifestOf(ctx) {
  return ctx.manifest;
}
function iconsOf(manifest) {
  return Array.isArray(manifest.icons) ? manifest.icons : [];
}
function iconHasSize(icon, size) {
  if (!isRecord2(icon) || !nonEmptyString(icon.src)) return false;
  if (!nonEmptyString(icon.sizes)) return false;
  const tokens = icon.sizes.trim().toLowerCase().split(/\s+/);
  return tokens.includes(size) || tokens.includes("any");
}
function hasMaskableIcon(icons) {
  return icons.some((icon) => {
    if (!isRecord2(icon) || !nonEmptyString(icon.src)) return false;
    if (!nonEmptyString(icon.purpose)) return false;
    return icon.purpose.trim().toLowerCase().split(/\s+/).includes("maskable");
  });
}
function isValidColor(value) {
  if (!nonEmptyString(value)) return false;
  const color = value.trim();
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) return true;
  if (/^(?:rgb|rgba|hsl|hsla)\(\s*[^)]+\)$/i.test(color)) return true;
  return /^[a-z]+$/i.test(color);
}
function validateColorRule(key) {
  return (ctx) => {
    const manifest = manifestOf(ctx);
    if (!manifest) return skip(SKIP_MANIFEST);
    const value = manifest[key];
    if (value === void 0 || value === null || value === "") {
      return fail(
        `"${key}" ausente no manifest.`,
        `Defina "${key}" com uma cor CSS, ex.: "#4f46e5".`
      );
    }
    if (!isValidColor(value)) {
      return fail(
        `"${key}" inv\xE1lido no manifest: ${JSON.stringify(value)}.`,
        'Use uma cor CSS v\xE1lida, ex.: "#4f46e5", "rgb(79 70 229)" ou "rebeccapurple".'
      );
    }
    return pass();
  };
}
function manifestFieldRule(field, message, hint) {
  return (ctx) => {
    const manifest = manifestOf(ctx);
    if (!manifest) return skip(SKIP_MANIFEST);
    return nonEmptyString(manifest[field]) ? pass() : fail(message, hint);
  };
}
function manifestExists(ctx) {
  if (!ctx.manifestHref) {
    return fail(
      'Nenhum <link rel="manifest"> encontrado no HTML.',
      'Adicione <link rel="manifest" href="/manifest.webmanifest"> no <head>.'
    );
  }
  if (ctx.manifestError) {
    return fail(
      ctx.manifestError,
      "Corrija o caminho ou o JSON do manifest e garanta que ele responda 200."
    );
  }
  if (!ctx.manifest) {
    return fail("Manifest n\xE3o foi carregado.", 'Verifique o <link rel="manifest"> e o arquivo.');
  }
  return pass(`${ctx.manifestHref} carregado`);
}
function startUrlRule(ctx) {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const start = manifest.start_url;
  if (!nonEmptyString(start)) {
    return fail(
      "start_url ausente no manifest.",
      'Defina "start_url": "/" (ou uma rota do pr\xF3prio app).'
    );
  }
  const value = start.trim();
  if (ctx.kind === "url" && ctx.pageUrl && ctx.manifestUrl) {
    try {
      const resolved = new URL(value, ctx.manifestUrl);
      const page = new URL(ctx.pageUrl);
      if (resolved.origin !== page.origin) {
        return fail(
          `start_url aponta para outra origem (${resolved.origin}); use um caminho do pr\xF3prio app.`,
          'Use um caminho relativo, ex.: "start_url": "/" ou "/app".'
        );
      }
    } catch {
      return fail(`start_url inv\xE1lida: "${value}".`, 'Use um caminho como "/" ou uma URL do mesmo site.');
    }
    return pass();
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return fail(
      `start_url aponta para uma URL absoluta ("${value}").`,
      'No modo pasta use um caminho do mesmo site, ex.: "start_url": "/".'
    );
  }
  return pass();
}
function displayRule(ctx) {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const raw = manifest.display;
  const display = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!display) {
    return fail(
      "display ausente no manifest.",
      'Defina "display": "standalone" (ou "fullscreen"/"minimal-ui").'
    );
  }
  if (!["standalone", "fullscreen", "minimal-ui"].includes(display)) {
    return fail(
      `display "${display}" n\xE3o \xE9 um modo instal\xE1vel.`,
      'Use "display": "standalone" ou "fullscreen".'
    );
  }
  return pass();
}
function iconSizeRule(size, label, hint) {
  return (ctx) => {
    const manifest = manifestOf(ctx);
    if (!manifest) return skip(SKIP_MANIFEST);
    const icons = iconsOf(manifest);
    if (icons.some((icon) => iconHasSize(icon, size))) return pass();
    return fail(`Nenhum \xEDcone ${label} declarado no manifest.`, hint);
  };
}
function maskableRule(ctx) {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const icons = iconsOf(manifest);
  if (hasMaskableIcon(icons)) return pass();
  return fail(
    'Nenhum \xEDcone com purpose "maskable" no manifest.',
    'Adicione um \xEDcone 512\xD7512 com "purpose": "maskable" (com \xE1rea de seguran\xE7a).'
  );
}
function iconFilesRule(ctx) {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const icons = iconsOf(manifest);
  if (icons.length === 0) return skip("manifest sem \xEDcones para verificar");
  const broken = [];
  for (const entry of icons) {
    if (!isRecord2(entry) || !nonEmptyString(entry.src)) {
      broken.push('entrada de \xEDcone sem "src"');
      continue;
    }
    const src = entry.src.trim();
    const check = ctx.icons[src];
    if (!check || !check.ok) {
      broken.push(`${src} (${check?.reason ?? "n\xE3o verificado"})`);
    }
  }
  if (broken.length === 0) return pass();
  const unique = [...new Set(broken)];
  const extra = unique.length > 3 ? ` (+${unique.length - 3})` : "";
  return fail(
    `${unique.length} de ${icons.length} \xEDcone(s) n\xE3o carregam: ${unique.slice(0, 3).join("; ")}${extra}`,
    'Corrija o "src" de cada \xEDcone para um arquivo existente e servido com status 200.'
  );
}
function screenshotsRule(ctx) {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const shots = manifest.screenshots;
  if (!Array.isArray(shots) || shots.length === 0) {
    return fail(
      "Nenhum screenshot declarado no manifest.",
      'Adicione "screenshots" com "src", "sizes" (ex.: "1280x720") e "type" para habilitar a instala\xE7\xE3o rica.'
    );
  }
  const valid = shots.some((shot) => {
    if (!isRecord2(shot) || !nonEmptyString(shot.src)) return false;
    if (!nonEmptyString(shot.sizes)) return false;
    return shot.sizes.trim().split(/\s+/).some((token) => /^\d+x\d+$/i.test(token));
  });
  if (!valid) {
    return fail(
      'screenshots sem "src" e "sizes" (LARGURAxALTURA) v\xE1lidos.',
      'Cada screenshot precisa de "src" e "sizes" no formato "1280x720".'
    );
  }
  return pass();
}
function dirRule(ctx) {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const dir = manifest.dir;
  if (!nonEmptyString(dir)) {
    return fail(
      'Sem "dir" no manifest (o padr\xE3o \xE9 ltr).',
      'Adicione "dir": "ltr" (ou "rtl"/"auto").'
    );
  }
  const value = dir.trim().toLowerCase();
  if (!["ltr", "rtl", "auto"].includes(value)) {
    return fail(`dir inv\xE1lido no manifest: "${dir}".`, 'Use "ltr", "rtl" ou "auto".');
  }
  return pass();
}
function langRule(ctx) {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  return nonEmptyString(manifest.lang) ? pass() : fail('Sem "lang" no manifest.', 'Adicione "lang": "pt-BR" (ou o idioma do app).');
}
function httpsRule(ctx) {
  if (ctx.kind === "folder") {
    return skip("modo pasta n\xE3o avalia protocolo; publique o build em HTTPS");
  }
  if (ctx.secureContext) return pass();
  return fail(
    `A URL n\xE3o est\xE1 em HTTPS (${ctx.pageUrl ?? ctx.target}).`,
    "Service worker e instala\xE7\xE3o exigem HTTPS (ou localhost). Publique em HTTPS e audite a URL final."
  );
}
function viewportRule(ctx) {
  const content = getMetaContent(ctx.html, "viewport");
  if (!content) {
    return fail(
      "Meta viewport ausente.",
      'Inclua <meta name="viewport" content="width=device-width, initial-scale=1"> no <head>.'
    );
  }
  if (!/width\s*=\s*device-width/i.test(content)) {
    return fail(
      `Meta viewport sem width=device-width (content="${content}").`,
      'Use <meta name="viewport" content="width=device-width, initial-scale=1">.'
    );
  }
  return pass();
}
function appleTouchIconRule(ctx) {
  if (hasAppleTouchIcon(ctx.html)) return pass();
  return fail(
    'Nenhum <link rel="apple-touch-icon"> encontrado.',
    'Adicione <link rel="apple-touch-icon" href="/icons/icon-192.png"> no <head> (iOS ignora o \xEDcone do manifest para a home).'
  );
}
function metaThemeColorRule(ctx) {
  const content = getMetaContent(ctx.html, "theme-color");
  if (content) return pass();
  return fail(
    "Meta theme-color ausente.",
    'Inclua <meta name="theme-color" content="#4f46e5"> no <head>.'
  );
}
function swRegisteredRule(ctx) {
  if (ctx.swRegistration.found) {
    return pass(
      ctx.swRegistration.url ? `registro encontrado para ${ctx.swRegistration.url}` : "chamada de registro encontrada"
    );
  }
  return fail(
    `Nenhuma chamada serviceWorker.register(...) encontrada no HTML/scripts analisados (${ctx.swRegistration.scannedScripts} script(s)); o registro pode ser din\xE2mico \u2014 confirme em DevTools > Application > Service Workers.`,
    'Registre no client: navigator.serviceWorker.register("/sw.js") (ou confirme o registro no navegador).'
  );
}
function swAvailableRule(ctx) {
  if (ctx.sw.ok && ctx.sw.body !== null) {
    return pass(`service worker servido em ${ctx.sw.candidate ?? "sw.js"}`);
  }
  return fail(
    ctx.sw.error ?? "service worker n\xE3o encontrado.",
    "Sirva o service worker em /sw.js como JavaScript p\xFAblico (status 200, Content-Type de JavaScript, sem redirecionar para login/HTML)."
  );
}
function swContentRule(patterns, what, hint) {
  return (ctx) => {
    if (!ctx.sw.ok || ctx.sw.body === null) return skip(SKIP_SW);
    if (patterns.some((pattern) => pattern.test(ctx.sw.body ?? ""))) return pass();
    return fail(`O service worker n\xE3o ${what}.`, hint);
  };
}
var PRECACHE_PATTERNS = [
  /precacheAndRoute/,
  /__WB_MANIFEST/,
  /precache\(/i,
  /cache\.addAll\s*\(/,
  /\.addAll\s*\(/
];
var NAVIGATION_PATTERNS = [
  /NavigationRoute/,
  /createHandlerBoundToURL/,
  /mode\s*===?\s*['"]navigate['"]/,
  /registerRoute\s*\(\s*['"`]\/['"`]/,
  /addEventListener\s*\(\s*['"`]fetch['"`][\s\S]*?respondWith/
];
var OFFLINE_FALLBACK_PATTERNS = [
  /setCatchHandler/,
  /offlineFallback/i,
  /offline[-_ ]?(?:page|fallback|html)/i,
  /['"`][^'"`]*offline[^'"`]*['"`]/i
];
var SPECS = [
  {
    id: "manifest/exists",
    title: "Manifest presente e v\xE1lido",
    severity: "error",
    why: "Sem um manifest o navegador n\xE3o sabe nome, \xEDcone, start_url e display; o app n\xE3o \xE9 instal\xE1vel. Manifest quebrado (404, HTML ou JSON inv\xE1lido) tem o mesmo efeito.",
    fix: 'Declare <link rel="manifest" href="/manifest.webmanifest"> no <head> e sirva o arquivo com status 200 e JSON v\xE1lido.',
    example: '<link rel="manifest" href="/manifest.webmanifest">',
    run: manifestExists
  },
  {
    id: "manifest/name",
    title: "Campo name",
    severity: "error",
    why: "name \xE9 o nome completo do app exibido na instala\xE7\xE3o e nas telas do sistema; \xE9 um dos campos exigidos para instalar.",
    fix: 'Adicione "name" com o nome do app no manifest.',
    example: '"name": "Meu App"',
    run: manifestFieldRule(
      "name",
      '"name" ausente ou vazio no manifest.',
      'Adicione "name": "Nome do seu app" no manifest.'
    )
  },
  {
    id: "manifest/short-name",
    title: "Campo short_name",
    severity: "warning",
    why: "short_name \xE9 o r\xF3tulo curto exibido abaixo do \xEDcone na home screen; sem ele o sistema corta o name.",
    fix: 'Adicione "short_name" com at\xE9 ~12 caracteres.',
    example: '"short_name": "Meu App"',
    run: manifestFieldRule(
      "short_name",
      '"short_name" ausente ou vazio no manifest.',
      'Adicione "short_name" com um nome curto (at\xE9 ~12 caracteres).'
    )
  },
  {
    id: "manifest/start-url",
    title: "Campo start_url",
    severity: "error",
    why: "start_url define a URL aberta ao tocar no \xEDcone; ausente ou fora da origem quebra a instala\xE7\xE3o ou abre outra p\xE1gina.",
    fix: 'Defina "start_url": "/" (ou uma rota do mesmo app).',
    example: '"start_url": "/"',
    run: startUrlRule
  },
  {
    id: "manifest/display",
    title: "Modo display instal\xE1vel",
    severity: "error",
    why: 'display define a janela ao abrir o app instalado; "browser" n\xE3o d\xE1 apar\xEAncia de app e n\xE3o conta como modo instal\xE1vel.',
    fix: 'Use "display": "standalone" (ou "fullscreen"/"minimal-ui").',
    example: '"display": "standalone"',
    run: displayRule
  },
  {
    id: "manifest/icons-192",
    title: "\xCDcone 192\xD7192",
    severity: "error",
    why: "Chrome e Android exigem um \xEDcone de 192\xD7192 para instalar o PWA e exibi-lo na home screen.",
    fix: 'Inclua pelo menos um \xEDcone com "sizes": "192x192" e "src" v\xE1lido.',
    example: '{ "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" }',
    run: iconSizeRule(
      "192x192",
      "192\xD7192",
      'Adicione um \xEDcone PNG 192\xD7192 em "icons" com "sizes": "192x192".'
    )
  },
  {
    id: "manifest/icons-512",
    title: "\xCDcone 512\xD7512",
    severity: "error",
    why: "O \xEDcone de 512\xD7512 \xE9 usado na splash screen e no prompt de instala\xE7\xE3o do Chrome/Android.",
    fix: 'Inclua pelo menos um \xEDcone com "sizes": "512x512" e "src" v\xE1lido.',
    example: '{ "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" }',
    run: iconSizeRule(
      "512x512",
      "512\xD7512",
      'Adicione um \xEDcone PNG 512\xD7512 em "icons" com "sizes": "512x512".'
    )
  },
  {
    id: "manifest/maskable-icon",
    title: "\xCDcone maskable",
    severity: "warning",
    why: "Android recorta \xEDcones em c\xEDrculos/squircles; sem um \xEDcone maskable o \xEDcone pode aparecer cortado ou com bordas.",
    fix: 'Adicione um \xEDcone 512\xD7512 com "purpose": "maskable" (com \xE1rea de seguran\xE7a).',
    example: '{ "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }',
    run: maskableRule
  },
  {
    id: "manifest/theme-color",
    title: "Campo theme_color",
    severity: "warning",
    why: "theme_color colore a barra do sistema em apps instalados; ausente ou inv\xE1lido deixa a janela sem identidade.",
    fix: 'Defina "theme_color" com uma cor CSS v\xE1lida.',
    example: '"theme_color": "#4f46e5"',
    run: validateColorRule("theme_color")
  },
  {
    id: "manifest/background-color",
    title: "Campo background_color",
    severity: "warning",
    why: "background_color \xE9 usado na splash screen enquanto o app carrega; ausente ou inv\xE1lido gera uma splash sem cor definida.",
    fix: 'Defina "background_color" com uma cor CSS v\xE1lida.',
    example: '"background_color": "#ffffff"',
    run: validateColorRule("background_color")
  },
  {
    id: "manifest/id",
    title: "Campo id",
    severity: "warning",
    why: "id d\xE1 identidade est\xE1vel ao PWA; sem ele o navegador usa start_url e a instala\xE7\xE3o pode duplicar se a URL mudar.",
    fix: 'Adicione "id": "/" (ou um caminho est\xE1vel).',
    example: '"id": "/"',
    run: manifestFieldRule(
      "id",
      'Manifest sem "id" est\xE1vel.',
      'Adicione "id": "/" (ou um caminho est\xE1vel) no manifest.'
    )
  },
  {
    id: "manifest/lang",
    title: "Campo lang",
    severity: "warning",
    why: "lang informa o idioma do app; ajuda leitores de tela, tradu\xE7\xE3o autom\xE1tica e busca.",
    fix: 'Adicione "lang" com o c\xF3digo do idioma.',
    example: '"lang": "pt-BR"',
    run: langRule
  },
  {
    id: "manifest/dir",
    title: "Campo dir",
    severity: "info",
    why: "dir declara a dire\xE7\xE3o do texto (ltr, rtl ou auto); o padr\xE3o \xE9 ltr, mas declarar evita ambiguidade em apps bil\xEDngues.",
    fix: 'Adicione "dir": "ltr" (ou "rtl"/"auto").',
    example: '"dir": "ltr"',
    run: dirRule
  },
  {
    id: "manifest/screenshots",
    title: "Screenshots para instala\xE7\xE3o rica",
    severity: "warning",
    why: "screenshots com src e sizes alimentam o prompt de instala\xE7\xE3o com imagens (Chrome/Android e desktop); sem eles o navegador mostra s\xF3 o \xEDcone.",
    fix: 'Adicione "screenshots" com "src", "sizes" (ex.: "1280x720") e "type".',
    example: '{ "src": "/screenshots/home.png", "sizes": "1280x720", "type": "image/png" }',
    run: screenshotsRule
  },
  {
    id: "manifest/icon-files",
    title: "Arquivos de \xEDcone carregam",
    severity: "warning",
    why: "\xCDcone declarado que retorna 404, HTML ou n\xE3o existe no build n\xE3o aparece na instala\xE7\xE3o nem na splash screen.",
    fix: 'Confira se cada "src" em "icons" existe no build e responde 200 com imagem.',
    example: "GET /icons/icon-192.png \u2192 200 image/png",
    run: iconFilesRule
  },
  {
    id: "install/https",
    title: "HTTPS (ou localhost)",
    severity: "error",
    why: "Service worker e instala\xE7\xE3o de PWA s\xF3 funcionam em HTTPS (ou localhost); em HTTP o navegador bloqueia o registro.",
    fix: "Publique em HTTPS (Vercel, Netlify, Cloudflare Pages etc.) e audite a URL final.",
    example: "https://meu-app.vercel.app",
    run: httpsRule
  },
  {
    id: "install/viewport",
    title: "Meta viewport",
    severity: "error",
    why: 'Sem <meta name="viewport" content="width=device-width"> a p\xE1gina renderiza como desktop no celular e falha nos requisitos de PWA.',
    fix: "Inclua a meta viewport com width=device-width no <head>.",
    example: '<meta name="viewport" content="width=device-width, initial-scale=1">',
    run: viewportRule
  },
  {
    id: "install/apple-touch-icon",
    title: "\xCDcone para iOS",
    severity: "warning",
    why: "O iOS n\xE3o usa o \xEDcone do manifest para a home screen; sem apple-touch-icon o atalho fica com um print da p\xE1gina.",
    fix: 'Adicione <link rel="apple-touch-icon" href="/icons/icon-192.png"> no <head>.',
    example: '<link rel="apple-touch-icon" href="/icons/icon-192.png">',
    run: appleTouchIconRule
  },
  {
    id: "install/theme-color",
    title: "Meta theme-color",
    severity: "warning",
    why: 'O <meta name="theme-color"> colore a barra do navegador no Android e \xE9 usado por alguns navegadores como requisito de instala\xE7\xE3o.',
    fix: 'Inclua <meta name="theme-color" content="#4f46e5"> no <head>.',
    example: '<meta name="theme-color" content="#4f46e5">',
    run: metaThemeColorRule
  },
  {
    id: "sw/registered",
    title: "Service worker registrado",
    severity: "warning",
    why: "O service worker s\xF3 ativa offline se for registrado; a auditoria est\xE1tica pode n\xE3o enxergar registro din\xE2mico feito por bundlers.",
    fix: 'Registre no client (navigator.serviceWorker.register("/sw.js")) ou confirme em DevTools > Application > Service Workers.',
    example: "navigator.serviceWorker.register('/sw.js')",
    run: swRegisteredRule
  },
  {
    id: "sw/available",
    title: "Service worker servido como JavaScript",
    severity: "error",
    why: "O service worker precisa responder 200 com JavaScript (MIME de JS, corpo n\xE3o vazio); HTML/redirecionamento para login ou Content-Type errado fazem o navegador rejeitar o registro.",
    fix: "Sirva /sw.js como JavaScript p\xFAblico, sem redirecionar para login/HTML e com Content-Type application/javascript.",
    example: "GET /sw.js \u2192 200 application/javascript",
    run: swAvailableRule
  },
  {
    id: "sw/precache",
    title: "Precache do app shell",
    severity: "warning",
    why: "Sem precache do app shell (HTML, JS, CSS, \xEDcones) o app n\xE3o abre offline mesmo com o service worker ativo.",
    fix: "Precacheie o app shell no evento install (ex.: cache.addAll([...]) ou workbox precacheAndRoute).",
    example: "caches.open('app-v1').then((cache) => cache.addAll(['/', '/index.html']))",
    run: swContentRule(
      PRECACHE_PATTERNS,
      "faz precache do app shell (cache.addAll, precacheAndRoute etc.)",
      "Precacheie o app shell no evento install (ex.: cache.addAll([...]) ou workbox precacheAndRoute)."
    )
  },
  {
    id: "sw/navigation-strategy",
    title: "Estrat\xE9gia para navega\xE7\xE3o",
    severity: "warning",
    why: 'Navega\xE7\xF5es (request.mode === "navigate") precisam de estrat\xE9gia no fetch; sem isso abrir ou recarregar offline cai na p\xE1gina de erro do navegador.',
    fix: 'Trate navega\xE7\xE3o no fetch (mode === "navigate", NavigationRoute ou registerRoute("/")).',
    example: "if (event.request.mode === 'navigate') { event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html'))); }",
    run: swContentRule(
      NAVIGATION_PATTERNS,
      'trata requisi\xE7\xF5es de navega\xE7\xE3o no fetch (mode === "navigate", NavigationRoute ou registerRoute("/"))',
      'Trate navega\xE7\xE3o no fetch: verifique event.request.mode === "navigate" ou use NavigationRoute/registerRoute("/") (workbox).'
    )
  },
  {
    id: "sw/offline-fallback",
    title: "Fallback offline",
    severity: "warning",
    why: "Um fallback offline garante uma p\xE1gina amig\xE1vel quando uma rota n\xE3o est\xE1 em cache; sem ele o usu\xE1rio v\xEA o erro do navegador.",
    fix: 'Adicione um offline.html ao precache e responda com caches.match("/offline.html") quando a rede falhar.',
    example: "fetch(event.request).catch(() => caches.match('/offline.html'))",
    run: swContentRule(
      OFFLINE_FALLBACK_PATTERNS,
      'tem fallback offline (ex.: setCatchHandler ou caches.match("/offline.html"))',
      'Adicione offline.html ao precache e use caches.match("/offline.html") como fallback (ou setCatchHandler no workbox).'
    )
  }
];
var RULES = SPECS.map((spec) => ({
  id: spec.id,
  title: spec.title,
  severity: spec.severity,
  docs: {
    why: spec.why,
    fix: spec.fix,
    ...spec.example ? { example: spec.example } : {}
  },
  run: spec.run
}));

// src/audit.ts
function summarize(results) {
  const summary = { errors: 0, warnings: 0, infos: 0, passed: 0, skipped: 0 };
  for (const result of results) {
    if (result.status === "pass") {
      summary.passed += 1;
    } else if (result.status === "skip") {
      summary.skipped += 1;
    } else if (result.severity === "error") {
      summary.errors += 1;
    } else if (result.severity === "warning") {
      summary.warnings += 1;
    } else {
      summary.infos += 1;
    }
  }
  return summary;
}
async function audit(target, options = {}) {
  const value = target.trim();
  if (!value) throw new InputError("informe uma URL ou pasta");
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value);
  if (scheme && !/^https?$/i.test(scheme[1] ?? "")) {
    throw new InputError(`URL inv\xE1lida: "${value}" (use http:// ou https://)`);
  }
  const isUrl = Boolean(scheme);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const snapshot = isUrl ? await loadUrlSnapshot(value, timeoutMs) : await loadFolderSnapshot(value, timeoutMs);
  const results = RULES.map((rule) => {
    let outcome;
    try {
      outcome = rule.run(snapshot);
    } catch (error) {
      outcome = {
        status: "fail",
        message: `erro interno ao avaliar a regra: ${error instanceof Error ? error.message : String(error)}`
      };
    }
    const result = {
      id: rule.id,
      title: rule.title,
      severity: rule.severity,
      status: outcome.status
    };
    if (outcome.message) result.message = outcome.message;
    if (outcome.hint) result.hint = outcome.hint;
    return result;
  });
  const report = {
    tool: "pwa-doctor",
    version: VERSION,
    kind: snapshot.kind,
    target: snapshot.target,
    ...snapshot.pageUrl ? { pageUrl: snapshot.pageUrl } : {},
    summary: summarize(results),
    results
  };
  return report;
}

// src/report.ts
var ANSI = {
  reset: "\x1B[0m",
  bold: "\x1B[1m",
  dim: "\x1B[2m",
  red: "\x1B[31m",
  green: "\x1B[32m",
  yellow: "\x1B[33m",
  cyan: "\x1B[36m"
};
function paint(code, text, enabled) {
  return enabled ? `${code}${text}${ANSI.reset}` : text;
}
function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}
function severityLabel(severity) {
  return severity === "warning" ? "warning" : severity;
}
function symbolFor(result) {
  if (result.status === "pass") return "\u2714";
  if (result.status === "skip") return "\u2013";
  if (result.severity === "error") return "\u2716";
  if (result.severity === "warning") return "\u26A0";
  return "\u2139";
}
function colorFor(result) {
  if (result.status === "pass") return ANSI.green;
  if (result.status === "skip") return ANSI.dim;
  if (result.severity === "error") return ANSI.red;
  if (result.severity === "warning") return ANSI.yellow;
  return ANSI.cyan;
}
function failureBlock(result, color) {
  const symbol = paint(colorFor(result), symbolFor(result), color);
  const id = paint(ANSI.bold, result.id, color);
  const label = paint(ANSI.dim, `(${severityLabel(result.severity)})`, color);
  const lines = [`${symbol} ${id} ${label}`];
  if (result.message) lines.push(`  ${result.message}`);
  if (result.hint) lines.push(`  ${paint(ANSI.cyan, "\u2192", color)} ${result.hint}`);
  return lines;
}
function formatTerminal(report, options) {
  const { color, verbose } = options;
  const lines = [];
  const target = report.pageUrl ?? report.target;
  lines.push(
    `${paint(ANSI.bold, `pwa-doctor ${report.version}`, color)} ${paint(ANSI.dim, "\xB7", color)} ${target}`
  );
  lines.push("");
  const failures = report.results.filter((result) => result.status === "fail");
  if (verbose) {
    for (const result of report.results) {
      const symbol = paint(colorFor(result), symbolFor(result), color);
      const id = paint(ANSI.bold, result.id, color);
      if (result.status === "fail") {
        const label = paint(ANSI.dim, `(${severityLabel(result.severity)})`, color);
        lines.push(`${symbol} ${id} ${label}`);
        if (result.message) lines.push(`  ${result.message}`);
        if (result.hint) lines.push(`  ${paint(ANSI.cyan, "\u2192", color)} ${result.hint}`);
      } else if (result.status === "pass") {
        const detail = result.message ? ` \u2014 ${result.message}` : ` \u2014 ${result.title}`;
        lines.push(`${symbol} ${id}${paint(ANSI.dim, detail, color)}`);
      } else {
        lines.push(`${symbol} ${id}${paint(ANSI.dim, ` \u2014 ${result.message ?? result.title}`, color)}`);
      }
    }
  } else if (failures.length === 0) {
    lines.push(paint(ANSI.green, "\u2714 Nenhum problema encontrado.", color));
  } else {
    for (const result of failures) {
      lines.push(...failureBlock(result, color));
      lines.push("");
    }
    if (lines[lines.length - 1] === "") lines.pop();
  }
  lines.push("");
  const summary = report.summary;
  lines.push(
    paint(
      ANSI.bold,
      `Resumo: ${plural(summary.errors, "erro", "erros")} \xB7 ${plural(summary.warnings, "warning", "warnings")} \xB7 ${plural(summary.infos, "info", "infos")} \xB7 ${summary.passed} ok \xB7 ${plural(summary.skipped, "pulado", "pulados")}`,
      color
    )
  );
  return `${lines.join("\n")}
`;
}
function formatJson(report) {
  return `${JSON.stringify(report, null, 2)}
`;
}

// src/cli.ts
var USAGE_LINE = "Uso: pwa-doctor <url|pasta> [op\xE7\xF5es]";
function helpText() {
  return `pwa-doctor ${VERSION} \u2014 auditoria de PWA

${USAGE_LINE}

Alvo:
  url    endere\xE7o http(s) de um PWA publicado (ex.: https://meu-app.vercel.app)
  pasta  pasta com build est\xE1tico (index.html) ou projeto com out/, dist/ ou build/

Op\xE7\xF5es:
  --json                imprime o relat\xF3rio em JSON (stdout)
  --fail-on <n\xEDvel>     error (padr\xE3o) | warning \u2014 sai com 1 a partir deste n\xEDvel
  --timeout <ms>        timeout por requisi\xE7\xE3o HTTP (padr\xE3o 10000)
  --verbose             lista tamb\xE9m regras que passaram ou foram puladas
  --no-color            desliga cores
  -v, --version         mostra a vers\xE3o
  -h, --help            mostra esta ajuda

C\xF3digos de sa\xEDda:
  0  auditoria ok para o n\xEDvel do --fail-on
  1  h\xE1 problemas no n\xEDvel do --fail-on
  2  uso inv\xE1lido ou erro ao carregar o alvo

Regras e documenta\xE7\xE3o: docs/rules/
`;
}
var UsageError = class extends Error {
};
function parseArgs(argv) {
  let target;
  let json = false;
  let verbose = false;
  let noColor = false;
  let failOn = "error";
  let timeoutMs = 1e4;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") return "help";
    if (arg === "-v" || arg === "--version") return "version";
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--verbose") {
      verbose = true;
      continue;
    }
    if (arg === "--no-color") {
      noColor = true;
      continue;
    }
    if (arg === "--fail-on" || arg.startsWith("--fail-on=")) {
      const value = arg === "--fail-on" ? argv[++i] : arg.slice("--fail-on=".length);
      if (value !== "error" && value !== "warning") {
        throw new UsageError(`valor inv\xE1lido para --fail-on: "${value ?? ""}" (use error ou warning)`);
      }
      failOn = value;
      continue;
    }
    if (arg === "--timeout" || arg.startsWith("--timeout=")) {
      const value = arg === "--timeout" ? argv[++i] : arg.slice("--timeout=".length);
      if (!value || !/^\d+$/.test(value) || Number(value) <= 0) {
        throw new UsageError(`valor inv\xE1lido para --timeout: "${value ?? ""}" (use milissegundos, ex.: 5000)`);
      }
      timeoutMs = Number(value);
      continue;
    }
    if (arg === "--") {
      const rest = argv.slice(i + 1);
      if (rest.length === 0 || target !== void 0) {
        throw new UsageError("informe exatamente um alvo (URL ou pasta)");
      }
      if (rest.length > 1) throw new UsageError("informe apenas um alvo (URL ou pasta)");
      target = rest[0];
      break;
    }
    if (arg.startsWith("-")) {
      throw new UsageError(`op\xE7\xE3o desconhecida: "${arg}"`);
    }
    if (target !== void 0) {
      throw new UsageError("informe apenas um alvo (URL ou pasta)");
    }
    target = arg;
  }
  if (!target || !target.trim()) {
    throw new UsageError("informe uma URL ou pasta para auditar");
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target) && !/^https?:\/\//i.test(target)) {
    throw new UsageError(`URL inv\xE1lida: "${target}" (use http:// ou https://)`);
  }
  return {
    target: target.trim(),
    json,
    verbose,
    color: !json && !noColor,
    failOn,
    timeoutMs
  };
}
async function runCli(argv, io = {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  isTTY: Boolean(process.stdout.isTTY),
  env: process.env
}) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`pwa-doctor: ${error.message}

${USAGE_LINE}
Experimente "pwa-doctor --help" para ver as op\xE7\xF5es.
`);
      return 2;
    }
    throw error;
  }
  if (parsed === "help") {
    io.stdout(helpText());
    return 0;
  }
  if (parsed === "version") {
    io.stdout(`${VERSION}
`);
    return 0;
  }
  const env = io.env ?? process.env;
  const color = parsed.color && Boolean(io.isTTY) && !env.NO_COLOR;
  let report;
  try {
    report = await audit(parsed.target, { timeoutMs: parsed.timeoutMs });
  } catch (error) {
    io.stderr(`pwa-doctor: ${error instanceof Error ? error.message : String(error)}
`);
    return 2;
  }
  if (parsed.json) {
    io.stdout(formatJson(report));
  } else {
    io.stdout(formatTerminal(report, { color, verbose: parsed.verbose }));
  }
  if (report.summary.errors > 0) return 1;
  if (parsed.failOn === "warning" && report.summary.warnings > 0) return 1;
  return 0;
}
function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (isMainModule()) {
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    process.stderr.write(`pwa-doctor: ${error instanceof Error ? error.message : String(error)}
`);
    process.exitCode = 2;
  });
}
export {
  runCli
};
