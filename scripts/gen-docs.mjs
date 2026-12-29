import { build } from 'esbuild';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const checkOnly = process.argv.includes('--check');
const root = process.cwd();
const docsDir = path.join(root, 'docs', 'rules');

const tempDir = mkdtempSync(path.join(tmpdir(), 'pwa-doctor-rules-'));
const bundle = path.join(tempDir, 'rules.mjs');
try {
  await build({
    entryPoints: [path.join(root, 'src', 'rules.ts')],
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
} catch (error) {
  console.error('falha ao compilar src/rules.ts para gerar docs:', error);
  process.exit(1);
}

const { RULES, ruleSlug } = await import(pathToFileURL(bundle).href);
rmSync(tempDir, { recursive: true, force: true });

const expectedFiles = new Map();

function docContent(rule) {
  const slug = ruleSlug(rule.id);
  const lines = [
    '---',
    `id: ${rule.id}`,
    `title: ${JSON.stringify(rule.title)}`,
    `severity: ${rule.severity}`,
    'generated: true',
    '---',
    '',
    `# ${rule.id}`,
    '',
    `**${rule.title}** · severidade \`${rule.severity}\``,
    '',
    '## Por que importa',
    '',
    rule.docs.why,
    '',
    '## Como corrigir',
    '',
    rule.docs.fix,
    '',
  ];
  if (rule.docs.example) {
    lines.push('## Exemplo', '', '```', rule.docs.example, '```', '');
  }
  lines.push('---', '', '[← Índice de regras](./README.md) · [README do projeto](../../README.md)', '');
  return lines.join('\n');
}

function indexContent(rules) {
  const lines = [
    '# Regras do pwa-doctor',
    '',
    'Cada regra tem id, severidade, mensagem acionável e dica de correção. A severidade `error` faz o CLI sair com código 1 por padrão; `warning` só faz sair com 1 com `--fail-on warning`; `info` nunca altera o código de saída.',
    '',
    '| Regra | Severidade | O que verifica |',
    '|---|---|---|',
  ];
  for (const rule of rules) {
    lines.push(`| [\`${rule.id}\`](./${ruleSlug(rule.id)}.md) | ${rule.severity} | ${rule.title} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function readmeTable(rules) {
  const lines = ['| Regra | Severidade | O que verifica |', '|---|---|---|'];
  for (const rule of rules) {
    lines.push(
      `| [\`${rule.id}\`](./docs/rules/${ruleSlug(rule.id)}.md) | ${rule.severity} | ${rule.title} |`,
    );
  }
  return lines.join('\n');
}

for (const rule of RULES) {
  expectedFiles.set(`${ruleSlug(rule.id)}.md`, docContent(rule));
}
expectedFiles.set('README.md', indexContent(RULES));

const readmePath = path.join(root, 'README.md');
let expectedReadme = null;
if (existsSync(readmePath)) {
  const readme = readFileSync(readmePath, 'utf8');
  const start = '<!-- RULES:START -->';
  const end = '<!-- RULES:END -->';
  const startIndex = readme.indexOf(start);
  const endIndex = readme.indexOf(end);
  if (startIndex === -1 || endIndex === -1 || endIndex < startIndex) {
    console.error('README.md sem os marcadores <!-- RULES:START --> e <!-- RULES:END -->');
    process.exit(1);
  }
  expectedReadme =
    readme.slice(0, startIndex + start.length) +
    '\n' +
    readmeTable(RULES) +
    '\n' +
    readme.slice(endIndex);
}

const differences = [];
for (const [name, content] of expectedFiles) {
  const file = path.join(docsDir, name);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (current !== content) differences.push(file);
}
if (expectedReadme !== null) {
  const current = readFileSync(readmePath, 'utf8');
  if (current !== expectedReadme) differences.push(readmePath);
}
if (existsSync(docsDir)) {
  for (const name of readdirSync(docsDir)) {
    if (name.endsWith('.md') && !expectedFiles.has(name)) {
      differences.push(path.join(docsDir, name));
    }
  }
}

if (checkOnly) {
  if (differences.length > 0) {
    console.error('docs desatualizadas (rode `npm run docs`):');
    for (const file of differences) console.error(`  - ${path.relative(root, file)}`);
    process.exit(1);
  }
  console.log(`docs/rules em dia (${RULES.length} regras)`);
} else {
  mkdirSync(docsDir, { recursive: true });
  for (const [name, content] of expectedFiles) {
    writeFileSync(path.join(docsDir, name), content, 'utf8');
  }
  if (expectedReadme !== null) writeFileSync(readmePath, expectedReadme, 'utf8');
  for (const file of differences) {
    if (!expectedFiles.has(path.basename(file))) {
      rmSync(file, { force: true });
    }
  }
  console.log(`geradas ${RULES.length} regras em docs/rules e tabela do README`);
}
