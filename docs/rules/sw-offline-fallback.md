---
id: sw/offline-fallback
title: "Fallback offline"
severity: warning
generated: true
---

# sw/offline-fallback

**Fallback offline** · severidade `warning`

## Por que importa

Um fallback offline garante uma página amigável quando uma rota não está em cache; sem ele o usuário vê o erro do navegador.

## Como corrigir

Adicione um offline.html ao precache e responda com caches.match("/offline.html") quando a rede falhar.

## Exemplo

```
fetch(event.request).catch(() => caches.match('/offline.html'))
```

---

[← Índice de regras](./README.md) · [README do projeto](../../README.md)
