---
id: manifest/display
title: "Modo display instalável"
severity: error
generated: true
---

# manifest/display

**Modo display instalável** · severidade `error`

## Por que importa

display define a janela ao abrir o app instalado; "browser" não dá aparência de app e não conta como modo instalável.

## Como corrigir

Use "display": "standalone" (ou "fullscreen"/"minimal-ui").

## Exemplo

```
"display": "standalone"
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
