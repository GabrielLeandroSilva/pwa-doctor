---
id: manifest/screenshots
title: "Screenshots para instalação rica"
severity: warning
generated: true
---

# manifest/screenshots

**Screenshots para instalação rica** · severidade `warning`

## Por que importa

screenshots com src e sizes alimentam o prompt de instalação com imagens (Chrome/Android e desktop); sem eles o navegador mostra só o ícone.

## Como corrigir

Adicione "screenshots" com "src", "sizes" (ex.: "1280x720") e "type".

## Exemplo

```
{ "src": "/screenshots/home.png", "sizes": "1280x720", "type": "image/png" }
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
