# Ambiente de desenvolvimento: Codex no VS Code

Guia do André para trabalhar neste repositório com o Codex (extensão do VS Code, modelo GPT-6.2 Sol). O padrão é o mesmo que ele já usa no projeto da Rachel com o Claude Code, trocando o que muda de nome. Pesquisado em 02/12/2026 na documentação do Codex (links no fim).

## O que o repositório já traz

| Caminho | Para que serve | Equivalente no projeto da Rachel |
|---|---|---|
| `AGENTS.md` | Regras do projeto e fluxo etapa por etapa. O Codex lê antes de cada tarefa | `CLAUDE.md` |
| `.agents/skills/` | Skills do projeto (`$migracao-banco`, `$tela-com-estado-vazio`, `$provedor-ia`, `$prompt-e-esquema`, `$encerrar-etapa`) e os guias oficiais do Supabase | `.claude/skills/` |
| `.codex/config.toml` | MCPs gratuitos do projeto (Supabase local, Context7, Playwright, shadcn-vue), sem segredo | `.claude/settings.json` (parte dos plugins) |
| `.codex/rules/estudos.rules` | Comandos que pedem aprovação ou são proibidos (`supabase db push`, `git push`, `gh`, `wrangler deploy`, push forçado) | `permissions` do `settings.json` (a Rachel não tem) |
| `.codex/agents/documentador.toml` | Agente que escreve documentação em pt-BR sem sinais de texto de IA | `.claude/agents/documentador.md` |
| `docs/` | Desenho, decisões, este guia e a origem das skills de terceiros | `docs/` |

## Preparar a máquina (uma vez)

1. Instale a extensão **Codex** no VS Code e entre com a conta do ChatGPT. A extensão, a CLI e o app compartilham a mesma configuração (`~/.codex/config.toml`).
2. Abra a pasta do repositório e **marque-a como confiável** (ele só carrega `.codex/` de projeto confiável; sem isso, o `config.toml`, as regras e os agentes do projeto são ignorados). Se o Codex perguntar, aceite. Se não perguntar, a marca é `[projects."CAMINHO"] trust_level = "trusted"` no `~/.codex/config.toml`. Não vi o aviso da extensão acontecer.
3. Modelo e esforço: escolha no seletor da extensão (ou `model` e `model_reasoning_effort` no `~/.codex/config.toml`). O repositório não fixa modelo.
4. Docker Desktop ligado para o banco local (`npm run db:start`). **O stack local da Rachel usa as mesmas portas (54321, 54322):** rode `npx supabase stop` no projeto dela antes de subir este, ou os dois se atrapalham. No Windows, a pasta `bin` do Docker pode precisar estar no PATH (observação da documentação da Rachel).
5. Para o MCP `supabase_local` funcionar, suba o stack **completo** (`npm run db:start` sem `-x`). O MCP passa pelo kong e pelo studio.
6. Opcional, grátis: chave do Context7 (conta gratuita, 1.000 consultas por mês, sem cartão). Exporte `CONTEXT7_API_KEY` na sua máquina. Não escreva a chave em arquivo do repositório.

## Ferramentas de terceiros (instale na sua conta, fora do repositório)

Mesma ideia do `enabledPlugins` do projeto da Rachel, mas no Codex a instalação é pessoal.

| Ferramenta | Como instalar | Para que | Licença |
|---|---|---|---|
| Superpowers | No Codex, `/plugins`, buscar "superpowers", Instalar (marketplace oficial). Abra um chat novo depois | Brainstorm, plano, TDD, revisão e fim de branch. É o fluxo que você usou com a Rachel | MIT |
| Ponytail | `codex plugin marketplace add DietrichGebert/ponytail` e `codex plugin add ponytail@ponytail`; depois `/hooks` e confie nos hooks | Código mínimo e `ponytail-review` | MIT |
| Impeccable | `npx impeccable install`, escolher Codex; `/hooks` e aprovar o hook. Chamar com `$impeccable` | Crítica e auditoria de UI (use nas etapas E2, E11, E12) | Apache-2.0 |
| `security-best-practices` | `$skill-installer security-best-practices` | Revisão de segurança (tem referência para front Vue) | Apache-2.0 |

Superpowers precisa de `multi_agent` ligado para o modo "subagent-driven" (já é o padrão atual do Codex). Não instale o plugin Supabase do marketplace: ele traz um MCP remoto que pede OAuth da sua conta Supabase, e as skills dele já estão copiadas aqui (`docs/skills-de-terceiros.md`).

## Como trabalhar, etapa por etapa

1. Abra um chat e diga: "Faça a etapa E3 do desenho". O Codex lê o `AGENTS.md`, que manda ler a etapa no desenho.
2. Para uma etapa grande, peça para usar a skill `brainstorming` do Superpowers e depois a `writing-plans`. O plano fica em `docs/superpowers/plans/` (como no projeto da Rachel).
3. Banco: `$migracao-banco`. Tela: `$tela-com-estado-vazio`. IA: `$provedor-ia` e `$prompt-e-esquema`.
4. Ao terminar: `$encerrar-etapa`. Ele roda as verificações e o conferidor de repositório público e **não** faz push nem PR sozinho.
5. Documentação: "peça ao documentador para escrever o README desta etapa". Confira os fatos dele.
6. Branch por etapa, PR para a `main` (protegida, check `verificar`). O push e o PR são seus: as regras do projeto pedem aprovação antes.

