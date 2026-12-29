---
id: sw/precache
title: "Precache do app shell"
severity: warning
generated: true
---

# sw/precache

**Precache do app shell** · severidade `warning`

## Por que importa

Sem precache do app shell (HTML, JS, CSS, ícones) o app não abre offline mesmo com o service worker ativo.

## Como corrigir

Precacheie o app shell no evento install (ex.: cache.addAll([...]) ou workbox precacheAndRoute).

## Exemplo

```
caches.open('app-v1').then((cache) => cache.addAll(['/', '/index.html']))
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
