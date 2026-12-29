---
id: sw/navigation-strategy
title: "Estratégia para navegação"
severity: warning
generated: true
---

# sw/navigation-strategy

**Estratégia para navegação** · severidade `warning`

## Por que importa

Navegações (request.mode === "navigate") precisam de estratégia no fetch; sem isso abrir ou recarregar offline cai na página de erro do navegador.

## Como corrigir

Trate navegação no fetch (mode === "navigate", NavigationRoute ou registerRoute("/")).

## Exemplo

```
if (event.request.mode === 'navigate') { event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html'))); }
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