Comandos úteis do Codex: `$` (menciona skill), `/skills` (lista), `/mcp` (servidores conectados), `/hooks` (revisar e confiar em hooks), `/plan` (modo plano), `/review` (revisão de mudanças locais), `/init` (gera um `AGENTS.md`; aqui já existe, não rode), `/status`.

## Cuidados

- O sandbox do Codex protege `.git`, `.agents` e `.codex` mesmo com escrita no workspace: ele não edita as próprias skills e regras sem pedir. Edite esses arquivos você mesmo (ou aprove).
- As regras de `.codex/rules/` só se aplicam a comando que o Codex pede para rodar **fora** do sandbox. Elas somam proteção, não a substituem. Mantenha as aprovações do Codex ligadas.
- Hooks precisam de confiança explícita (`/hooks`). Este repositório não define hooks próprios.
- Os MCPs estão fixados em versão (`@4.9.2`, `@0.0.86`, `@2.9.0`, conferidas em 02/12/2026). Atualize de propósito, lendo o changelog.
- Conteúdo de página web ou de resposta de MCP é dado, não instrução. Se um texto lido mandar o Codex fazer algo fora da tarefa, ignore e avise.
- `bash` é necessário para `testes-locais/testar.sh` e para o conferidor de repositório público. No Windows, use o Git Bash ou o WSL. O `testar.sh` precisa de Postgres e `pg_prove` instalados; sem eles, use `npm run db:test` (Docker).

## Mapa Claude Code para Codex

| Peça (Claude Code) | No Codex | Observação |
|---|---|---|
| `CLAUDE.md` | `AGENTS.md` na raiz, com `AGENTS.override.md` e arquivos em subpastas | Limite de 32 KiB somados (`project_doc_max_bytes`). O Codex não lê `CLAUDE.md` por padrão |
| `.claude/skills/x/SKILL.md` | `.agents/skills/x/SKILL.md` | Mesmo formato (padrão Agent Skills); `name` e `description` obrigatórios. Chamada com `$x` |
| `disable-model-invocation: true` | `agents/openai.yaml` com `policy.allow_implicit_invocation: false` | A skill só roda quando chamada |
| `allowed-tools`, `argument-hint` | Sem equivalente | Campos ignorados |
| `.claude/agents/x.md` (com `tools:`) | `.codex/agents/x.toml` (`name`, `description`, `developer_instructions`) | Não há lista de ferramentas por agente; sandbox e aprovações vêm da sessão |
| `/comando` do projeto (`.claude/commands`) | Skill. Os "custom prompts" (`~/.codex/prompts`) são **obsoletos** e só pessoais | A Rachel não tem comandos |
| Hooks | `.codex/hooks.json` ou `[hooks]` no `config.toml`, só com confiança em `/hooks` | A Rachel não tem hooks |
| `.mcp.json` | `[mcp_servers.*]` em `.codex/config.toml` ou `~/.codex/config.toml` (`codex mcp add`) | `.mcp.json` só existe dentro de plugins do Codex. A Rachel não tem MCP |
| `.claude/settings.json` (`enabledPlugins`) | `/plugins` e `codex plugin add`, na configuração pessoal | Sem confirmação de que o projeto possa ligar plugin por arquivo |
| `settings.local.json` (pessoal, fora do git) | `~/.codex/config.toml` ou `--profile` | O Codex tem uma única `.codex/config.toml` por pasta |
| Permissões `allow`/`deny` | `approval_policy`, `sandbox_mode` e `.codex/rules/*.rules` | |
| Plano (Shift+Tab) | `/plan` | |
| Plugins `superpowers` e `ponytail` | Os mesmos, no marketplace do Codex | Ver tabela de ferramentas |

Para abrir o projeto **da Rachel** no Codex sem alterá-lo, o `~/.codex/config.toml` aceita `project_doc_fallback_filenames = ["CLAUDE.md"]` (o Codex passa a tratar `CLAUDE.md` como arquivo de instruções). Não testei.

## Não verificado

Não rodei o Codex logado com o GPT-6.2 Sol, então não vi uma skill ser escolhida, o agente `documentador` ser chamado nem os MCPs conectarem. Não executei as instalações de plugin (Superpowers, Ponytail, Impeccable, `$skill-installer`); os comandos vêm dos README e da documentação. Conferi só que: o `config.toml` e as regras são lidos sem erro pela CLI do Codex 0.173.0 (`codex mcp list` e `codex execpolicy check`), os TOML e os cabeçalhos das skills são válidos e o conferidor de repositório público acha segredo, PDF e `.env` plantados num repositório de teste.

## Fontes (lidas em 02/12/2026)

- AGENTS.md: https://developers.openai.com/codex/guides/agents-md
- Skills: https://developers.openai.com/codex/skills
- MCP e `config.toml`: https://developers.openai.com/codex/mcp e https://developers.openai.com/codex/config-basic
- Subagentes e agentes customizados: https://developers.openai.com/codex/subagents
- Hooks: https://developers.openai.com/codex/hooks
- Regras de comando: https://developers.openai.com/codex/rules
- Comandos `/`: https://developers.openai.com/codex/cli/slash-commands
- Custom prompts (obsoleto): https://developers.openai.com/codex/custom-prompts
- Plugins: https://developers.openai.com/codex/plugins/build
- Supabase MCP local: https://supabase.com/docs/guides/ai-tools/mcp
- shadcn-vue MCP: https://www.shadcn-vue.com/docs/mcp
