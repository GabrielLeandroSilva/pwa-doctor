#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { audit } from './audit';
import { formatJson, formatTerminal } from './report';
import { VERSION } from './version';

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  isTTY?: boolean;
  env?: NodeJS.ProcessEnv;
}

interface ParsedOptions {
  target: string;
  json: boolean;
  verbose: boolean;
  color: boolean;
  failOn: 'error' | 'warning';
  timeoutMs: number;
}

const USAGE_LINE = 'Uso: pwa-doctor <url|pasta> [opções]';

function helpText(): string {
  return `pwa-doctor ${VERSION} — auditoria de PWA

${USAGE_LINE}

Alvo:
  url    endereço http(s) de um PWA publicado (ex.: https://meu-app.vercel.app)
  pasta  pasta com build estático (index.html) ou projeto com out/, dist/ ou build/

Opções:
  --json                imprime o relatório em JSON (stdout)
  --fail-on <nível>     error (padrão) | warning — sai com 1 a partir deste nível
  --timeout <ms>        timeout por requisição HTTP (padrão 10000)
  --verbose             lista também regras que passaram ou foram puladas
  --no-color            desliga cores
  -v, --version         mostra a versão
  -h, --help            mostra esta ajuda

Códigos de saída:
  0  auditoria ok para o nível do --fail-on
  1  há problemas no nível do --fail-on
  2  uso inválido ou erro ao carregar o alvo

Regras e documentação: docs/rules/
`;
}

class UsageError extends Error {}

function parseArgs(argv: string[]): ParsedOptions | 'help' | 'version' {
  let target: string | undefined;
  let json = false;
  let verbose = false;
  let noColor = false;
  let failOn: 'error' | 'warning' = 'error';
  let timeoutMs = 10_000;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '-h' || arg === '--help') return 'help';
    if (arg === '-v' || arg === '--version') return 'version';
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg === '--verbose') {
      verbose = true;
      continue;
    }
    if (arg === '--no-color') {
      noColor = true;
      continue;
    }
    if (arg === '--fail-on' || arg.startsWith('--fail-on=')) {
      const value = arg === '--fail-on' ? argv[++i] : arg.slice('--fail-on='.length);
      if (value !== 'error' && value !== 'warning') {
        throw new UsageError(`valor inválido para --fail-on: "${value ?? ''}" (use error ou warning)`);
      }
      failOn = value;
      continue;
    }
    if (arg === '--timeout' || arg.startsWith('--timeout=')) {
      const value = arg === '--timeout' ? argv[++i] : arg.slice('--timeout='.length);
      if (!value || !/^\d+$/.test(value) || Number(value) <= 0) {
        throw new UsageError(`valor inválido para --timeout: "${value ?? ''}" (use milissegundos, ex.: 5000)`);
      }
      timeoutMs = Number(value);
      continue;
    }
    if (arg === '--') {
      const rest = argv.slice(i + 1);
      if (rest.length === 0 || target !== undefined) {
        throw new UsageError('informe exatamente um alvo (URL ou pasta)');
      }
      if (rest.length > 1) throw new UsageError('informe apenas um alvo (URL ou pasta)');
      target = rest[0]!;
      break;
    }
    if (arg.startsWith('-')) {
      throw new UsageError(`opção desconhecida: "${arg}"`);
    }
    if (target !== undefined) {
      throw new UsageError('informe apenas um alvo (URL ou pasta)');
    }
    target = arg;
  }

  if (!target || !target.trim()) {
    throw new UsageError('informe uma URL ou pasta para auditar');
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target) && !/^https?:\/\//i.test(target)) {
    throw new UsageError(`URL inválida: "${target}" (use http:// ou https://)`);
  }
  return {
    target: target.trim(),
    json,
    verbose,
    color: !json && !noColor,
    failOn,
    timeoutMs,
  };
}

export async function runCli(
  argv: string[],
  io: CliIO = {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    isTTY: Boolean(process.stdout.isTTY),
    env: process.env,
  },
): Promise<number> {
  let parsed: ParsedOptions | 'help' | 'version';
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`pwa-doctor: ${error.message}\n\n${USAGE_LINE}\nExperimente "pwa-doctor --help" para ver as opções.\n`);
      return 2;
    }
    throw error;
  }

  if (parsed === 'help') {
    io.stdout(helpText());
    return 0;
  }
  if (parsed === 'version') {
    io.stdout(`${VERSION}\n`);
    return 0;
  }

  const env = io.env ?? process.env;
  const color = parsed.color && Boolean(io.isTTY) && !env.NO_COLOR;
  let report;
  try {
    report = await audit(parsed.target, { timeoutMs: parsed.timeoutMs });
  } catch (error) {
    io.stderr(`pwa-doctor: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }

  if (parsed.json) {
    io.stdout(formatJson(report));
  } else {
    io.stdout(formatTerminal(report, { color, verbose: parsed.verbose }));
  }

  if (report.summary.errors > 0) return 1;
  if (parsed.failOn === 'warning' && report.summary.warnings > 0) return 1;
  return 0;
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      process.stderr.write(`pwa-doctor: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 2;
    });
}
