---
id: sw/available
title: "Service worker servido como JavaScript"
severity: error
generated: true
---

# sw/available

**Service worker servido como JavaScript** · severidade `error`

## Por que importa

O service worker precisa responder 200 com JavaScript (MIME de JS, corpo não vazio); HTML/redirecionamento para login ou Content-Type errado fazem o navegador rejeitar o registro.

## Como corrigir

Sirva /sw.js como JavaScript público, sem redirecionar para login/HTML e com Content-Type application/javascript.

## Exemplo

```
GET /sw.js → 200 application/javascript
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
