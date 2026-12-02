# Skills e plugins de terceiros: o que reaproveitar

Pesquisa de 02/12/2026. Regra: reaproveitar o que já existe, copiar só o que tem licença que permite e criar do zero só o que é específico do projeto.

## Copiado para este repositório (`.agents/skills/`)

| Skill | Origem | Licença | Versão copiada |
|---|---|---|---|
| `supabase` | https://github.com/supabase/agent-skills (`skills/supabase`) | MIT, © 2026 Supabase (arquivo `LICENSE` em cada pasta) | commit `c9be0e9` (02/10/2026), skill 0.1.2 |
| `supabase-postgres-best-practices` | https://github.com/supabase/agent-skills (`skills/supabase-postgres-best-practices`) | MIT, © 2026 Supabase | commit `c9be0e9`, skill 1.1.1 |

Não alterei nenhum arquivo copiado (só tirei o `CHANGELOG.md`). Para atualizar: clonar o repositório, comparar e recopiar as duas pastas, mantendo o `LICENSE`. A skill `supabase` manda conferir o changelog e a documentação do Supabase antes de implementar; vale seguir.

Atenção: os dois guias são genéricos. Em conflito, valem `$migracao-banco` e o desenho. Exemplo: a skill `supabase` sugere gerar a migração com `db pull`; aqui a migração é escrita à mão e testada com pgTAP.

## Instalar na conta do André (não copiar para o repositório)

| Item | Link | Licença | Por que |
|---|---|---|---|
| Superpowers (plugin) | https://github.com/obra/superpowers; no marketplace oficial do Codex (`plugins/superpowers` em https://github.com/openai/plugins, v6.3.0 na cópia que li) | MIT | O fluxo brainstorm, plano, TDD, revisão e fim de branch que ele usou na Rachel |
| Ponytail (plugin) | https://github.com/DietrichGebert/ponytail | MIT | Código mínimo e revisão (`ponytail-review`); cobre o que se pediria de KISS e YAGNI |
| Impeccable (skill) | https://github.com/pbakaus/impeccable | Apache-2.0 | Crítica e auditoria de UI; instalador tem destino Codex (`.agents/skills`) |
| `security-best-practices` | https://github.com/openai/skills (`skills/.curated/security-best-practices`; o repositório está marcado como obsoleto e aponta para https://github.com/openai/plugins) | Apache-2.0 (`LICENSE.txt` da skill) | Tem referência de segurança para front Vue. Não confirmei que ela exista em `openai/plugins` |

Skills de UI do Emil Kowalski (as que a Rachel já usa em `.claude/skills/`, cada uma com `LICENSE` MIT na pasta; o repositório https://github.com/emilkowalski/skill tem licença MIT, mas não confirmei que seja a origem exata das cópias dela) servem para as telas E2, E11 e E12 se o André quiser o mesmo acabamento. Como são `SKILL.md` simples, copiam para `.agents/skills/` com a licença. Não as incluí: o app da Julia é utilitário, não vitrine.

## Conferidos e não adotados

| Item | Motivo |
|---|---|
| Plugin Supabase do marketplace do Codex (`plugins/supabase` em `openai/plugins`, MIT, repositório `supabase-community/supabase-plugin`) | As duas skills úteis já estão copiadas. O plugin traz um MCP remoto (`https://mcp.supabase.com/mcp`) que pede login na conta do André e dá acesso a projetos reais. Para este projeto, o MCP local basta |
| Plugin `build-web-apps` (`openai/plugins`, MIT) | Skills de React e Next; o app é Vue. A de shadcn é do shadcn/ui React. Use a skill e o MCP do shadcn-vue |
| `antfu/skills` (`vue`, `nuxt`, https://github.com/antfu/skills, MIT) | Alternativa gratuita para Vue e Nuxt. Os próprios autores avisam que é prova de conceito, e o MCP Context7 já traz a documentação atual. Reavaliar se o Codex errar APIs do Nuxt |
| Skill `shadcn-vue` (https://www.shadcn-vue.com/docs/skills, MIT) | Instalável com `npx skills add unovue/shadcn-vue`. Útil a partir da E2; não instalei porque o projeto ainda não tem `components.json` |
| `playwright` (`openai/skills`, Apache-2.0) | Usa `playwright-cli`. O MCP do Playwright e os testes do projeto já cobrem |
| Plugin `codex-security` (`openai/plugins`) | Licença "Proprietary" no `plugin.json` e lista `OPENAI_API_KEY` entre as variáveis que usa. Não verifiquei custo nem termos, então fica fora do custo zero garantido |
| Skills e plugins `quality-traction` (revisão DRY, KISS, YAGNI, `quality-test-scenarios`, `quality-e2e`) | Pertencem ao fluxo de suporte do trabalho do André (Jira, VTEX, padrões internos CR-NN). Li só as descrições, não o conteúdo, e não sei a licença. **Não copiar para um repositório público.** O que servem de ideia já está coberto pelo Ponytail e pelo Superpowers |
| Skills Figma | O app não tem projeto no Figma |

## Criado do zero (específico do projeto)

`$migracao-banco`, `$tela-com-estado-vazio`, `$provedor-ia`, `$prompt-e-esquema`, `$encerrar-etapa` (com o conferidor de repositório público), o agente `documentador` (adaptado do `documentador.md` da Rachel, do próprio André) e as regras de comando em `.codex/rules/estudos.rules`. Nenhum equivalente pronto cobre RLS com pgTAP deste banco, estado vazio obrigatório, FakeAdapter de IA com cota nem o fluxo etapa por etapa do desenho.

## Não verificado

Não li o conteúdo dos plugins `quality-traction`. Não confirmei se o plugin oficial Supabase (id 652 do catálogo do agente do André) é o mesmo `supabase-community/supabase-plugin` que está em `openai/plugins`: o catálogo dele não aparece para mim. As licenças vieram dos arquivos `LICENSE` dos repositórios e dos `plugin.json`.
