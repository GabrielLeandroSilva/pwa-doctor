---
id: install/apple-touch-icon
title: "Ícone para iOS"
severity: warning
generated: true
---

# install/apple-touch-icon

**Ícone para iOS** · severidade `warning`

## Por que importa

O iOS não usa o ícone do manifest para a home screen; sem apple-touch-icon o atalho fica com um print da página.

## Como corrigir

Adicione <link rel="apple-touch-icon" href="/icons/icon-192.png"> no <head>.

## Exemplo

```
<link rel="apple-touch-icon" href="/icons/icon-192.png">
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
