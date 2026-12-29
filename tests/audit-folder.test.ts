import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { audit } from '../src/audit';
import { InputError } from '../src/errors';
import {
  copyGoodFixture,
  FIXTURE_GOOD,
  patchManifest,
  readManifest,
  resultOf,
  statusOf,
  writeManifest,
} from './helpers';

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture(): string {
  const dir = copyGoodFixture();
  tempDirs.push(dir);
  return dir;
}

describe('auditoria modo pasta — fixture completa', () => {
  it('PWA de exemplo passa em tudo (só HTTPS é pulado no modo pasta)', async () => {
    const report = await audit(FIXTURE_GOOD);
    expect(report.tool).toBe('pwa-doctor');
    expect(report.kind).toBe('folder');
    expect(report.summary).toEqual({ errors: 0, warnings: 0, infos: 0, passed: 23, skipped: 1 });
    expect(statusOf(report, 'install/https')).toBe('skip');
    for (const result of report.results) {
      if (result.id === 'install/https') continue;
      expect(result.status, `${result.id}: ${result.message ?? ''}`).toBe('pass');
    }
    expect(report.results).toHaveLength(24);
  });

  it('aceita a pasta do projeto quando o build está em out/, dist/ ou build/', async () => {
    for (const folder of ['out', 'dist', 'build']) {
      const project = mkdtempSync(path.join(tmpdir(), 'pwa-doctor-project-'));
      tempDirs.push(project);
      cpSync(FIXTURE_GOOD, path.join(project, folder), { recursive: true });
      const report = await audit(project);
      expect(report.summary.errors, folder).toBe(0);
      expect(report.summary.warnings, folder).toBe(0);
    }
  });

  it('rejeita pasta inexistente ou sem index.html', async () => {
    await expect(audit(path.join(tmpdir(), 'pwa-doctor-nao-existe-xyz'))).rejects.toBeInstanceOf(InputError);
    const empty = mkdtempSync(path.join(tmpdir(), 'pwa-doctor-empty-'));
    tempDirs.push(empty);
    await expect(audit(empty)).rejects.toThrow(/nenhum index\.html/);
  });
});

