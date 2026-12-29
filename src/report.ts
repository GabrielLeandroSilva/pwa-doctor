import type { AuditReport, RuleResult, Severity } from './types';

export interface TerminalOptions {
  color: boolean;
  verbose: boolean;
}

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
} as const;

function paint(code: string, text: string, enabled: boolean): string {
  return enabled ? `${code}${text}${ANSI.reset}` : text;
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function severityLabel(severity: Severity): string {
  return severity === 'warning' ? 'warning' : severity;
}

function symbolFor(result: RuleResult): string {
  if (result.status === 'pass') return '✔';
  if (result.status === 'skip') return '–';
  if (result.severity === 'error') return '✖';
  if (result.severity === 'warning') return '⚠';
  return 'ℹ';
}

function colorFor(result: RuleResult): string {
  if (result.status === 'pass') return ANSI.green;
  if (result.status === 'skip') return ANSI.dim;
  if (result.severity === 'error') return ANSI.red;
  if (result.severity === 'warning') return ANSI.yellow;
  return ANSI.cyan;
}

function failureBlock(result: RuleResult, color: boolean): string[] {
  const symbol = paint(colorFor(result), symbolFor(result), color);
  const id = paint(ANSI.bold, result.id, color);
  const label = paint(ANSI.dim, `(${severityLabel(result.severity)})`, color);
  const lines = [`${symbol} ${id} ${label}`];
  if (result.message) lines.push(`  ${result.message}`);
  if (result.hint) lines.push(`  ${paint(ANSI.cyan, '→', color)} ${result.hint}`);
  return lines;
}

export function formatTerminal(report: AuditReport, options: TerminalOptions): string {
  const { color, verbose } = options;
  const lines: string[] = [];
  const target = report.pageUrl ?? report.target;
  lines.push(
    `${paint(ANSI.bold, `pwa-doctor ${report.version}`, color)} ${paint(ANSI.dim, '·', color)} ${target}`,
  );
  lines.push('');

  const failures = report.results.filter((result) => result.status === 'fail');

  if (verbose) {
    for (const result of report.results) {
      const symbol = paint(colorFor(result), symbolFor(result), color);
      const id = paint(ANSI.bold, result.id, color);
      if (result.status === 'fail') {
        const label = paint(ANSI.dim, `(${severityLabel(result.severity)})`, color);
        lines.push(`${symbol} ${id} ${label}`);
        if (result.message) lines.push(`  ${result.message}`);
        if (result.hint) lines.push(`  ${paint(ANSI.cyan, '→', color)} ${result.hint}`);
      } else if (result.status === 'pass') {
        const detail = result.message ? ` — ${result.message}` : ` — ${result.title}`;
        lines.push(`${symbol} ${id}${paint(ANSI.dim, detail, color)}`);
      } else {
        lines.push(`${symbol} ${id}${paint(ANSI.dim, ` — ${result.message ?? result.title}`, color)}`);
      }
    }
  } else if (failures.length === 0) {
    lines.push(paint(ANSI.green, '✔ Nenhum problema encontrado.', color));
  } else {
    for (const result of failures) {
      lines.push(...failureBlock(result, color));
      lines.push('');
    }
    if (lines[lines.length - 1] === '') lines.pop();
  }

  lines.push('');
  const summary = report.summary;
  lines.push(
    paint(
      ANSI.bold,
      `Resumo: ${plural(summary.errors, 'erro', 'erros')} · ${plural(summary.warnings, 'warning', 'warnings')} · ${plural(summary.infos, 'info', 'infos')} · ${summary.passed} ok · ${plural(summary.skipped, 'pulado', 'pulados')}`,
      color,
    ),
  );
  return `${lines.join('\n')}\n`;
}

export function formatJson(report: AuditReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
