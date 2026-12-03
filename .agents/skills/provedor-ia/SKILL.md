---
name: provedor-ia
description: Use ao criar ou mudar um adaptador de provedor de IA (Gemini, Groq, Cloudflare Workers AI, Z.ai, OpenRouter), a escolha de modelo, o controle de cota ou o FakeAdapter nas Edge Functions. Não use para só editar o texto de um prompt (use $prompt-e-esquema).
---

# Provedor de IA

Regras: custo zero, cota respeitada, nenhuma chamada real em teste, troca de modelo sem mexer em código.

## Antes de começar

1. Leia desenho §6 (provedores, escolha e §6.4 avaliação), §9.2 (etapas) e §13 (limites). Abra `anexos/provedores.ts` (contrato `ProvedorLLM` e `ProvedorEmbedding`).
2. **Confirme a documentação atual do provedor** (modelo, limite, formato de saída estruturada, termos de uso) pelo MCP `context7` ou pela página oficial. Os números do desenho têm data de 02/12/2026; não os copie sem conferir.
3. Plano gratuito apenas. Se a única forma de usar é cartão ou saldo, **pare e pergunte** (regra de custo zero). Provedor cujos termos proíbem produção (NVIDIA) fica só em `scripts/avaliar-modelos`.

## Como implementar

- Um adaptador por família em `supabase/functions/_shared/provedores/`, que implementa `ProvedorLLM` ou `ProvedorEmbedding`. O `id` é o mesmo de `provedores_modelo.id`.
- Entrada: esquema JSON da etapa. Saída: `validar` (Zod gerado do esquema) sobre o JSON, **sempre**. JSON inválido: uma nova tentativa, depois `ErroDeSaidaInvalida`.
- 429 ou cota esgotada: `ErroDeCota` com `tentarDepoisEm` (respeite `Retry-After`). O orquestrador grava `bloqueado_ate` e **adia** a tarefa; não descarta. 5xx e timeout: `ErroTransitorio` e tenta outro modelo (no Gemini o 503 também consome cota diária).
- Respeite o `AbortSignal` (janela de 110 s). Registre tokens e latência em `registrar_execucao`; reserve cota com `reservar_cota` antes de chamar.
- Chave só por `Deno.env.get`. Nunca em log, em mensagem de erro, em teste ou no repositório. Nome da variável entra no `.env.example` (sem valor).
- Modelo novo = linha nova em `provedores_modelo` (migração de dados **só de configuração**, sem segredo) e, se preciso, família nova de adaptador.

## Testes

- `FakeAdapter` (crie em `_shared/provedores/fake.ts` se ainda não existir): respostas programadas (sucesso, JSON inválido, 429 com `Retry-After`, 503, timeout). Nenhum teste de CI chama API real.
- Cubra com `deno test` a saída válida, JSON inválido com nova tentativa, adiamento por 429 ou cota esgotada, troca de modelo após falha transitória e erro de chave ausente sem expor o segredo.
- Teste de contrato que roda os mesmos casos em todo adaptador real contra um servidor HTTP falso local.
- Avaliação com modelo real é um passo **manual** do André, via harness (E10), nunca no CI.

## Ao terminar

Diga qual documentação consultou (link e data), o limite gratuito confirmado e o que ficou sem teste real. Se a etapa acabou, `$encerrar-etapa`.
