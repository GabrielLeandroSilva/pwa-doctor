---
id: manifest/exists
title: "Manifest presente e válido"
severity: error
generated: true
---

# manifest/exists

**Manifest presente e válido** · severidade `error`

## Por que importa

Sem um manifest o navegador não sabe nome, ícone, start_url e display; o app não é instalável. Manifest quebrado (404, HTML ou JSON inválido) tem o mesmo efeito.

## Como corrigir

Declare <link rel="manifest" href="/manifest.webmanifest"> no <head> e sirva o arquivo com status 200 e JSON válido.

## Exemplo

```
<link rel="manifest" href="/manifest.webmanifest">
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
