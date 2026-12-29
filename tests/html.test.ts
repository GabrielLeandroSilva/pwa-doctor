import { describe, expect, it } from 'vitest';
import {
  findServiceWorkerRegistration,
  findTags,
  getInlineScripts,
  getManifestHref,
  getMetaContent,
  getScriptSources,
  hasAppleTouchIcon,
  parseAttrs,
} from '../src/html';

describe('html helpers', () => {
  it('lê atributos com aspas simples, duplas, sem aspas e entidades', () => {
    expect(parseAttrs(`rel="manifest" href='/m.json?a=1&amp;b=2' crossorigin`)).toEqual({
      rel: 'manifest',
      href: '/m.json?a=1&b=2',
      crossorigin: '',
    });
  });

  it('encontra o link do manifest ignorando comentários e aceita rel com múltiplos tokens', () => {
    const html = `
      <!-- <link rel="manifest" href="/comentado.json"> -->
      <link rel="icon" href="/favicon.ico">
      <link rel="manifest alternate" href="/manifest.json">
    `;
    expect(getManifestHref(html)).toBe('/manifest.json');
    expect(getManifestHref('<link rel="icon" href="/x.png">')).toBeNull();
  });

  it('lê meta tags e apple-touch-icon', () => {
    const html = `
      <meta name="theme-color" content="#4f46e5">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="apple-touch-icon" href="/icon.png">
    `;
    expect(getMetaContent(html, 'theme-color')).toBe('#4f46e5');
    expect(getMetaContent(html, 'viewport')).toContain('width=device-width');
    expect(getMetaContent(html, 'ausente')).toBeNull();
    expect(hasAppleTouchIcon(html)).toBe(true);
    expect(hasAppleTouchIcon('<link rel="icon" href="/x.png">')).toBe(false);
  });

  it('separa scripts inline e externos', () => {
    const html = `
      <script src="/app.js"></script>
      <script type="module">console.log('inline')</script>
      <script>navigator.serviceWorker.register('/sw.js')</script>
    `;
    expect(getScriptSources(html)).toEqual(['/app.js']);
    expect(getInlineScripts(html)).toHaveLength(2);
    expect(getInlineScripts(html).join('\n')).toContain('serviceWorker.register');
  });

  it('detecta serviceWorker.register com URL literal e com variável', () => {
    expect(findServiceWorkerRegistration(["navigator.serviceWorker.register('/sw.js')"])).toEqual({
      found: true,
      url: '/sw.js',
    });
    expect(findServiceWorkerRegistration(['serviceWorker.register(swUrl)'])).toEqual({
      found: true,
      url: null,
    });
    expect(findServiceWorkerRegistration(['serviceWorker.register(swUrl)'], { requireUrlLiteral: true })).toEqual({
      found: false,
      url: null,
    });
    expect(findServiceWorkerRegistration(['serviceWorker.register("/sw.js")'], { requireUrlLiteral: true })).toEqual({
      found: true,
      url: '/sw.js',
    });
    expect(findServiceWorkerRegistration(["navigator.serviceWorker.addEventListener('message', f)"])).toEqual({
      found: false,
      url: null,
    });
  });

  it('findTags retorna atributos normalizados', () => {
    const tags = findTags('<META NAME="theme-color" CONTENT="#000">', 'meta');
    expect(tags).toHaveLength(1);
    expect(tags[0]?.attrs).toEqual({ name: 'theme-color', content: '#000' });
  });
});
