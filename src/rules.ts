import { getMetaContent, hasAppleTouchIcon } from './html';
import type {
  PageSnapshot,
  RuleDefinition,
  RuleOutcome,
  Severity,
} from './types';

type Manifest = Record<string, unknown>;

const isRecord = (value: unknown): value is Manifest =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const nonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const pass = (message?: string): RuleOutcome => ({ status: 'pass', message });
const fail = (message: string, hint?: string): RuleOutcome => ({ status: 'fail', message, hint });
const skip = (message: string): RuleOutcome => ({ status: 'skip', message });

const SKIP_MANIFEST = 'manifest ausente ou inválido — regra não avaliada';
const SKIP_SW = 'service worker indisponível — regra não avaliada';

function manifestOf(ctx: PageSnapshot): Manifest | null {
  return ctx.manifest;
}

function iconsOf(manifest: Manifest): unknown[] {
  return Array.isArray(manifest.icons) ? manifest.icons : [];
}

function iconHasSize(icon: unknown, size: string): boolean {
  if (!isRecord(icon) || !nonEmptyString(icon.src)) return false;
  if (!nonEmptyString(icon.sizes)) return false;
  const tokens = icon.sizes.trim().toLowerCase().split(/\s+/);
  return tokens.includes(size) || tokens.includes('any');
}

function hasMaskableIcon(icons: unknown[]): boolean {
  return icons.some((icon) => {
    if (!isRecord(icon) || !nonEmptyString(icon.src)) return false;
    if (!nonEmptyString(icon.purpose)) return false;
    return icon.purpose.trim().toLowerCase().split(/\s+/).includes('maskable');
  });
}

function isValidColor(value: unknown): boolean {
  if (!nonEmptyString(value)) return false;
  const color = value.trim();
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) return true;
  if (/^(?:rgb|rgba|hsl|hsla)\(\s*[^)]+\)$/i.test(color)) return true;
  return /^[a-z]+$/i.test(color);
}

function validateColorRule(
  key: 'theme_color' | 'background_color',
): (ctx: PageSnapshot) => RuleOutcome {
  return (ctx) => {
    const manifest = manifestOf(ctx);
    if (!manifest) return skip(SKIP_MANIFEST);
    const value = manifest[key];
    if (value === undefined || value === null || value === '') {
      return fail(
        `"${key}" ausente no manifest.`,
        `Defina "${key}" com uma cor CSS, ex.: "#4f46e5".`,
      );
    }
    if (!isValidColor(value)) {
      return fail(
        `"${key}" inválido no manifest: ${JSON.stringify(value)}.`,
        'Use uma cor CSS válida, ex.: "#4f46e5", "rgb(79 70 229)" ou "rebeccapurple".',
      );
    }
    return pass();
  };
}

function manifestFieldRule(
  field: 'name' | 'short_name' | 'id',
  message: string,
  hint: string,
): (ctx: PageSnapshot) => RuleOutcome {
  return (ctx) => {
    const manifest = manifestOf(ctx);
    if (!manifest) return skip(SKIP_MANIFEST);
    return nonEmptyString(manifest[field]) ? pass() : fail(message, hint);
  };
}

function manifestExists(ctx: PageSnapshot): RuleOutcome {
  if (!ctx.manifestHref) {
    return fail(
      'Nenhum <link rel="manifest"> encontrado no HTML.',
      'Adicione <link rel="manifest" href="/manifest.webmanifest"> no <head>.',
    );
  }
  if (ctx.manifestError) {
    return fail(
      ctx.manifestError,
      'Corrija o caminho ou o JSON do manifest e garanta que ele responda 200.',
    );
  }
  if (!ctx.manifest) {
    return fail('Manifest não foi carregado.', 'Verifique o <link rel="manifest"> e o arquivo.');
  }
  return pass(`${ctx.manifestHref} carregado`);
}

