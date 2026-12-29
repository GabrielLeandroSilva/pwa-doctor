export type Severity = 'error' | 'warning' | 'info';
export type RuleStatus = 'pass' | 'fail' | 'skip';

export interface RuleDocs {
  why: string;
  fix: string;
  example?: string;
}

export interface RuleOutcome {
  status: RuleStatus;
  message?: string;
  hint?: string;
}

export interface RuleDefinition {
  id: string;
  title: string;
  severity: Severity;
  docs: RuleDocs;
  run: (ctx: PageSnapshot) => RuleOutcome;
}

export interface RuleResult {
  id: string;
  title: string;
  severity: Severity;
  status: RuleStatus;
  message?: string;
  hint?: string;
}

export interface AuditSummary {
  errors: number;
  warnings: number;
  infos: number;
  passed: number;
  skipped: number;
}

export interface AuditReport {
  tool: 'pwa-doctor';
  version: string;
  kind: 'url' | 'folder';
  target: string;
  pageUrl?: string;
  summary: AuditSummary;
  results: RuleResult[];
}

export interface IconCheck {
  ok: boolean;
  reason?: string;
}

export interface SwRegistration {
  found: boolean;
  url: string | null;
  scannedScripts: number;
}

export interface SwInfo {
  candidate: string | null;
  ok: boolean;
  status?: number;
  contentType?: string;
  error?: string;
  body: string | null;
}

export interface PageSnapshot {
  kind: 'url' | 'folder';
  target: string;
  pageUrl?: string;
  buildDir?: string;
  html: string;
  manifestHref: string | null;
  manifest: Record<string, unknown> | null;
  manifestError: string | null;
  /** URL absoluta do manifest no modo URL (base para resolver ícones/start_url). */
  manifestUrl?: string;
  icons: Record<string, IconCheck>;
  swRegistration: SwRegistration;
  sw: SwInfo;
  /** Apenas no modo URL; no modo pasta é null (não há protocolo para avaliar). */
  secureContext: boolean | null;
}

export interface AuditOptions {
  timeoutMs?: number;
}
