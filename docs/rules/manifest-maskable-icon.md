---
id: manifest/maskable-icon
title: "Ícone maskable"
severity: warning
generated: true
---

# manifest/maskable-icon

**Ícone maskable** · severidade `warning`

## Por que importa

Android recorta ícones em círculos/squircles; sem um ícone maskable o ícone pode aparecer cortado ou com bordas.

## Como corrigir

Adicione um ícone 512×512 com "purpose": "maskable" (com área de segurança).

## Exemplo

```
{ "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
