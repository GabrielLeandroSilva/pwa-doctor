---
id: install/https
title: "HTTPS (ou localhost)"
severity: error
generated: true
---

# install/https

**HTTPS (ou localhost)** · severidade `error`

## Por que importa

Service worker e instalação de PWA só funcionam em HTTPS (ou localhost); em HTTP o navegador bloqueia o registro.

## Como corrigir

Publique em HTTPS (Vercel, Netlify, Cloudflare Pages etc.) e audite a URL final.

## Exemplo

```
https://meu-app.vercel.app
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