function startUrlRule(ctx: PageSnapshot): RuleOutcome {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const start = manifest.start_url;
  if (!nonEmptyString(start)) {
    return fail(
      'start_url ausente no manifest.',
      'Defina "start_url": "/" (ou uma rota do próprio app).',
    );
  }
  const value = start.trim();
  if (ctx.kind === 'url' && ctx.pageUrl && ctx.manifestUrl) {
    try {
      const resolved = new URL(value, ctx.manifestUrl);
      const page = new URL(ctx.pageUrl);
      if (resolved.origin !== page.origin) {
        return fail(
          `start_url aponta para outra origem (${resolved.origin}); use um caminho do próprio app.`,
          'Use um caminho relativo, ex.: "start_url": "/" ou "/app".',
        );
      }
    } catch {
      return fail(`start_url inválida: "${value}".`, 'Use um caminho como "/" ou uma URL do mesmo site.');
    }
    return pass();
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return fail(
      `start_url aponta para uma URL absoluta ("${value}").`,
      'No modo pasta use um caminho do mesmo site, ex.: "start_url": "/".',
    );
  }
  return pass();
}

function displayRule(ctx: PageSnapshot): RuleOutcome {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const raw = manifest.display;
  const display = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!display) {
    return fail(
      'display ausente no manifest.',
      'Defina "display": "standalone" (ou "fullscreen"/"minimal-ui").',
    );
  }
  if (!['standalone', 'fullscreen', 'minimal-ui'].includes(display)) {
    return fail(
      `display "${display}" não é um modo instalável.`,
      'Use "display": "standalone" ou "fullscreen".',
    );
  }
  return pass();
}

function iconSizeRule(size: string, label: string, hint: string): (ctx: PageSnapshot) => RuleOutcome {
  return (ctx) => {
    const manifest = manifestOf(ctx);
    if (!manifest) return skip(SKIP_MANIFEST);
    const icons = iconsOf(manifest);
    if (icons.some((icon) => iconHasSize(icon, size))) return pass();
    return fail(`Nenhum ícone ${label} declarado no manifest.`, hint);
  };
}

function maskableRule(ctx: PageSnapshot): RuleOutcome {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const icons = iconsOf(manifest);
  if (hasMaskableIcon(icons)) return pass();
  return fail(
    'Nenhum ícone com purpose "maskable" no manifest.',
    'Adicione um ícone 512×512 com "purpose": "maskable" (com área de segurança).',
  );
}

function iconFilesRule(ctx: PageSnapshot): RuleOutcome {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const icons = iconsOf(manifest);
  if (icons.length === 0) return skip('manifest sem ícones para verificar');
  const broken: string[] = [];
  for (const entry of icons) {
    if (!isRecord(entry) || !nonEmptyString(entry.src)) {
      broken.push('entrada de ícone sem "src"');
      continue;
    }
    const src = entry.src.trim();
    const check = ctx.icons[src];
    if (!check || !check.ok) {
      broken.push(`${src} (${check?.reason ?? 'não verificado'})`);
    }
  }
  if (broken.length === 0) return pass();
  const unique = [...new Set(broken)];
  const extra = unique.length > 3 ? ` (+${unique.length - 3})` : '';
  return fail(
    `${unique.length} de ${icons.length} ícone(s) não carregam: ${unique.slice(0, 3).join('; ')}${extra}`,
    'Corrija o "src" de cada ícone para um arquivo existente e servido com status 200.',
  );
}

function screenshotsRule(ctx: PageSnapshot): RuleOutcome {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const shots = manifest.screenshots;
  if (!Array.isArray(shots) || shots.length === 0) {
    return fail(
      'Nenhum screenshot declarado no manifest.',
      'Adicione "screenshots" com "src", "sizes" (ex.: "1280x720") e "type" para habilitar a instalação rica.',
    );
  }
  const valid = shots.some((shot) => {
    if (!isRecord(shot) || !nonEmptyString(shot.src)) return false;
    if (!nonEmptyString(shot.sizes)) return false;
    return shot.sizes
      .trim()
      .split(/\s+/)
      .some((token) => /^\d+x\d+$/i.test(token));
  });
  if (!valid) {
    return fail(
      'screenshots sem "src" e "sizes" (LARGURAxALTURA) válidos.',
      'Cada screenshot precisa de "src" e "sizes" no formato "1280x720".',
    );
  }
  return pass();
}

function dirRule(ctx: PageSnapshot): RuleOutcome {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  const dir = manifest.dir;
  if (!nonEmptyString(dir)) {
    return fail(
      'Sem "dir" no manifest (o padrão é ltr).',
      'Adicione "dir": "ltr" (ou "rtl"/"auto").',
    );
  }
  const value = dir.trim().toLowerCase();
  if (!['ltr', 'rtl', 'auto'].includes(value)) {
    return fail(`dir inválido no manifest: "${dir}".`, 'Use "ltr", "rtl" ou "auto".');
  }
  return pass();
}

