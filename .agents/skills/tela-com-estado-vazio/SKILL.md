---
name: tela-com-estado-vazio
description: Use ao criar ou alterar uma página, rota ou componente de tela do app (Nuxt 4, shadcn-vue, Tailwind v4), principalmente as que leem do banco. Garante o estado vazio da §11.2 do desenho, zero erro no console com banco vazio, acessibilidade e o teste Playwright do projeto `vazio`. Não use para mudança só de banco ou de Edge Function.
---

# Tela com estado vazio

O banco vazio é o estado inicial do produto. Uma tela que quebra ou fica em branco sem dados é defeito.

## Passos

1. Leia a tela no desenho (§11.1) e a linha dela na tabela de estados vazios (§11.2). A tela decide o que mostrar com `estado_onboarding()` e `estado_do_dia()` (composable `useEstadoApp()`); não duplique essa lógica no componente.
2. Liste os estados da tela **antes** de codar: carregando, vazio (cada causa da §11.2), erro, com dados, e o papel (estudante ou admin). Cada um tem texto e ação definidos.
3. Use o componente `EstadoVazio` (título, frase, ação opcional). Se ele ainda não existe, crie-o na E2 e reutilize nas demais telas. Texto da §11.2 vale literalmente; mudou o texto, mude o desenho.
4. Componente de UI: só shadcn-vue pela CLI (`npx shadcn-vue@latest add nome`). Consulte a documentação atual pelo MCP `context7` ou `shadcn_vue` antes de usar uma API que você não tem certeza.
5. Regra de negócio testável vai para `app/lib` (função pura, Vitest). O componente só apresenta.
6. Chamada ao banco por RPC. Trate o erro por código (`DL001`, `42501`), com mensagem em pt-BR; nunca mostre texto cru do Postgres.

## Qualidade obrigatória

- Mobile primeiro: confira em 360 px. Alvos de toque de pelo menos 44 px.
- Acessibilidade: rótulos nos campos, foco visível, ordem de tabulação, contraste (axe). Estado vazio com `role="status"` quando muda sem ação do usuário.
- Movimento: respeite `prefers-reduced-motion`.
- Nenhum `console.error` ou aviso de hidratação.

## Teste (Playwright)

- Projeto **`vazio`** (banco recém-migrado, sem seed): abra a rota e confira o texto do estado vazio e **zero erro no console**. Acrescente a rota à suíte que percorre todas as rotas.
- Projeto **`com-dados`** (com `seed-dev.sql`): o caminho com dados.
- Rode axe na página. Suba o app apontando para o Supabase **local** (`npm run db:reset:vazio` antes do projeto `vazio`).
- Use o MCP `playwright` para olhar a tela de verdade (captura em 360 px e em desktop) e descreva o que viu; não declare "ficou bom" sem olhar.

## Rodar

```
npm run lint && npm run typecheck && npm test
npm run test:e2e -- --project=vazio
npm run test:e2e -- --project=com-dados
```

## Ao terminar

Liste as rotas e os estados cobertos, a saída dos testes e o que não foi testado (por exemplo, leitor de tela real). Se a etapa acabou, `$encerrar-etapa`.
