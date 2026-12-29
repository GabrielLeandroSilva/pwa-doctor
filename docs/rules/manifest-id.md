---
id: manifest/id
title: "Campo id"
severity: warning
generated: true
---

# manifest/id

**Campo id** · severidade `warning`

## Por que importa

id dá identidade estável ao PWA; sem ele o navegador usa start_url e a instalação pode duplicar se a URL mudar.

## Como corrigir

Adicione "id": "/" (ou um caminho estável).

## Exemplo

```
"id": "/"
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