describe('regras de manifest', () => {
  it('manifest/exists: link ausente → erro; regras de manifest ficam skip', async () => {
    const dir = fixture();
    const indexPath = path.join(dir, 'index.html');
    writeFileSync(
      indexPath,
      readFileSync(indexPath, 'utf8').replace(/\s*<link rel="manifest"[^>]*>/, ''),
    );
    const report = await audit(dir);
    const exists = resultOf(report, 'manifest/exists');
    expect(exists.status).toBe('fail');
    expect(exists.severity).toBe('error');
    expect(exists.message).toMatch(/Nenhum <link rel="manifest">/);
    expect(statusOf(report, 'manifest/name')).toBe('skip');
    expect(statusOf(report, 'manifest/icon-files')).toBe('skip');
    expect(report.summary.errors).toBe(1);
    expect(statusOf(report, 'sw/available')).toBe('pass');
  });

  it('manifest/exists: arquivo ausente ou JSON inválido → erro', async () => {
    const dir = fixture();
    rmSync(path.join(dir, 'manifest.webmanifest'));
    let report = await audit(dir);
    expect(resultOf(report, 'manifest/exists').message).toMatch(/não encontrado/);

    writeFileSync(path.join(dir, 'manifest.webmanifest'), '{ isso não é json');
    report = await audit(dir);
    expect(resultOf(report, 'manifest/exists').message).toMatch(/não é JSON válido/);
  });

  it('manifest/name e manifest/short-name', async () => {
    const dir = fixture();
    patchManifest(dir, (m) => {
      delete m.name;
      delete m.short_name;
    });
    const report = await audit(dir);
    expect(statusOf(report, 'manifest/name')).toBe('fail');
    expect(resultOf(report, 'manifest/name').severity).toBe('error');
    expect(statusOf(report, 'manifest/short-name')).toBe('fail');
    expect(resultOf(report, 'manifest/short-name').severity).toBe('warning');
  });

  it('manifest/start-url: ausente e URL de outra origem', async () => {
    const dir = fixture();
    patchManifest(dir, (m) => {
      delete m.start_url;
    });
    expect(statusOf(await audit(dir), 'manifest/start-url')).toBe('fail');

    patchManifest(dir, (m) => {
      m.start_url = 'https://outro.site/app';
    });
    const result = resultOf(await audit(dir), 'manifest/start-url');
    expect(result.status).toBe('fail');
    expect(result.message).toMatch(/URL absoluta/);
  });

  it('manifest/display: ausente, browser e minimal-ui', async () => {
    const dir = fixture();
    patchManifest(dir, (m) => {
      delete m.display;
    });
    expect(statusOf(await audit(dir), 'manifest/display')).toBe('fail');

    patchManifest(dir, (m) => {
      m.display = 'browser';
    });
    expect(resultOf(await audit(dir), 'manifest/display').message).toMatch(/não é um modo instalável/);

    patchManifest(dir, (m) => {
      m.display = 'minimal-ui';
    });
    expect(statusOf(await audit(dir), 'manifest/display')).toBe('pass');
  });

  it('ícones 192, 512 e maskable', async () => {
    const dir = fixture();
    patchManifest(dir, (m) => {
      m.icons = [
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      ];
    });
    let report = await audit(dir);
    expect(statusOf(report, 'manifest/icons-192')).toBe('fail');
    expect(statusOf(report, 'manifest/icons-512')).toBe('pass');
    expect(statusOf(report, 'manifest/maskable-icon')).toBe('fail');
    expect(resultOf(report, 'manifest/maskable-icon').severity).toBe('warning');

    patchManifest(dir, (m) => {
      m.icons = [];
    });
    report = await audit(dir);
    expect(statusOf(report, 'manifest/icons-512')).toBe('fail');
    expect(statusOf(report, 'manifest/icon-files')).toBe('skip');
  });

  it('manifest/theme-color e background-color: ausente e inválido', async () => {
    const dir = fixture();
    patchManifest(dir, (m) => {
      delete m.theme_color;
      m.background_color = 'cor-invalida!';
    });
    const report = await audit(dir);
    expect(resultOf(report, 'manifest/theme-color').message).toMatch(/ausente/);
    expect(resultOf(report, 'manifest/background-color').message).toMatch(/inválido/);

    patchManifest(dir, (m) => {
      m.theme_color = '#4f46e5';
      m.background_color = 'rgb(255 255 255)';
    });
    const fixed = await audit(dir);
    expect(statusOf(fixed, 'manifest/theme-color')).toBe('pass');
    expect(statusOf(fixed, 'manifest/background-color')).toBe('pass');
  });

  it('manifest/id, lang e dir', async () => {
    const dir = fixture();
    patchManifest(dir, (m) => {
      delete m.id;
      delete m.lang;
      delete m.dir;
    });
    let report = await audit(dir);
    expect(resultOf(report, 'manifest/id').severity).toBe('warning');
    expect(statusOf(report, 'manifest/id')).toBe('fail');
    expect(statusOf(report, 'manifest/lang')).toBe('fail');
    expect(resultOf(report, 'manifest/dir').severity).toBe('info');
    expect(statusOf(report, 'manifest/dir')).toBe('fail');
    expect(report.summary.infos).toBe(1);

    patchManifest(dir, (m) => {
      m.dir = 'diagonal';
    });
    report = await audit(dir);
    expect(resultOf(report, 'manifest/dir').message).toMatch(/inválido/);
  });

  it('manifest/screenshots: ausente e malformado', async () => {
    const dir = fixture();
    patchManifest(dir, (m) => {
      delete m.screenshots;
    });
    expect(resultOf(await audit(dir), 'manifest/screenshots').message).toMatch(/Nenhum screenshot/);

    patchManifest(dir, (m) => {
      m.screenshots = [{ src: '/x.png', sizes: 'grande' }];
    });
    expect(resultOf(await audit(dir), 'manifest/screenshots').message).toMatch(/sem "src" e "sizes"/);
  });

  it('manifest/icon-files: ícone ausente no build', async () => {
    const dir = fixture();
    rmSync(path.join(dir, 'icons', 'icon-192.png'));
    const result = resultOf(await audit(dir), 'manifest/icon-files');
    expect(result.status).toBe('fail');
    expect(result.severity).toBe('warning');
    expect(result.message).toContain('/icons/icon-192.png');
    expect(result.message).toContain('arquivo ausente');
  });

  it('manifest/icon-files: src fora da pasta de build', async () => {
    const dir = fixture();
    patchManifest(dir, (m) => {
      (m.icons as Array<Record<string, unknown>>).push({
        src: '../../fora.png',
        sizes: '96x96',
        type: 'image/png',
      });
    });
    const result = resultOf(await audit(dir), 'manifest/icon-files');
    expect(result.status).toBe('fail');
    expect(result.message).toContain('fora da pasta de build');
  });
});