function langRule(ctx: PageSnapshot): RuleOutcome {
  const manifest = manifestOf(ctx);
  if (!manifest) return skip(SKIP_MANIFEST);
  return nonEmptyString(manifest.lang)
    ? pass()
    : fail('Sem "lang" no manifest.', 'Adicione "lang": "pt-BR" (ou o idioma do app).');
}

function httpsRule(ctx: PageSnapshot): RuleOutcome {
  if (ctx.kind === 'folder') {
    return skip('modo pasta não avalia protocolo; publique o build em HTTPS');
  }
  if (ctx.secureContext) return pass();
  return fail(
    `A URL não está em HTTPS (${ctx.pageUrl ?? ctx.target}).`,
    'Service worker e instalação exigem HTTPS (ou localhost). Publique em HTTPS e audite a URL final.',
  );
}

function viewportRule(ctx: PageSnapshot): RuleOutcome {
  const content = getMetaContent(ctx.html, 'viewport');
  if (!content) {
    return fail(
      'Meta viewport ausente.',
      'Inclua <meta name="viewport" content="width=device-width, initial-scale=1"> no <head>.',
    );
  }
  if (!/width\s*=\s*device-width/i.test(content)) {
    return fail(
      `Meta viewport sem width=device-width (content="${content}").`,
      'Use <meta name="viewport" content="width=device-width, initial-scale=1">.',
    );
  }
  return pass();
}

function appleTouchIconRule(ctx: PageSnapshot): RuleOutcome {
  if (hasAppleTouchIcon(ctx.html)) return pass();
  return fail(
    'Nenhum <link rel="apple-touch-icon"> encontrado.',
    'Adicione <link rel="apple-touch-icon" href="/icons/icon-192.png"> no <head> (iOS ignora o ícone do manifest para a home).',
  );
}

function metaThemeColorRule(ctx: PageSnapshot): RuleOutcome {
  const content = getMetaContent(ctx.html, 'theme-color');
  if (content) return pass();
  return fail(
    'Meta theme-color ausente.',
    'Inclua <meta name="theme-color" content="#4f46e5"> no <head>.',
  );
}

function swRegisteredRule(ctx: PageSnapshot): RuleOutcome {
  if (ctx.swRegistration.found) {
    return pass(
      ctx.swRegistration.url
        ? `registro encontrado para ${ctx.swRegistration.url}`
        : 'chamada de registro encontrada',
    );
  }
  return fail(
    `Nenhuma chamada serviceWorker.register(...) encontrada no HTML/scripts analisados (${ctx.swRegistration.scannedScripts} script(s)); o registro pode ser dinâmico — confirme em DevTools > Application > Service Workers.`,
    'Registre no client: navigator.serviceWorker.register("/sw.js") (ou confirme o registro no navegador).',
  );
}

function swAvailableRule(ctx: PageSnapshot): RuleOutcome {
  if (ctx.sw.ok && ctx.sw.body !== null) {
    return pass(`service worker servido em ${ctx.sw.candidate ?? 'sw.js'}`);
  }
  return fail(
    ctx.sw.error ?? 'service worker não encontrado.',
    'Sirva o service worker em /sw.js como JavaScript público (status 200, Content-Type de JavaScript, sem redirecionar para login/HTML).',
  );
}

function swContentRule(
  patterns: RegExp[],
  what: string,
  hint: string,
): (ctx: PageSnapshot) => RuleOutcome {
  return (ctx) => {
    if (!ctx.sw.ok || ctx.sw.body === null) return skip(SKIP_SW);
    if (patterns.some((pattern) => pattern.test(ctx.sw.body ?? ''))) return pass();
    return fail(`O service worker não ${what}.`, hint);
  };
}

