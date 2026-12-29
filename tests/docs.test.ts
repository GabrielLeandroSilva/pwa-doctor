import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatJson, formatTerminal } from '../src/report';
import { ruleSlug, RULES } from '../src/rules';
import { VERSION } from '../src/version';
import type { AuditReport } from '../src/types';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('documentação e metadados', () => {
  it('versão do código bate com package.json', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      version: string;
      bin: Record<string, string>;
    };
    expect(pkg.version).toBe(VERSION);
    expect(pkg.bin['pwa-doctor']).toBe('dist/cli.js');
  });

  it('tem pelo menos 10 regras, ids únicos e metadados completos', () => {
    expect(RULES.length).toBeGreaterThanOrEqual(10);
    expect(new Set(RULES.map((rule) => rule.id)).size).toBe(RULES.length);
    for (const rule of RULES) {
      expect(rule.id).toMatch(/^[a-z]+\/[a-z0-9-]+$/);
      expect(['error', 'warning', 'info']).toContain(rule.severity);
      expect(rule.title.length).toBeGreaterThan(3);
      expect(rule.docs.why.length).toBeGreaterThan(20);
      expect(rule.docs.fix.length).toBeGreaterThan(20);
      expect(rule.docs.example).toBeTruthy();
    }
  });

  it('cada regra tem docs/rules/<slug>.md com severidade, por que e como corrigir', () => {
    const docsDir = path.join(ROOT, 'docs', 'rules');
    for (const rule of RULES) {
      const file = path.join(docsDir, `${ruleSlug(rule.id)}.md`);
      expect(existsSync(file), file).toBe(true);
      const text = readFileSync(file, 'utf8');
      expect(text).toContain(`id: ${rule.id}`);
      expect(text).toContain(`severity: ${rule.severity}`);
      expect(text).toContain('## Por que importa');
      expect(text).toContain('## Como corrigir');
      expect(text).toContain(rule.docs.why);
      expect(text).toContain(rule.docs.fix);
    }
    const files = readdirSync(docsDir).filter((name) => name.endsWith('.md'));
    expect(files).toHaveLength(RULES.length + 1);
  });

  it('README tem a tabela de regras gerada com links para cada doc', () => {
    const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    expect(readme).toContain('<!-- RULES:START -->');
    expect(readme).toContain('<!-- RULES:END -->');
    for (const rule of RULES) {
      expect(readme).toContain(`[\`${rule.id}\`](./docs/rules/${ruleSlug(rule.id)}.md)`);
    }
    const index = readFileSync(path.join(ROOT, 'docs', 'rules', 'README.md'), 'utf8');
    for (const rule of RULES) {
      expect(index).toContain(`[\`${rule.id}\`](./${ruleSlug(rule.id)}.md)`);
    }
  });

  it('LICENSE é MIT', () => {
    const license = readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
    expect(license).toContain('MIT License');
    expect(license).toContain('Gabriel Leandro Silva');
  });
});

describe('formatação do relatório', () => {
  const report: AuditReport = {
    tool: 'pwa-doctor',
    version: VERSION,
    kind: 'folder',
    target: 'app',
    summary: { errors: 1, warnings: 1, infos: 0, passed: 1, skipped: 0 },
    results: [
      { id: 'manifest/exists', title: 'Manifest', severity: 'error', status: 'fail', message: 'sem manifest', hint: 'adicione o link' },
      { id: 'manifest/id', title: 'id', severity: 'warning', status: 'fail', message: 'sem id', hint: 'adicione id' },
      { id: 'manifest/name', title: 'name', severity: 'error', status: 'pass' },
    ],
  };

  it('formatTerminal sem cor mostra só falhas e o resumo', () => {
    const text = formatTerminal(report, { color: false, verbose: false });
    expect(text).toContain('pwa-doctor 0.1.0 · app');
    expect(text).toContain('✖ manifest/exists');
    expect(text).toContain('sem manifest');
    expect(text).toContain('→ adicione o link');
    expect(text).toContain('⚠ manifest/id');
    expect(text).not.toContain('manifest/name');
    expect(text).toContain('Resumo: 1 erro · 1 warning · 0 infos · 1 ok · 0 pulados');
    expect(text).not.toMatch(/\x1b\[/);
  });

  it('formatTerminal com cor e verbose inclui ANSI e regras ok', () => {
    const text = formatTerminal(report, { color: true, verbose: true });
    expect(text).toMatch(/\x1b\[/);
    const plain = text.replace(/\x1b\[[0-9;]*m/g, '');
    expect(plain).toContain('✔ manifest/name');
  });

  it('formatTerminal sem falhas mostra mensagem positiva', () => {
    const clean: AuditReport = {
      ...report,
      summary: { errors: 0, warnings: 0, infos: 0, passed: 3, skipped: 0 },
      results: report.results.map((result) => ({ ...result, status: 'pass' })),
    };
    const text = formatTerminal(clean, { color: false, verbose: false });
    expect(text).toContain('✔ Nenhum problema encontrado.');
    expect(text).toContain('3 ok');
  });

  it('formatJson é JSON válido com quebra de linha final', () => {
    const json = formatJson(report);
    expect(json.endsWith('\n')).toBe(true);
    const parsed = JSON.parse(json) as AuditReport;
    expect(parsed.summary).toEqual(report.summary);
    expect(parsed.results).toHaveLength(3);
  });
});
