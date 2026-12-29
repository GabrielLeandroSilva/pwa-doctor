# Regras do pwa-doctor

Cada regra tem id, severidade, mensagem acionável e dica de correção. A severidade `error` faz o CLI sair com código 1 por padrão; `warning` só faz sair com 1 com `--fail-on warning`; `info` nunca altera o código de saída.

| Regra | Severidade | O que verifica |
|---|---|---|
| [`manifest/exists`](./manifest-exists.md) | error | Manifest presente e válido |
| [`manifest/name`](./manifest-name.md) | error | Campo name |
| [`manifest/short-name`](./manifest-short-name.md) | warning | Campo short_name |
| [`manifest/start-url`](./manifest-start-url.md) | error | Campo start_url |
| [`manifest/display`](./manifest-display.md) | error | Modo display instalável |
| [`manifest/icons-192`](./manifest-icons-192.md) | error | Ícone 192×192 |
| [`manifest/icons-512`](./manifest-icons-512.md) | error | Ícone 512×512 |
| [`manifest/maskable-icon`](./manifest-maskable-icon.md) | warning | Ícone maskable |
| [`manifest/theme-color`](./manifest-theme-color.md) | warning | Campo theme_color |
| [`manifest/background-color`](./manifest-background-color.md) | warning | Campo background_color |
| [`manifest/id`](./manifest-id.md) | warning | Campo id |
| [`manifest/lang`](./manifest-lang.md) | warning | Campo lang |
| [`manifest/dir`](./manifest-dir.md) | info | Campo dir |
| [`manifest/screenshots`](./manifest-screenshots.md) | warning | Screenshots para instalação rica |
| [`manifest/icon-files`](./manifest-icon-files.md) | warning | Arquivos de ícone carregam |
| [`install/https`](./install-https.md) | error | HTTPS (ou localhost) |
| [`install/viewport`](./install-viewport.md) | error | Meta viewport |
| [`install/apple-touch-icon`](./install-apple-touch-icon.md) | warning | Ícone para iOS |
| [`install/theme-color`](./install-theme-color.md) | warning | Meta theme-color |
| [`sw/registered`](./sw-registered.md) | warning | Service worker registrado |
| [`sw/available`](./sw-available.md) | error | Service worker servido como JavaScript |
| [`sw/precache`](./sw-precache.md) | warning | Precache do app shell |
| [`sw/navigation-strategy`](./sw-navigation-strategy.md) | warning | Estratégia para navegação |
| [`sw/offline-fallback`](./sw-offline-fallback.md) | warning | Fallback offline |
