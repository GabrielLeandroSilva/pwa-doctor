import { InputError } from './errors';
import { DEFAULT_TIMEOUT_MS, loadFolderSnapshot, loadUrlSnapshot } from './loader';
import { RULES } from './rules';
import type { AuditOptions, AuditReport, AuditSummary, RuleResult } from './types';
import { VERSION } from './version';

export function summarize(results: readonly RuleResult[]): AuditSummary {
  const summary: AuditSummary = { errors: 0, warnings: 0, infos: 0, passed: 0, skipped: 0 };
  for (const result of results) {
    if (result.status === 'pass') {
      summary.passed += 1;
    } else if (result.status === 'skip') {
      summary.skipped += 1;
    } else if (result.severity === 'error') {
      summary.errors += 1;
    } else if (result.severity === 'warning') {
      summary.warnings += 1;
    } else {
      summary.infos += 1;
    }
  }
  return summary;
}

export async function audit(target: string, options: AuditOptions = {}): Promise<AuditReport> {
  const value = target.trim();
  if (!value) throw new InputError('informe uma URL ou pasta');
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value);
  if (scheme && !/^https?$/i.test(scheme[1] ?? '')) {
    throw new InputError(`URL inválida: "${value}" (use http:// ou https://)`);
  }
  const isUrl = Boolean(scheme);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const snapshot = isUrl
    ? await loadUrlSnapshot(value, timeoutMs)
    : await loadFolderSnapshot(value, timeoutMs);

  const results: RuleResult[] = RULES.map((rule) => {
    let outcome;
    try {
      outcome = rule.run(snapshot);
    } catch (error) {
      outcome = {
        status: 'fail' as const,
        message: `erro interno ao avaliar a regra: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    const result: RuleResult = {
      id: rule.id,
      title: rule.title,
      severity: rule.severity,
      status: outcome.status,
    };
    if (outcome.message) result.message = outcome.message;
    if (outcome.hint) result.hint = outcome.hint;
    return result;
  });

  const report: AuditReport = {
    tool: 'pwa-doctor',
    version: VERSION,
    kind: snapshot.kind,
    target: snapshot.target,
    ...(snapshot.pageUrl ? { pageUrl: snapshot.pageUrl } : {}),
    summary: summarize(results),
    results,
  };
  return report;
}