describe('regras de instalação (HTML)', () => {
  it('viewport ausente e sem width=device-width', async () => {
    const dir = fixture();
    const indexPath = path.join(dir, 'index.html');
    const original = readFileSync(indexPath, 'utf8');
    writeFileSync(indexPath, original.replace(/<meta name="viewport"[^>]*>/, ''));
    expect(statusOf(await audit(dir), 'install/viewport')).toBe('fail');
    writeFileSync(
      indexPath,
      original.replace(
        /<meta name="viewport"[^>]*>/,
        '<meta name="viewport" content="width=1024">',
      ),
    );
    expect(resultOf(await audit(dir), 'install/viewport').message).toMatch(/sem width=device-width/);
  });

  it('apple-touch-icon e meta theme-color ausentes', async () => {
    const dir = fixture();
    const indexPath = path.join(dir, 'index.html');
    const original = readFileSync(indexPath, 'utf8');
    writeFileSync(
      indexPath,
      original
        .replace(/<link rel="apple-touch-icon"[^>]*>/, '')
        .replace(/<meta name="theme-color"[^>]*>/, ''),
    );
    const report = await audit(dir);
    expect(statusOf(report, 'install/apple-touch-icon')).toBe('fail');
    expect(statusOf(report, 'install/theme-color')).toBe('fail');
    expect(resultOf(report, 'install/apple-touch-icon').severity).toBe('warning');
    expect(resultOf(report, 'install/theme-color').severity).toBe('warning');
  });
});

