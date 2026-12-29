---
id: sw/registered
title: "Service worker registrado"
severity: warning
generated: true
---

# sw/registered

**Service worker registrado** · severidade `warning`

## Por que importa

O service worker só ativa offline se for registrado; a auditoria estática pode não enxergar registro dinâmico feito por bundlers.

## Como corrigir

Registre no client (navigator.serviceWorker.register("/sw.js")) ou confirme em DevTools > Application > Service Workers.

## Exemplo

```
navigator.serviceWorker.register('/sw.js')
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