const PRECACHE_PATTERNS = [
  /precacheAndRoute/,
  /__WB_MANIFEST/,
  /precache\(/i,
  /cache\.addAll\s*\(/,
  /\.addAll\s*\(/,
];

const NAVIGATION_PATTERNS = [
  /NavigationRoute/,
  /createHandlerBoundToURL/,
  /mode\s*===?\s*['"]navigate['"]/,
  /registerRoute\s*\(\s*['"`]\/['"`]/,
  /addEventListener\s*\(\s*['"`]fetch['"`][\s\S]*?respondWith/,
];

const OFFLINE_FALLBACK_PATTERNS = [
  /setCatchHandler/,
  /offlineFallback/i,
  /offline[-_ ]?(?:page|fallback|html)/i,
  /['"`][^'"`]*offline[^'"`]*['"`]/i,
];

interface RuleSpec {
  id: string;
  title: string;
  severity: Severity;
  why: string;
  fix: string;
  example?: string;
  run: (ctx: PageSnapshot) => RuleOutcome;
}

const SPECS: RuleSpec[] = [
  {
    id: 'manifest/exists',
    title: 'Manifest presente e válido',
    severity: 'error',
    why: 'Sem um manifest o navegador não sabe nome, ícone, start_url e display; o app não é instalável. Manifest quebrado (404, HTML ou JSON inválido) tem o mesmo efeito.',
    fix: 'Declare <link rel="manifest" href="/manifest.webmanifest"> no <head> e sirva o arquivo com status 200 e JSON válido.',
    example: '<link rel="manifest" href="/manifest.webmanifest">',
    run: manifestExists,
  },
  {
    id: 'manifest/name',
    title: 'Campo name',
    severity: 'error',
    why: 'name é o nome completo do app exibido na instalação e nas telas do sistema; é um dos campos exigidos para instalar.',
    fix: 'Adicione "name" com o nome do app no manifest.',
    example: '"name": "Meu App"',
    run: manifestFieldRule(
      'name',
      '"name" ausente ou vazio no manifest.',
      'Adicione "name": "Nome do seu app" no manifest.',
    ),
  },
  {
    id: 'manifest/short-name',
    title: 'Campo short_name',
    severity: 'warning',
    why: 'short_name é o rótulo curto exibido abaixo do ícone na home screen; sem ele o sistema corta o name.',
    fix: 'Adicione "short_name" com até ~12 caracteres.',
    example: '"short_name": "Meu App"',
    run: manifestFieldRule(
      'short_name',
      '"short_name" ausente ou vazio no manifest.',
      'Adicione "short_name" com um nome curto (até ~12 caracteres).',
    ),
  },
  {
    id: 'manifest/start-url',
    title: 'Campo start_url',
    severity: 'error',
    why: 'start_url define a URL aberta ao tocar no ícone; ausente ou fora da origem quebra a instalação ou abre outra página.',
    fix: 'Defina "start_url": "/" (ou uma rota do mesmo app).',
    example: '"start_url": "/"',
    run: startUrlRule,
  },
  {
    id: 'manifest/display',
    title: 'Modo display instalável',
    severity: 'error',
    why: 'display define a janela ao abrir o app instalado; "browser" não dá aparência de app e não conta como modo instalável.',
    fix: 'Use "display": "standalone" (ou "fullscreen"/"minimal-ui").',
    example: '"display": "standalone"',
    run: displayRule,
  },
  {
    id: 'manifest/icons-192',
    title: 'Ícone 192×192',
    severity: 'error',
    why: 'Chrome e Android exigem um ícone de 192×192 para instalar o PWA e exibi-lo na home screen.',
    fix: 'Inclua pelo menos um ícone com "sizes": "192x192" e "src" válido.',
    example: '{ "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" }',
    run: iconSizeRule(
      '192x192',
      '192×192',
      'Adicione um ícone PNG 192×192 em "icons" com "sizes": "192x192".',
    ),
  },
  {
    id: 'manifest/icons-512',
    title: 'Ícone 512×512',
    severity: 'error',
    why: 'O ícone de 512×512 é usado na splash screen e no prompt de instalação do Chrome/Android.',
    fix: 'Inclua pelo menos um ícone com "sizes": "512x512" e "src" válido.',
    example: '{ "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" }',
    run: iconSizeRule(
      '512x512',
      '512×512',
      'Adicione um ícone PNG 512×512 em "icons" com "sizes": "512x512".',
    ),
  },
  {
    id: 'manifest/maskable-icon',
    title: 'Ícone maskable',
    severity: 'warning',
    why: 'Android recorta ícones em círculos/squircles; sem um ícone maskable o ícone pode aparecer cortado ou com bordas.',
    fix: 'Adicione um ícone 512×512 com "purpose": "maskable" (com área de segurança).',
    example: '{ "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }',
    run: maskableRule,
  },
  {
    id: 'manifest/theme-color',
    title: 'Campo theme_color',
    severity: 'warning',
    why: 'theme_color colore a barra do sistema em apps instalados; ausente ou inválido deixa a janela sem identidade.',
    fix: 'Defina "theme_color" com uma cor CSS válida.',
    example: '"theme_color": "#4f46e5"',
    run: validateColorRule('theme_color'),
  },
  {
    id: 'manifest/background-color',
    title: 'Campo background_color',
    severity: 'warning',
    why: 'background_color é usado na splash screen enquanto o app carrega; ausente ou inválido gera uma splash sem cor definida.',
    fix: 'Defina "background_color" com uma cor CSS válida.',
    example: '"background_color": "#ffffff"',
    run: validateColorRule('background_color'),
  },
  {
    id: 'manifest/id',
    title: 'Campo id',
    severity: 'warning',
    why: 'id dá identidade estável ao PWA; sem ele o navegador usa start_url e a instalação pode duplicar se a URL mudar.',
    fix: 'Adicione "id": "/" (ou um caminho estável).',
    example: '"id": "/"',
    run: manifestFieldRule(
      'id',
      'Manifest sem "id" estável.',
      'Adicione "id": "/" (ou um caminho estável) no manifest.',
    ),
  },
  {
    id: 'manifest/lang',
    title: 'Campo lang',
    severity: 'warning',
    why: 'lang informa o idioma do app; ajuda leitores de tela, tradução automática e busca.',
    fix: 'Adicione "lang" com o código do idioma.',
    example: '"lang": "pt-BR"',
    run: langRule,
  },
  {
    id: 'manifest/dir',
    title: 'Campo dir',
    severity: 'info',
    why: 'dir declara a direção do texto (ltr, rtl ou auto); o padrão é ltr, mas declarar evita ambiguidade em apps bilíngues.',
    fix: 'Adicione "dir": "ltr" (ou "rtl"/"auto").',
    example: '"dir": "ltr"',
    run: dirRule,
  },
  {
    id: 'manifest/screenshots',
    title: 'Screenshots para instalação rica',
    severity: 'warning',
    why: 'screenshots com src e sizes alimentam o prompt de instalação com imagens (Chrome/Android e desktop); sem eles o navegador mostra só o ícone.',
    fix: 'Adicione "screenshots" com "src", "sizes" (ex.: "1280x720") e "type".',
    example: '{ "src": "/screenshots/home.png", "sizes": "1280x720", "type": "image/png" }',
    run: screenshotsRule,
  },
  {
    id: 'manifest/icon-files',
    title: 'Arquivos de ícone carregam',
    severity: 'warning',
    why: 'Ícone declarado que retorna 404, HTML ou não existe no build não aparece na instalação nem na splash screen.',
    fix: 'Confira se cada "src" em "icons" existe no build e responde 200 com imagem.',
    example: 'GET /icons/icon-192.png → 200 image/png',
    run: iconFilesRule,
  },
  {
    id: 'install/https',
    title: 'HTTPS (ou localhost)',
    severity: 'error',
    why: 'Service worker e instalação de PWA só funcionam em HTTPS (ou localhost); em HTTP o navegador bloqueia o registro.',
    fix: 'Publique em HTTPS (Vercel, Netlify, Cloudflare Pages etc.) e audite a URL final.',
    example: 'https://meu-app.vercel.app',
    run: httpsRule,
  },
  {
    id: 'install/viewport',
    title: 'Meta viewport',
    severity: 'error',
    why: 'Sem <meta name="viewport" content="width=device-width"> a página renderiza como desktop no celular e falha nos requisitos de PWA.',
    fix: 'Inclua a meta viewport com width=device-width no <head>.',
    example: '<meta name="viewport" content="width=device-width, initial-scale=1">',
    run: viewportRule,
  },
  {
    id: 'install/apple-touch-icon',
    title: 'Ícone para iOS',
    severity: 'warning',
    why: 'O iOS não usa o ícone do manifest para a home screen; sem apple-touch-icon o atalho fica com um print da página.',
    fix: 'Adicione <link rel="apple-touch-icon" href="/icons/icon-192.png"> no <head>.',
    example: '<link rel="apple-touch-icon" href="/icons/icon-192.png">',
    run: appleTouchIconRule,
  },
  {
    id: 'install/theme-color',
    title: 'Meta theme-color',
    severity: 'warning',
    why: 'O <meta name="theme-color"> colore a barra do navegador no Android e é usado por alguns navegadores como requisito de instalação.',
    fix: 'Inclua <meta name="theme-color" content="#4f46e5"> no <head>.',
    example: '<meta name="theme-color" content="#4f46e5">',
    run: metaThemeColorRule,
  },
  {
    id: 'sw/registered',
    title: 'Service worker registrado',
    severity: 'warning',
    why: 'O service worker só ativa offline se for registrado; a auditoria estática pode não enxergar registro dinâmico feito por bundlers.',
    fix: 'Registre no client (navigator.serviceWorker.register("/sw.js")) ou confirme em DevTools > Application > Service Workers.',
    example: "navigator.serviceWorker.register('/sw.js')",
    run: swRegisteredRule,
  },
  {
    id: 'sw/available',
    title: 'Service worker servido como JavaScript',
    severity: 'error',
    why: 'O service worker precisa responder 200 com JavaScript (MIME de JS, corpo não vazio); HTML/redirecionamento para login ou Content-Type errado fazem o navegador rejeitar o registro.',
    fix: 'Sirva /sw.js como JavaScript público, sem redirecionar para login/HTML e com Content-Type application/javascript.',
    example: 'GET /sw.js → 200 application/javascript',
    run: swAvailableRule,
  },
  {
    id: 'sw/precache',
    title: 'Precache do app shell',
    severity: 'warning',
    why: 'Sem precache do app shell (HTML, JS, CSS, ícones) o app não abre offline mesmo com o service worker ativo.',
    fix: 'Precacheie o app shell no evento install (ex.: cache.addAll([...]) ou workbox precacheAndRoute).',
    example: "caches.open('app-v1').then((cache) => cache.addAll(['/', '/index.html']))",
    run: swContentRule(
      PRECACHE_PATTERNS,
      'faz precache do app shell (cache.addAll, precacheAndRoute etc.)',
      'Precacheie o app shell no evento install (ex.: cache.addAll([...]) ou workbox precacheAndRoute).',
    ),
  },
  {
    id: 'sw/navigation-strategy',
    title: 'Estratégia para navegação',
    severity: 'warning',
    why: 'Navegações (request.mode === "navigate") precisam de estratégia no fetch; sem isso abrir ou recarregar offline cai na página de erro do navegador.',
    fix: 'Trate navegação no fetch (mode === "navigate", NavigationRoute ou registerRoute("/")).',
    example: "if (event.request.mode === 'navigate') { event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html'))); }",
    run: swContentRule(
      NAVIGATION_PATTERNS,
      'trata requisições de navegação no fetch (mode === "navigate", NavigationRoute ou registerRoute("/"))',
      'Trate navegação no fetch: verifique event.request.mode === "navigate" ou use NavigationRoute/registerRoute("/") (workbox).',
    ),
  },
  {
    id: 'sw/offline-fallback',
    title: 'Fallback offline',
    severity: 'warning',
    why: 'Um fallback offline garante uma página amigável quando uma rota não está em cache; sem ele o usuário vê o erro do navegador.',
    fix: 'Adicione um offline.html ao precache e responda com caches.match("/offline.html") quando a rede falhar.',
    example: "fetch(event.request).catch(() => caches.match('/offline.html'))",
    run: swContentRule(
      OFFLINE_FALLBACK_PATTERNS,
      'tem fallback offline (ex.: setCatchHandler ou caches.match("/offline.html"))',
      'Adicione offline.html ao precache e use caches.match("/offline.html") como fallback (ou setCatchHandler no workbox).',
    ),
  },
];

export const RULES: RuleDefinition[] = SPECS.map((spec) => ({
  id: spec.id,
  title: spec.title,
  severity: spec.severity,
  docs: {
    why: spec.why,
    fix: spec.fix,
    ...(spec.example ? { example: spec.example } : {}),
  },
  run: spec.run,
}));

export function ruleSlug(id: string): string {
  return id.replace(/\//g, '-');
}