describe('regras de service worker', () => {
  it('sw/registered: sem chamada de registro → warning; sw/available ainda testa /sw.js', async () => {
    const dir = fixture();
    const indexPath = path.join(dir, 'index.html');
    writeFileSync(
      indexPath,
      readFileSync(indexPath, 'utf8').replace(/<script>[\s\S]*?<\/script>/, ''),
    );
    const report = await audit(dir);
    const registered = resultOf(report, 'sw/registered');
    expect(registered.status).toBe('fail');
    expect(registered.severity).toBe('warning');
    expect(registered.message).toMatch(/serviceWorker\.register/);
    expect(statusOf(report, 'sw/available')).toBe('pass');
  });

  it('sw/available: sw.js ausente, vazio ou HTML → erro', async () => {
    const dir = fixture();
    const swPath = path.join(dir, 'sw.js');

    rmSync(swPath);
    let report = await audit(dir);
    expect(resultOf(report, 'sw/available').status).toBe('fail');
    expect(resultOf(report, 'sw/available').severity).toBe('error');
    expect(resultOf(report, 'sw/available').message).toMatch(/não encontrado/);
    expect(statusOf(report, 'sw/precache')).toBe('skip');

    writeFileSync(swPath, '');
    report = await audit(dir);
    expect(resultOf(report, 'sw/available').message).toMatch(/vazio/);

    writeFileSync(swPath, '<!doctype html><html><body>login</body></html>');
    report = await audit(dir);
    expect(resultOf(report, 'sw/available').message).toMatch(/contém HTML/);
  });

  it('sw/precache: sem cache.addAll/precacheAndRoute → warning', async () => {
    const dir = fixture();
    writeFileSync(
      path.join(dir, 'sw.js'),
      "self.addEventListener('fetch', (event) => { event.respondWith(fetch(event.request)); });",
    );
    const report = await audit(dir);
    expect(resultOf(report, 'sw/precache').status).toBe('fail');
    expect(resultOf(report, 'sw/precache').severity).toBe('warning');
    expect(statusOf(report, 'sw/navigation-strategy')).toBe('pass');
    expect(statusOf(report, 'sw/offline-fallback')).toBe('fail');
  });

  it('sw/precache aceita workbox precacheAndRoute', async () => {
    const dir = fixture();
    writeFileSync(
      path.join(dir, 'sw.js'),
      "importScripts('/workbox.js'); workbox.precaching.precacheAndRoute(self.__WB_MANIFEST);",
    );
    expect(statusOf(await audit(dir), 'sw/precache')).toBe('pass');
  });

  it('sw/navigation-strategy: sem tratamento de navegação → warning', async () => {
    const dir = fixture();
    writeFileSync(
      path.join(dir, 'sw.js'),
      "caches.open('app-v1').then((cache) => cache.addAll(['/', '/offline.html']));",
    );
    const report = await audit(dir);
    expect(statusOf(report, 'sw/precache')).toBe('pass');
    const nav = resultOf(report, 'sw/navigation-strategy');
    expect(nav.status).toBe('fail');
    expect(nav.severity).toBe('warning');
    expect(statusOf(report, 'sw/offline-fallback')).toBe('pass');
  });

  it('sw/offline-fallback: sem fallback → warning', async () => {
    const dir = fixture();
    writeFileSync(
      path.join(dir, 'sw.js'),
      "caches.open('app-v1').then((cache) => cache.addAll(['/'])); self.addEventListener('fetch', (e) => { if (e.request.mode === 'navigate') e.respondWith(fetch(e.request)); });",
    );
    const report = await audit(dir);
    expect(statusOf(report, 'sw/precache')).toBe('pass');
    expect(statusOf(report, 'sw/navigation-strategy')).toBe('pass');
    const fallback = resultOf(report, 'sw/offline-fallback');
    expect(fallback.status).toBe('fail');
    expect(fallback.severity).toBe('warning');
  });

  it('ícones e SW registrados via script externo (modo pasta)', async () => {
    const dir = fixture();
    const indexPath = path.join(dir, 'index.html');
    writeFileSync(indexPath, readFileSync(indexPath, 'utf8').replace(/<script>[\s\S]*?<\/script>/, '<script src="/app.js"></script>'));
    writeFileSync(path.join(dir, 'app.js'), "navigator.serviceWorker.register('/sw.js');");
    const report = await audit(dir);
    expect(statusOf(report, 'sw/registered')).toBe('pass');
    expect(resultOf(report, 'sw/registered').message).toMatch(/\/sw\.js/);
  });

  it('manifest com path fora da pasta de build → manifest/exists erro', async () => {
    const dir = fixture();
    const indexPath = path.join(dir, 'index.html');
    writeFileSync(
      indexPath,
      readFileSync(indexPath, 'utf8').replace('/manifest.webmanifest', '../fora.webmanifest'),
    );
    const result = resultOf(await audit(dir), 'manifest/exists');
    expect(result.status).toBe('fail');
    expect(result.message).toMatch(/fora da pasta de build/);
  });

  it('manifest com JSON array → erro de objeto', async () => {
    const dir = fixture();
    writeFileSync(path.join(dir, 'manifest.webmanifest'), '[]');
    expect(resultOf(await audit(dir), 'manifest/exists').message).toMatch(/objeto JSON/);
  });

  it('start_url relativa válida e manifest sem ícones válidos', async () => {
    const dir = fixture();
    patchManifest(dir, (m) => {
      m.start_url = './index.html';
      const icons = m.icons as Array<Record<string, unknown>>;
      m.icons = icons.map((icon) => ({ ...icon, sizes: '96x96' }));
    });
    const manifest = readManifest(dir);
    expect((manifest.icons as unknown[]).length).toBe(3);
    const report = await audit(dir);
    expect(statusOf(report, 'manifest/start-url')).toBe('pass');
    expect(statusOf(report, 'manifest/icons-192')).toBe('fail');
    expect(statusOf(report, 'manifest/icons-512')).toBe('fail');
  });
});
