---
id: manifest/icon-files
title: "Arquivos de ícone carregam"
severity: warning
generated: true
---

# manifest/icon-files

**Arquivos de ícone carregam** · severidade `warning`

## Por que importa

Ícone declarado que retorna 404, HTML ou não existe no build não aparece na instalação nem na splash screen.

## Como corrigir

Confira se cada "src" em "icons" existe no build e responde 200 com imagem.

## Exemplo

```
GET /icons/icon-192.png → 200 image/png
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
