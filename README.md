# pwa-doctor

[![CI](https://github.com/GabrielLeandroSilva/pwa-doctor/actions/workflows/ci.yml/badge.svg)](https://github.com/GabrielLeandroSilva/pwa-doctor/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/pwa-doctor?color=cb3837&logo=npm&logoColor=white)](https://www.npmjs.com/package/pwa-doctor)
![Node.js >= 20](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?logo=node.js&logoColor=white)
![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-3da639)
![Regras](https://img.shields.io/badge/regras-24-4f46e5)

> **Seu PWA não é instalável por causa de X, Y e Z — e o `pwa-doctor` diz exatamente quais, por quê e como corrigir.**

O `pwa-doctor` é um CLI opinativo e rápido que audita um **PWA publicado (URL)** ou um **build estático (pasta)** e responde com um relatório acionável: manifest, service worker, ícones e requisitos de instalação. Sem browser, sem telemetria e sem configuração — só Node.js 20+.

![pwa-doctor no terminal](docs/media/terminal.png)

## Instalação

Requer **Node.js 20 ou superior**. Não há dependências de runtime.

```bash
npx pwa-doctor https://meu-app.vercel.app
```

Também dá para instalar globalmente (`npm install -g pwa-doctor`) ou rodar sem depender do npm:

```bash
# direto do GitHub — npm 12+ bloqueia fetch de git por padrão, por isso --allow-git=all
# (em npm 10/11 basta: npx github:GabrielLeandroSilva/pwa-doctor https://meu-app.vercel.app)
npx --yes --allow-git=all github:GabrielLeandroSilva/pwa-doctor https://meu-app.vercel.app

# ou o tarball da release (npm 12+ exige --allow-remote=all)
npx --yes --allow-remote=all https://github.com/GabrielLeandroSilva/pwa-doctor/releases/download/v0.1.0/pwa-doctor-0.1.0.tgz https://meu-app.vercel.app
```

## Uso

```bash
pwa-doctor <url|pasta> [opções]
```

| Alvo | O que faz |
|---|---|
| `https://meu-app.vercel.app` | Busca a página publicada, resolve o manifest e os ícones, escaneia scripts em busca do registro do service worker e valida o `/sw.js` como o navegador faria (HTTPS, status, Content-Type de JavaScript). |
| `./out` (ou `./dist`, `./build`) | Analisa um build estático com `index.html` sem precisar de servidor. |
| `.` | Se a pasta não tem `index.html` na raiz, procura automaticamente em `out/`, `dist/` ou `build/`. |

Exemplos:

```bash
pwa-doctor https://meu-app.vercel.app              # relatório no terminal, exit 0/1
pwa-doctor ./out --json > pwa-report.json          # saída JSON para CI/dashboard
pwa-doctor ./out --fail-on warning                 # warning também falha o comando
pwa-doctor https://meu-app.vercel.app --verbose    # lista também regras que passaram/pularam
```

### Opções

| Opção | Descrição |
|---|---|
| `--json` | Imprime o relatório em JSON no stdout (sem cores/ANSI). |
| `--fail-on <error\|warning>` | Nível que faz o CLI sair com código 1 (padrão: `error`). `info` nunca altera o exit code. |
| `--timeout <ms>` | Timeout por requisição HTTP (padrão: `10000`). |
| `--verbose` | Lista todas as regras, inclusive as que passaram ou foram puladas. |
| `--no-color` | Desliga cores ANSI (também respeita `NO_COLOR`). |
| `-v, --version` | Mostra a versão. |
| `-h, --help` | Mostra a ajuda. |

### Códigos de saída

| Código | Significado |
|---|---|
| `0` | Auditoria ok para o nível do `--fail-on`. |
| `1` | Há problemas no nível do `--fail-on` (por padrão, pelo menos 1 `error`). |
| `2` | Uso inválido ou erro ao carregar o alvo (URL/pasta inexistente, timeout na página etc.). |

### Saída JSON

```json
{
  "tool": "pwa-doctor",
  "version": "0.1.0",
  "kind": "url",
  "target": "https://meu-app.vercel.app",
  "pageUrl": "https://meu-app.vercel.app/",
  "summary": { "errors": 1, "warnings": 5, "infos": 1, "passed": 14, "skipped": 3 },
  "results": [
    {
      "id": "manifest/id",
      "title": "Campo id",
      "severity": "warning",
      "status": "fail",
      "message": "Manifest sem \"id\" estável.",
      "hint": "Adicione \"id\": \"/\" (ou um caminho estável) no manifest."
    }
  ]
}
```

Cada regra tem `status` `pass`, `fail` ou `skip` (ex.: regra de service worker fica `skip` quando o service worker está indisponível). Só regras com `status: "fail"` entram nas contagens de `errors`/`warnings`/`infos` do `summary`.

## O que é auditado (24 regras)

| Grupo | Regras | Ideia |
|---|---|---|
| Manifest (15) | `manifest/*` | Existência e validade do manifest; `name`, `short_name`, `start_url`, `display`, ícones 192/512/maskable, cores, `id`, `lang`, `dir`, screenshots e se os arquivos de ícone carregam. |
| Instalação (4) | `install/*` | HTTPS (ou localhost), meta viewport, `apple-touch-icon` e `<meta name="theme-color">`. |
| Service worker (5) | `sw/*` | Registro, disponibilidade como JavaScript (MIME/status, sem HTML/redirect), precache do app shell, estratégia de navegação e fallback offline. |

Cada regra tem um doc próprio em [`docs/rules/`](./docs/rules/README.md) com **por que importa**, **como corrigir** e **exemplo**:

<!-- RULES:START -->
| Regra | Severidade | O que verifica |
|---|---|---|
| [`manifest/exists`](./docs/rules/manifest-exists.md) | error | Manifest presente e válido |
| [`manifest/name`](./docs/rules/manifest-name.md) | error | Campo name |
| [`manifest/short-name`](./docs/rules/manifest-short-name.md) | warning | Campo short_name |
| [`manifest/start-url`](./docs/rules/manifest-start-url.md) | error | Campo start_url |
| [`manifest/display`](./docs/rules/manifest-display.md) | error | Modo display instalável |
| [`manifest/icons-192`](./docs/rules/manifest-icons-192.md) | error | Ícone 192×192 |
| [`manifest/icons-512`](./docs/rules/manifest-icons-512.md) | error | Ícone 512×512 |
| [`manifest/maskable-icon`](./docs/rules/manifest-maskable-icon.md) | warning | Ícone maskable |
| [`manifest/theme-color`](./docs/rules/manifest-theme-color.md) | warning | Campo theme_color |
| [`manifest/background-color`](./docs/rules/manifest-background-color.md) | warning | Campo background_color |
| [`manifest/id`](./docs/rules/manifest-id.md) | warning | Campo id |
| [`manifest/lang`](./docs/rules/manifest-lang.md) | warning | Campo lang |
| [`manifest/dir`](./docs/rules/manifest-dir.md) | info | Campo dir |
| [`manifest/screenshots`](./docs/rules/manifest-screenshots.md) | warning | Screenshots para instalação rica |
| [`manifest/icon-files`](./docs/rules/manifest-icon-files.md) | warning | Arquivos de ícone carregam |
| [`install/https`](./docs/rules/install-https.md) | error | HTTPS (ou localhost) |
| [`install/viewport`](./docs/rules/install-viewport.md) | error | Meta viewport |
| [`install/apple-touch-icon`](./docs/rules/install-apple-touch-icon.md) | warning | Ícone para iOS |
| [`install/theme-color`](./docs/rules/install-theme-color.md) | warning | Meta theme-color |
| [`sw/registered`](./docs/rules/sw-registered.md) | warning | Service worker registrado |
| [`sw/available`](./docs/rules/sw-available.md) | error | Service worker servido como JavaScript |
| [`sw/precache`](./docs/rules/sw-precache.md) | warning | Precache do app shell |
| [`sw/navigation-strategy`](./docs/rules/sw-navigation-strategy.md) | warning | Estratégia para navegação |
| [`sw/offline-fallback`](./docs/rules/sw-offline-fallback.md) | warning | Fallback offline |
<!-- RULES:END -->

## Resultado real (2026-12-29)

Os dois PWAs do autor foram auditados com a v0.1.0 nas URLs públicas. A primeira execução no ConsultaSim encontrou um erro real (service worker bloqueado pelo middleware de login); o achado virou a correção do [PR #1](https://github.com/GabrielLeandroSilva/consulta-sim/pull/1) (`fix: libera sw.js e chunks do next-pwa no middleware`, commit `7336718`). Números atuais do `--json` após o deploy:

### ConsultaSim — `https://consulta-sim.vercel.app/`

```text
Resumo (pós-correção): 0 erros · 6 warnings · 1 info · 17 ok · 0 pulados   (exit 0)
```

| Regra | Severidade | Achado |
|---|---|---|
| `sw/available` | — | ✅ passa: `/sw.js` responde 200 `application/javascript` (após isentar o SW no middleware). |
| `sw/precache` | — | ✅ passa: `precacheAndRoute` (workbox) com o app shell. |
| `sw/navigation-strategy` | — | ✅ passa: `registerRoute("/", NetworkFirst(...))`. |
| `sw/offline-fallback` | warning | O service worker não tem fallback offline (`setCatchHandler`/`caches.match('/offline.html')`). |
| `manifest/maskable-icon` | warning | Manifest sem ícone `purpose: "maskable"`. |
| `manifest/id` | warning | Manifest sem `id` estável. |
| `manifest/lang` | warning | Manifest sem `lang`. |
| `manifest/screenshots` | warning | Nenhum screenshot declarado. |
| `sw/registered` | warning | Nenhuma chamada `serviceWorker.register(...)` com URL literal nos 14 scripts analisados (o registro pode ser dinâmico — o relatório sugere confirmar no DevTools). |
| `manifest/dir` | info | Sem `dir` (padrão `ltr`). |

> **O que a primeira auditoria encontrou (e virou correção):** antes do PR #1 o ConsultaSim dava **1 erro · 5 warnings · 1 info · 14 ok · 3 pulados** (exit 1): `GET /sw.js` devolvia **HTML** (`text/html`) redirecionado para `/login`, porque o `middleware.ts` isentava `login`, `_next/static`, `_next/image`, `icons`, `manifest.json` e `favicon.ico` — mas **não isentava `/sw.js`** (nem os chunks `workbox-*.js` / `swe-worker-*.js`). Sem sessão, o navegador rejeitava o registro do service worker. A correção isentou esses arquivos no `matcher` (mantendo as rotas do app protegidas) e foi validada em produção: `/sw.js`, `workbox-*.js` e `swe-worker-*.js` agora respondem 200 como JavaScript e `sw/available` passa.

### AnotaSim — `https://anota-sim.vercel.app/`

```text
Resumo: 0 erros · 6 warnings · 1 info · 17 ok · 0 pulados   (exit 0)
```

| Regra | Severidade | Achado |
|---|---|---|
| `sw/precache` | — | ✅ passa: `precacheAndRoute` (workbox) com o app shell. |
| `sw/navigation-strategy` | — | ✅ passa: `registerRoute("/", NetworkFirst(...))`. |
| `sw/available` | — | ✅ passa: `/sw.js` responde 200 `application/javascript` (6,3 KB). |
| `sw/offline-fallback` | warning | O service worker não tem fallback offline (`setCatchHandler`/`caches.match('/offline.html')`). |
| `manifest/maskable-icon` | warning | Manifest sem ícone `purpose: "maskable"`. |
| `manifest/id` | warning | Manifest sem `id` estável. |
| `manifest/lang` | warning | Manifest sem `lang`. |
| `manifest/screenshots` | warning | Nenhum screenshot declarado. |
| `sw/registered` | warning | Nenhuma chamada `serviceWorker.register(...)` com URL literal nos 15 scripts analisados (registro pode ser dinâmico). |
| `manifest/dir` | info | Sem `dir` (padrão `ltr`). |

Nos dois casos os ícones 192/512 e o manifest estão corretos; o que falta são campos de qualidade do manifest e fallback offline no service worker. Os dois PWAs usam service worker por workbox (`next-pwa` / `@ducanh2912/next-pwa`).

## Como funciona

```text
alvo (URL ou pasta)
   │
   ├─ modo URL: GET página → <link rel="manifest"> → manifest JSON
   │            → scripts inline + até 12 scripts de mesma origem (busca registro do SW)
   │            → /sw.js ou /service-worker.js (ou URL do registro): status, Content-Type, HTML?
   │            → ícones do manifest (status/Content-Type)
   │
   └─ modo pasta: index.html (ou out/ dist/ build/) → manifest local → ícones no build
                  → scripts inline + .js/.mjs do build → sw.js local
   │
   └─ 24 regras (src/rules.ts) → relatório (terminal ou JSON) → exit code
```

- **Zero dependências de runtime** (`src/loader.ts` usa `fetch` nativo e `node:fs`).
- **Regras puras e testáveis** (`src/rules.ts`): cada uma recebe um `PageSnapshot` e devolve `pass`/`fail`/`skip` com mensagem e dica.
- **Detecção estática do service worker**: procura `serviceWorker.register(...)` em scripts inline e em scripts da mesma origem; nos bundles externos exige URL literal para não confundir com o código interno do `workbox-window`. Se não achar, emite **warning** (não error), porque o registro pode ser dinâmico.
- **Validação do service worker como o navegador faria**: precisa ser 200, Content-Type de JavaScript (`application/javascript`, `text/javascript` etc.), corpo não vazio e não pode ser HTML (ex.: redirect para login/SPA fallback).
- **Bundle único** `dist/cli.js` (esbuild, ~51 KB) commitado para `npx github:...` funcionar sem passo de build.
- **Docs geradas** a partir do registro de regras (`npm run docs`); o CI falha se `dist/` ou `docs/rules/` estiverem desatualizados.

## Limitações honestas da v0.1.0

- **Análise estática, sem browser**: o `pwa-doctor` não executa o service worker nem simula offline; ele valida o arquivo, o MIME e os padrões de precache/navegação/fallback (workbox ou cache API). O comportamento real offline deve ser confirmado no DevTools > Application.
- **Detecção de registro é heurística**: cobre scripts inline e até 12 scripts de mesma origem; registro por bundler com URL em variável pode virar warning (não error).
- **Manifest**: valida os campos e o formato declarado dos ícones/screenshots; não mede as dimensões reais das imagens nem busca screenshots.
- **Uma página por auditoria**: não rastreia links nem valida rotas internas.
- **Modo pasta** não avalia HTTPS (fica como `skip`).
- **Fora do escopo da v0.1.0**: performance/Lighthouse, regras específicas de framework, GitHub Action oficial (v0.2 deve rodar o CLI via composite), telemetria.

## Desenvolvimento

```bash
npm ci
npm run check        # typecheck + build + 63 testes (Vitest) + docs em dia
npm test             # build + testes
npm run docs         # regenera docs/rules/*.md e a tabela deste README
node dist/cli.js fixtures/good-pwa --verbose
```

Estrutura:

```text
src/
  cli.ts       # parsing de flags, exit codes, ajuda/versão
  audit.ts     # executa as regras sobre o snapshot e monta o relatório
  loader.ts    # modo URL (fetch) e modo pasta (fs), detecção de SW/ícones
  rules.ts     # registro das 24 regras (id, severidade, docs, run)
  html.ts      # parser leve de tags/atributos e detecção de registro
  report.ts    # saída terminal (ANSI) e JSON
  types.ts     # contratos
scripts/
  build.mjs    # bundle esbuild → dist/cli.js
  gen-docs.mjs # gera docs/rules/*.md e a tabela do README (--check no CI)
fixtures/
  good-pwa/    # PWA de exemplo que passa em todas as regras
tests/         # 63 testes: html, rules (pasta), URL (servidor local), CLI (spawn), docs/report
docs/rules/    # uma página por regra (gerada)
docs/media/    # screenshot do terminal
```

O CI (GitHub Actions) roda `npm ci && npm run check` em Node 22, um smoke test do CLI no fixture e falha se `dist/` ou `docs/` não estiverem commitados como o build gera.

## Licença

[MIT](./LICENSE) © Gabriel Leandro Silva
