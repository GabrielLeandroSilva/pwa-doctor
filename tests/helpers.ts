import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AuditReport, RuleResult } from '../src/types';

export const FIXTURE_GOOD = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'fixtures',
  'good-pwa',
);

export function copyGoodFixture(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'pwa-doctor-test-'));
  cpSync(FIXTURE_GOOD, dir, { recursive: true });
  return dir;
}

export function readManifest(dir: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(dir, 'manifest.webmanifest'), 'utf8')) as Record<
    string,
    unknown
  >;
}

export function writeManifest(dir: string, manifest: Record<string, unknown>): void {
  writeFileSync(path.join(dir, 'manifest.webmanifest'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

export function patchManifest(
  dir: string,
  patch: (manifest: Record<string, unknown>) => void,
): void {
  const manifest = readManifest(dir);
  patch(manifest);
  writeManifest(dir, manifest);
}

export function resultOf(report: AuditReport, id: string): RuleResult {
  const result = report.results.find((item) => item.id === id);
  if (!result) throw new Error(`regra não encontrada no relatório: ${id}`);
  return result;
}

export function statusOf(report: AuditReport, id: string): RuleResult['status'] {
  return resultOf(report, id).status;
}
