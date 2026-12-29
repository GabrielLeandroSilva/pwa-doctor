---
id: install/viewport
title: "Meta viewport"
severity: error
generated: true
---

# install/viewport

**Meta viewport** · severidade `error`

## Por que importa

Sem <meta name="viewport" content="width=device-width"> a página renderiza como desktop no celular e falha nos requisitos de PWA.

## Como corrigir

Inclua a meta viewport com width=device-width no <head>.

## Exemplo

```
<meta name="viewport" content="width=device-width, initial-scale=1">
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
