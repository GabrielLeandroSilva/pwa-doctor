import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copyGoodFixture, patchManifest } from './helpers';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'dist', 'cli.js');
const FIXTURE = path.join(ROOT, 'fixtures', 'good-pwa');

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function run(args: string[], env: NodeJS.ProcessEnv = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', ...env },
  });
}

function tempFixture(): string {
  const dir = copyGoodFixture();
  tempDirs.push(dir);
  return dir;
}

describe('CLI — ajuda, versão e uso inválido', () => {
  it('--version e -v', () => {
    for (const flag of ['--version', '-v']) {
      const result = run([flag]);
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe('0.1.0');
    }
  });

  it('--help e -h mostram uso, opções e códigos de saída', () => {
    for (const flag of ['--help', '-h']) {
      const result = run([flag]);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('Uso: pwa-doctor <url|pasta> [opções]');
      expect(result.stdout).toContain('--fail-on');
      expect(result.stdout).toContain('--json');
      expect(result.stdout).toContain('Códigos de saída');
    }
  });

  it('sem alvo/opção desconhecida/valores inválidos → exit 2 com mensagem no stderr', () => {
    const cases: Array<[string[], RegExp]> = [
      [[], /informe uma URL ou pasta/],
      [['--nope', FIXTURE], /opção desconhecida/],
      [[FIXTURE, '--fail-on', 'nunca'], /valor inválido para --fail-on/],
      [[FIXTURE, '--timeout', '0'], /valor inválido para --timeout/],
      [[FIXTURE, '--timeout', 'abc'], /valor inválido para --timeout/],
      [[FIXTURE, FIXTURE], /apenas um alvo/],
      [['ftp://exemplo.com/app'], /URL inválida/],
      [[path.join(ROOT, 'nao-existe-xyz')], /pasta não encontrada/],
    ];
    for (const [args, pattern] of cases) {
      const result = run(args);
      expect(result.status, args.join(' ')).toBe(2);
      expect(result.stderr, args.join(' ')).toMatch(pattern);
    }
  });

  it('pasta sem index.html/out/dist/build → exit 2', () => {
    const result = run([path.join(ROOT, 'fixtures')]);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/nenhum index\.html/);
  });
});

describe('CLI — auditoria em modo pasta', () => {
  it('fixture completa com --json: exit 0, JSON puro e resumo esperado', () => {
    const result = run([FIXTURE, '--json']);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    const report = JSON.parse(result.stdout) as {
      tool: string;
      version: string;
      kind: string;
      summary: Record<string, number>;
      results: Array<{ id: string; severity: string; status: string }>;
    };
    expect(report.tool).toBe('pwa-doctor');
    expect(report.version).toBe('0.1.0');
    expect(report.kind).toBe('folder');
    expect(report.summary).toEqual({ errors: 0, warnings: 0, infos: 0, passed: 23, skipped: 1 });
    expect(report.results).toHaveLength(24);
    expect(report.results.find((r) => r.id === 'install/https')?.status).toBe('skip');
    expect(report.results.every((r) => typeof r.id === 'string' && typeof r.severity === 'string')).toBe(true);
  });

  it('saída colorida por padrão e sem ANSI com --no-color/--json', () => {
    const colored = run([FIXTURE], { NO_COLOR: '' });
    expect(colored.status).toBe(0);
    expect(colored.stdout).toContain('Resumo: 0 erros · 0 warnings · 0 infos · 23 ok · 1 pulado');
    expect(colored.stdout).toContain('Nenhum problema encontrado.');
    // stdout é pipe (não TTY) no spawn: não deve ter ANSI
    expect(colored.stdout).not.toMatch(/\x1b\[/);
    const json = run([FIXTURE, '--json']);
    expect(() => JSON.parse(json.stdout)).not.toThrow();
  });

  it('--verbose lista regras que passaram e a pulada', () => {
    const result = run([FIXTURE, '--verbose']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('✔ manifest/exists');
    expect(result.stdout).toContain('– install/https');
    expect(result.stdout).toContain('modo pasta não avalia protocolo');
    expect(result.stdout).toContain('✔ sw/offline-fallback');
  });

  it('warning: exit 0 por padrão e exit 1 com --fail-on warning (ou =warning)', () => {
    const dir = tempFixture();
    patchManifest(dir, (manifest) => {
      delete manifest.id;
    });

    const defaultRun = run([dir]);
    expect(defaultRun.status).toBe(0);
    expect(defaultRun.stdout).toContain('manifest/id (warning)');
    expect(defaultRun.stdout).toContain('Resumo: 0 erros · 1 warning · 0 infos · 22 ok · 1 pulado');

    const strict = run([dir, '--fail-on', 'warning']);
    expect(strict.status).toBe(1);
    expect(strict.stdout).toContain('manifest/id');

    const strictEquals = run([dir, '--fail-on=warning', '--json']);
    expect(strictEquals.status).toBe(1);
    expect((JSON.parse(strictEquals.stdout) as { summary: { warnings: number } }).summary.warnings).toBe(1);
  });

  it('erro: exit 1 por padrão mesmo sem --fail-on', () => {
    const dir = tempFixture();
    const indexPath = path.join(dir, 'index.html');
    writeFileSync(indexPath, readFileSync(indexPath, 'utf8').replace(/\s*<link rel="manifest"[^>]*>/, ''));
    const result = run([dir, '--json']);
    expect(result.status).toBe(1);
    const report = JSON.parse(result.stdout) as { summary: { errors: number } };
    expect(report.summary.errors).toBe(1);
  });
});
