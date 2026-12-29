import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { audit } from '../src/audit';
import { InputError } from '../src/errors';
import { isLocalhostHost } from '../src/loader';
import { RULES } from '../src/rules';
import type { PageSnapshot } from '../src/types';
import { FIXTURE_GOOD, resultOf, statusOf } from './helpers';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
};

type Override = (
  req: IncomingMessage,
  res: ServerResponse,
) => 'fallback' | void | Promise<'fallback' | void>;

interface TestServer {
  url: string;
  close: () => Promise<void>;
}

const servers: TestServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
});

async function startServer(overrides: Record<string, Override> = {}): Promise<TestServer> {
  const server = createServer((req, res) => {
    void (async () => {
      const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
      const override = overrides[pathname];
      if (override) {
        const handled = await override(req, res);
        if (handled !== 'fallback') return;
      }
      const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const file = path.resolve(FIXTURE_GOOD, relative);
      const within = path.relative(FIXTURE_GOOD, file);
      if (within.startsWith('..') || path.isAbsolute(within) || !existsSync(file) || !statSync(file).isFile()) {
        res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><body>404</body></html>');
        return;
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    })().catch((error) => {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end(String(error));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const testServer: TestServer = {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
  servers.push(testServer);
  return testServer;
}

const baseSnapshot: PageSnapshot = {
  kind: 'url',
  target: 'https://example.com/',
  pageUrl: 'https://example.com/',
  html: '',
  manifestHref: null,
  manifest: null,
  manifestError: null,
  icons: {},
  swRegistration: { found: false, url: null, scannedScripts: 0 },
  sw: { candidate: null, ok: false, body: null },
  secureContext: true,
};

describe('auditoria modo URL (servidor local)', () => {
  it('PWA completo em localhost passa em todas as 24 regras (HTTPS liberado para localhost)', async () => {
    const server = await startServer();
    const report = await audit(`${server.url}/`);
    expect(report.kind).toBe('url');
    expect(report.pageUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(report.summary).toEqual({ errors: 0, warnings: 0, infos: 0, passed: 24, skipped: 0 });
    for (const result of report.results) {
      expect(result.status, `${result.id}: ${result.message ?? ''}`).toBe('pass');
    }
  });

  it('sw/available: /sw.js devolvendo HTML (fallback de SPA/login) → erro', async () => {
    const server = await startServer({
      '/sw.js': (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><body>login</body></html>');
      },
    });
    const report = await audit(`${server.url}/`);
    const sw = resultOf(report, 'sw/available');
    expect(sw.status).toBe('fail');
    expect(sw.severity).toBe('error');
    expect(sw.message).toMatch(/devolveu HTML/);
    expect(statusOf(report, 'sw/precache')).toBe('skip');
  });

  it('sw/available: redirecionamento para /login (fetch segue) → erro citando o redirecionamento', async () => {
    const server = await startServer({
      '/sw.js': (_req, res) => {
        res.writeHead(307, { location: '/login' });
        res.end();
      },
      '/login': (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><body>login</body></html>');
      },
    });
    const report = await audit(`${server.url}/`);
    const sw = resultOf(report, 'sw/available');
    expect(sw.status).toBe('fail');
    expect(sw.message).toMatch(/redirecionado para \/login/);
  });

  it('sw/available: Content-Type que não é JavaScript → erro', async () => {
    const server = await startServer({
      '/sw.js': (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end("self.addEventListener('fetch', () => {});");
      },
    });
    const report = await audit(`${server.url}/`);
    const sw = resultOf(report, 'sw/available');
    expect(sw.status).toBe('fail');
    expect(sw.message).toMatch(/Content-Type "text\/plain"/);
  });

  it('manifest/exists: manifest 404 → erro', async () => {
    const server = await startServer({
      '/manifest.webmanifest': (_req, res) => {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found');
      },
    });
    const report = await audit(`${server.url}/`);
    const exists = resultOf(report, 'manifest/exists');
    expect(exists.status).toBe('fail');
    expect(exists.message).toMatch(/HTTP 404/);
    expect(statusOf(report, 'manifest/name')).toBe('skip');
  });

  it('manifest/start-url: URL de outra origem → erro', async () => {
    const server = await startServer({
      '/manifest.webmanifest': (_req, res) => {
        const manifest = JSON.parse(readFileSync(path.join(FIXTURE_GOOD, 'manifest.webmanifest'), 'utf8')) as Record<string, unknown>;
        manifest.start_url = 'https://outro.site/inicio';
        res.writeHead(200, { 'content-type': 'application/manifest+json' });
        res.end(JSON.stringify(manifest));
      },
    });
    const report = await audit(`${server.url}/`);
    const start = resultOf(report, 'manifest/start-url');
    expect(start.status).toBe('fail');
    expect(start.message).toMatch(/outra origem/);
  });

  it('manifest/icon-files: ícone 404 → warning', async () => {
    const server = await startServer({
      '/icons/icon-192.png': (_req, res) => {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found');
      },
    });
    const report = await audit(`${server.url}/`);
    const icons = resultOf(report, 'manifest/icon-files');
    expect(icons.status).toBe('fail');
    expect(icons.message).toMatch(/icon-192\.png \(HTTP 404\)/);
  });

  it('sw/registered: encontra registro em script externo e ignora chamada com variável', async () => {
    const htmlWithExternal = `<!doctype html>
<html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#4f46e5">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/icon-192.png">
</head><body><script src="/reg.js"></script></body></html>`;

    const server = await startServer({
      '/': (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(htmlWithExternal);
      },
      '/reg.js': (_req, res) => {
        res.writeHead(200, { 'content-type': 'application/javascript' });
        res.end("navigator.serviceWorker.register('/sw.js');");
      },
    });
    let report = await audit(`${server.url}/`);
    expect(statusOf(report, 'sw/registered')).toBe('pass');
    expect(resultOf(report, 'sw/registered').message).toMatch(/\/sw\.js/);

    const server2 = await startServer({
      '/': (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(htmlWithExternal);
      },
      '/reg.js': (_req, res) => {
        res.writeHead(200, { 'content-type': 'application/javascript' });
        res.end('const swUrl = "/sw.js"; navigator.serviceWorker.register(swUrl);');
      },
    });
    report = await audit(`${server2.url}/`);
    expect(statusOf(report, 'sw/registered')).toBe('fail');
    expect(resultOf(report, 'sw/registered').severity).toBe('warning');
  });

  it('página 404 → InputError', async () => {
    const server = await startServer();
    await expect(audit(`${server.url}/nao-existe`)).rejects.toBeInstanceOf(InputError);
  });

  it('timeout por requisição → InputError citando timeout', async () => {
    const server = await startServer({
      '/lento': (_req, res) => {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { 'content-type': 'text/html' });
            res.end('<html></html>');
          }
        }, 400);
      },
    });
    await expect(audit(`${server.url}/lento`, { timeoutMs: 60 })).rejects.toThrow(/timeout de 60 ms/);
  });

  it('URL com esquema inválido → InputError', async () => {
    await expect(audit('ftp://exemplo.com/app')).rejects.toBeInstanceOf(InputError);
  });
});

describe('regra install/https e host local', () => {
  const httpsRule = RULES.find((rule) => rule.id === 'install/https')!;

  it('reconhece localhost/loopback', () => {
    expect(isLocalhostHost('localhost')).toBe(true);
    expect(isLocalhostHost('app.localhost')).toBe(true);
    expect(isLocalhostHost('127.0.0.1')).toBe(true);
    expect(isLocalhostHost('[::1]')).toBe(true);
    expect(isLocalhostHost('example.com')).toBe(false);
  });

  it('falha em http:// público, passa em https:// e pula no modo pasta', () => {
    expect(
      httpsRule.run({ ...baseSnapshot, pageUrl: 'http://example.com/', secureContext: false }),
    ).toMatchObject({ status: 'fail' });
    expect(
      httpsRule.run({ ...baseSnapshot, pageUrl: 'https://example.com/', secureContext: true }),
    ).toMatchObject({ status: 'pass' });
    expect(
      httpsRule.run({ ...baseSnapshot, kind: 'folder', secureContext: null }),
    ).toMatchObject({ status: 'skip' });
  });
});
