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
4. Ligue o Docker Desktop e rode `npm run db:start` para subir o Supabase local. A API usa a porta 54421 e o PostgreSQL usa a 54422. Os serviços da Rachel podem continuar nas portas 54321 e 54322.
5. Para usar o MCP `supabase_local` na porta 54421, suba todos os serviços (`npm run db:start` sem `-x`). A conexão passa pelo gateway Kong e pelo Studio.
6. Opcional, grátis: chave do Context7 (conta gratuita, 1.000 consultas por mês, sem cartão). Exporte `CONTEXT7_API_KEY` na sua máquina. Não escreva a chave em arquivo do repositório.

## Testar o banco local

Com o Supabase local em execução, rode os comandos abaixo. O primeiro recria o banco local só com as migrações, sem os dados fictícios de desenvolvimento.

```bash
npm run db:reset:vazio
npm run db:test
```

O teste roda 275 asserções pgTAP em dois fusos de sessão (`UTC` e `Pacific/Kiritimati`). O cron de reposição fica ocioso com o banco vazio ou com a reposição desligada. Com reposição habilitada e material fictício, o teste espera um lote de 20 tarefas e uma chamada a `gerar-questoes`.

Sem Docker, rode `bash testes-locais/testar.sh` em uma instância dedicada de PostgreSQL 17 com as extensões pgvector e pgTAP e o comando `pg_prove`. Use um superusuário local com acesso pelo socket Unix (por padrão, `/var/run/postgresql`). No Windows, use o WSL com o PostgreSQL instalado nele.

## Entrar no app local

1. Ligue o Docker Desktop e rode `npm run db:start`. Use o Supabase local para criar as contas e receber os links de acesso.
2. No `.env` da raiz, preencha `NUXT_PUBLIC_SUPABASE_URL` com `http://127.0.0.1:54421` e `NUXT_PUBLIC_SUPABASE_KEY` com a chave publicável local exibida pelo comando. O Git ignora o `.env`. Mantenha as chaves e os dados reais fora do repositório.
3. Abra o Studio local em `http://127.0.0.1:54423`. Em **Authentication > Users**, crie uma conta com e-mail fictício de `exemplo.test`. No **SQL Editor**, associe o UUID da conta a uma linha de `public.perfis` com o papel `estudante` ou `admin`. Use o passo 4 da seção 7.6 do desenho com os dados da conta fictícia. Uma conta sem perfil vê «Acesso não liberado».
4. Rode `npm run dev -- --host 127.0.0.1 --port 3000` e abra `http://127.0.0.1:3000/login`. Peça o link com o e-mail cadastrado. O Mailpit é a caixa de e-mail de teste e fica em `http://127.0.0.1:54424`. Abra o link da mensagem no mesmo navegador em que o solicitou.

## Testar o cadastro da prova e do edital

1. Em um banco local de teste, rode `npm run db:reset:vazio` antes de criar a conta fictícia e o perfil `admin` como descrito acima. O comando apaga os dados do banco local e reaplica as migrações.
2. Entre no app com a conta de teste e abra `/admin/onboarding`. Preencha o formulário com dados fictícios, clique em **Criar rascunho** e depois em **Ativar prova**.
3. Envie o [JSON fictício de exemplo](../exemplos/edital-importacao.exemplo.json) em **Arquivo JSON do edital** ou monte a árvore em **Editar manualmente**. Revise a prévia e clique em **Salvar edital**. O próximo passo é **Enviar materiais**.

## Testar o envio de materiais

1. Entre no app local com uma conta de teste e uma prova fictícia ativa. Abra **Materiais** e clique em **Adicionar o primeiro PDF**.
2. Crie um PDF fictício de até 50 MB e mantenha o arquivo fora do repositório. Selecione-o, preencha os dados e clique em **Enviar PDF**. Abra o material na lista e use **Abrir PDF original**. O arquivo fica no Storage, o serviço de arquivos do Supabase, em um espaço privado acessível aos membros do app.
3. Busque pelo título ou filtre por tipo e estado de ingestão, que indica a etapa de processamento. Clique em **Editar**, altere os dados e clique em **Salvar alterações**. Para remover o arquivo e o cadastro, clique em **Excluir** e depois em **Confirmar exclusão**.

Se a lista mostrar **Envio pendente**, clique em **Retomar envio** e selecione o mesmo PDF.

## Testar a extração de páginas

Em **Materiais**, abra o detalhe de um PDF enviado e clique em **Extrair páginas**. O navegador lê o PDF e salva as páginas em blocos de até 20. Se a extração for interrompida, recarregue a tela e clique em **Retomar extração**. O app reaproveita as páginas que já estão no banco.

O navegador guarda uma imagem JPEG de cada página com pouco texto no espaço privado `ocr-temp`. O material fica em **Aguardando OCR** até uma etapa posterior, em que o app reconhecerá o texto dessas imagens. Se todas as páginas tiverem texto suficiente, o material fica em **Aguardando fatiamento**.

Rode `npm test` para testar a extração com PDFs de texto e de imagem gerados pelo Vitest. Os testes do Playwright usam o Storage local para verificar a extração de texto, a retomada após recarregar, o envio de JPEG ao espaço privado e a remoção da imagem ao excluir o material.

## Testar o fatiamento, as citações e o embaralhamento

Rode o comando abaixo para verificar as três bibliotecas da E6. Use `npm test` para rodar a suíte completa e conferir a cobertura de `app/lib`, que mede quanto código os testes exercitam.

```bash
npm test -- tests/unit/fatiamento.test.ts tests/unit/citacoes.test.ts tests/unit/embaralhar.test.ts --coverage.enabled=false
```

O Vitest usa exemplos fictícios. Os casos de normalização de citações incluem os exemplos do [pgTAP 02](../supabase/tests/02_validacao_questoes.sql) para conferir que TypeScript e SQL tratam hifens, aspas, maiúsculas e espaços do mesmo jeito.

O fatiamento entra no fluxo de ingestão na E7. A verificação de citações e o embaralhamento entram na geração de questões, na E9.

## Testar a ingestão

Rode os comandos abaixo na raiz do repositório. O npm executa a versão fixa do Deno. O primeiro comando confere os tipos da função `ingestao` e o segundo roda os testes.

```bash
npm exec --yes --package=deno@2.9.6 -- deno check --frozen --config supabase/functions/deno.json supabase/functions/ingestao/index.ts
npm exec --yes --package=deno@2.9.6 -- deno check --frozen --config supabase/functions/deno.json supabase/functions/gerar-questoes/index.ts
npm exec --yes --package=deno@2.9.6 -- deno test --frozen --config supabase/functions/deno.json "--allow-read=prompts,esquemas,exemplos" --allow-net=127.0.0.1 supabase/functions
```

O `FakeAdapter` simula os provedores de IA no teste do fluxo, desde o OCR pendente até o material pronto. Os testes também verificam a espera indicada pelo cabeçalho `Retry-After` quando a API responde com limite de cota e a rejeição de chamadas sem o cabeçalho `x-cron-secret` válido. A suíte usa respostas fictícias e roda sem chaves de provedor.

Quando publicada, a função usará os planos gratuitos previstos no desenho. O Gemini transcreve a imagem em texto puro. O modelo `bge-m3` do Cloudflare Workers AI converte trechos de texto em vetores para busca por similaridade. A chamada ao Cloudflare usa o formato da API de embeddings da OpenAI. O deploy remoto está previsto para a E15.

## Testar os provedores e as cotas

O comando `deno test` acima também roda os testes da E8. O `FakeAdapter` simula a troca de modelo, o adiamento por falta de cota e a nova tentativa quando o provedor devolve JSON inválido. Os testes de JSON de Gemini, Groq, OpenRouter e Z.ai usam um servidor HTTP local. Os testes de OCR e embeddings simulam o `fetch`. A suíte usa respostas fictícias e roda sem chaves de provedor.

Os arquivos de `esquemas/` definem os campos e tipos aceitos nas respostas em JSON. O Zod valida as respostas na Edge Function. Nos testes, o Ajv valida os mesmos exemplos com os arquivos de origem e confere se o resultado coincide com o do Zod. Ao alterar um contrato em `esquemas/`, rode `node scripts/gerar-esquemas-edge.mjs` para atualizar a cópia usada pela Edge Function. Depois, rode os testes Deno.

## Preparar e conferir um lote de questões

Use `esquemas/lote-questoes.schema.json` e `exemplos/lote-questoes.exemplo.json` ao pedir questões no ChatGPT. Informe o código do assunto no último nível do edital, o SHA-256 do PDF e a página do arquivo, contando a partir de 1. A citação deve estar inteira na página indicada e o PDF deve estar processado no app ao importar. No PowerShell, `Get-FileHash -Algorithm SHA256 -LiteralPath <arquivo>` mostra o hash. Informe-o em minúsculas. Guarde os lotes reais fora do repositório.

Cada lote tem um UUID e até 100 questões. Gere um UUID por lote com `New-Guid` no PowerShell. Ao reenviar, mantenha o UUID e a ordem dos itens. O servidor identifica cada posição já importada e informa o resultado por item. Para corrigir um item que falhou, ajuste seu conteúdo e preserve sua posição. Para corrigir uma pendência já importada, use a revisão.

O pgTAP cobre as RPCs `importar_lote_questoes` e `revisar_questao_gerada` com perfis fictícios. Os testes Deno conferem o exemplo de importação, o prompt v2 e a função de reposição com `FakeAdapter`.

## Importar e revisar questões na Administração

1. Entre no app local com uma conta de teste com perfil `admin` e abra `/admin`. Em **Prova**, escolha o cadastro que quer administrar. A prova atual é a seleção inicial.
2. Com edital e material processado, escolha o arquivo em **Importação privada** e clique em **Importar lote**. O painel mostra o resultado de cada item. Os itens importados entram na fila **Em revisão**.
3. Abra uma questão na fila. Em `/admin/revisao/[id]`, use **Conferir página** para ler o texto extraído da fonte e abrir o PDF original, quando disponível. Nas questões geradas, corrija os campos e as citações antes de aprovar. Nas oficiais, confira o número da questão, o gabarito do caderno e o PDF quando houver. **Salvar correções** mantém a questão na fila. Use **Aprovar questão** após conferir a versão final ou **Retirar questão** para excluí-la da fila.

Em **Estoque por assunto**, confira as contagens de aprovadas e pendentes. **Desempenho da sua conta** mostra somente as respostas da conta logada na prova selecionada.

Em **Reposição, estilo e provedores**, ligue ou desligue a reposição da prova, edite as notas de estilo e selecione os cadernos de referência. **Comparação de estilo** mostra as medidas das questões oficiais e geradas que já foram aprovadas, indica as bancas usadas como referência e avisa quando faltam exemplos. Desmarcar um caderno retira suas questões dos exemplos do gerador. A importação e a revisão podem ser feitas com a reposição desligada.

Consulte a fila, os lotes e as últimas execuções no mesmo painel. Em **Provedores**, use **Ajustar prioridade e limites** para editar os modelos habilitáveis. Em **Espaço do projeto**, confira o tamanho do banco e dos arquivos do Storage nos espaços `materiais` e `ocr-temp`. O painel avisa a partir de 400 MB no banco ou 900 MB nesses arquivos.

## Comparar modelos de reposição e OCR

Rode o comparador a partir da raiz do repositório. O `FakeAdapter` devolve respostas fictícias sem chamar os provedores de IA. O relatório é igual a cada execução porque os tokens são simulados e a latência fica em zero.

```powershell
npm exec --yes --package=deno@2.9.6 -- deno run --frozen --config supabase/functions/deno.json scripts/avaliar-modelos/index.ts --fake
```

Na avaliação manual, salve a configuração e o relatório fora do repositório se eles incluírem material privado. O arquivo de configuração aceita `gerador`, `ocr` ou ambos. Cada bloco tem `principal` e `reserva`, com os campos `provedor` e `modelo`. Em `gerador`, omita `casos` para usar os dois assuntos fictícios. Para usar seus próprios casos, siga os campos de [CasoGerador](../scripts/avaliar-modelos/avaliar.ts), com os mesmos trechos e exemplos aprovados para os dois modelos. No OCR, configure Gemini como principal e Z.ai como reserva. Informe 20 itens em `paginas`, cada um com `id`, `imagem_jpeg` e a `referencia` transcrita à mão. Os caminhos das imagens são relativos à pasta de execução.

Use os identificadores dos modelos gratuitos disponíveis na sua conta. Exporte apenas as chaves dos provedores escolhidos, conforme `.env.example`, e permita na rede do Deno somente os hosts usados na comparação. O exemplo permite Gemini e Z.ai.

```powershell
npm exec --yes --package=deno@2.9.6 -- deno run --frozen --config supabase/functions/deno.json --allow-read '--allow-env=GEMINI_API_KEY,ZAI_API_KEY' '--allow-net=generativelanguage.googleapis.com,api.z.ai' scripts/avaliar-modelos/index.ts --config caminho/avaliacao.json | Set-Content -Encoding UTF8 caminho/relatorio.json
```

No gerador, confira a sugestão e a fonte e preencha `revisao` por caso. Use `aproveitavel` (booleano), `tempo_segundos` e `problemas` (lista com `gabarito`, `ambiguidade`, `fonte_insuficiente` ou `repeticao`). Registre recusas e itens inválidos como não aproveitáveis. Compare também `tokens_entrada`, `tokens_saida` e `latencia_ms` por caso. No OCR, compare as taxas médias quando ambos concluírem as 20 páginas e confira a acentuação nas transcrições. A decisão de ativar uma reserva é manual.

```powershell
npm exec --yes --package=deno@2.9.6 -- deno run --frozen --config supabase/functions/deno.json --allow-read scripts/avaliar-modelos/index.ts --resumir caminho/relatorio.json
```

O gerador aceita também `groq`, `openrouter` e `nvidia`. Para NVIDIA, escolha um modelo com saída JSON Schema, use `NVIDIA_API_KEY` e permita `integrate.api.nvidia.com`. O adaptador fica no script de avaliação. [Catálogo de APIs da NVIDIA](https://docs.api.nvidia.com/nim/reference/llm-apis)

## Testar as telas

Ligue o Docker Desktop. Rode `npx playwright install chromium` uma vez para instalar o navegador usado pelos testes. Depois rode `npm run test:e2e`.

O comando inicia um Supabase separado nas portas 15421 (API), 15422 (banco) e 15424 (e-mail), com o Storage ativo. Em seguida, gera o build estático e abre o app na porta 4173 com o mesmo service worker da versão publicada. O service worker é o código que o navegador executa em segundo plano para guardar os arquivos do app e abrir as telas sem internet.

A suíte cria contas e perfis fictícios e gera o PDF de Materiais durante a execução. O banco de desenvolvimento permanece intacto.

Rode `npm run test:e2e -- --project=vazio` para testar com as migrações e sem dados iniciais de estudo. Use `npm run test:e2e -- --project=com-dados` para aplicar também o `seed-dev.sql`, que cadastra uma prova fictícia.

### Testar o estudo e a meta diária

Entre como estudante com uma prova fictícia ativa e questões aprovadas. Em **Questões**, selecione **Novas**, **Treino** ou **Prova real**. Use **Assunto** para filtrar a lista. Em **Alterar meta**, escolha uma sugestão ou informe um valor de 1 a 100 e salve.

Abra uma questão, escolha uma alternativa e clique em **Confirmar resposta**. Confira o gabarito, o XP e a sequência. Em **Referências**, o cartão mostra o trecho literal, o material e a página. **Abrir material** leva ao cadastro da fonte. Se houver um PDF original, o link para o PDF abre na página indicada.

Se o envio falhar, use **Reenviar resposta**. O app mantém o identificador da tentativa para que o banco reconheça o reenvio e conte a resposta uma vez. Ao atingir o teto diário, use **Abrir Treino** se houver questões erradas pendentes. Para contestar uma questão, clique em **Contestar questão**, informe um motivo se quiser e confirme. A questão sai do estoque definitivamente.

Rode `npm run test:e2e -- --project=com-dados -g "estudo registra"` para exercitar esse fluxo com dados fictícios em um banco de teste separado.

### Conferir os gráficos e as conquistas

Entre como estudante em uma prova fictícia e responda algumas questões. Abra **Gráficos** para conferir o total de respostas, os acertos, o estoque e o progresso do dia. Em **Acerto por assunto**, toque na barra ou no nome de um assunto que tenha subassuntos para abrir o segundo nível. A coluna **Suavizada** reduz o peso de amostras pequenas.

Em **Evolução dos acertos**, escolha dia ou semana e filtre pelo assunto. Abra **Ver valores por período** para consultar a tabela. **Assuntos mais fracos** mostra até cinco assuntos-folha com pelo menos cinco respostas cada.

Em **Questões**, clique em **Ver conquistas**. Cada cartão mostra a regra e o estado. As conquistas obtidas exibem a data no fuso do estudo.

Rode `npm run test:e2e -- --project=com-dados -g "gráficos exibem"` para semear respostas fictícias, comparar a tela com os valores retornados pelo banco e conferir as conquistas obtidas e bloqueadas.

### Testar o estudo offline

1. Com conexão e questões novas disponíveis, entre como estudante. Em **Questões**, clique em **Baixar questões para estudar offline**. O pacote traz até 30 questões novas, limitado ao saldo do teto diário.
2. Desative a conexão e recarregue **Estudo offline**. Responda uma questão para ver o gabarito e a justificativa do pacote. Confira o aviso **Atualiza ao voltar a conexão** no cartão **Meta de hoje**. O cartão mostra o último estado salvo.
3. Para contestar uma questão, clique em **Contestar questão**, preencha o motivo se quiser e confirme. O navegador guarda o pacote, o cartão e a fila de respostas e contestações por conta no IndexedDB, o banco local do navegador.
4. Reconecte o dispositivo com o app aberto. O app envia as pendências e atualiza a meta e o XP com os valores do servidor. Use **Sincronizar agora** se ainda houver itens na fila. Se uma resposta ultrapassar o teto de questões novas do dia em que foi dada, o app descarta essa resposta e mostra o total de descartes.

Rode `npm run test:e2e -- --project=com-dados -g "instalável|estudo offline"`. A suíte consulta os critérios de instalação do Chromium, reabre a tela sem rede e testa o reenvio de uma resposta já gravada, a contestação e o aviso de teto. A instalação manual em um celular fica fora dessa verificação.

## Publicação e backup

O [guia de operação](OPERACAO.md) descreve a primeira publicação, a ativação do backup no repositório privado e o ensaio local de restauração.

## Ferramentas de terceiros (instale na sua conta, fora do repositório)

Mesma ideia do `enabledPlugins` do projeto da Rachel, mas no Codex a instalação é pessoal.

| Ferramenta | Como instalar | Para que | Licença |
|---|---|---|---|
| Superpowers | No Codex, `/plugins`, buscar "superpowers", Instalar (marketplace oficial). Abra um chat novo depois | Brainstorm, plano, TDD, revisão e fim de branch. É o fluxo que você usou com a Rachel | MIT |
| Ponytail (plugin pessoal opcional) | `codex plugin marketplace add DietrichGebert/ponytail` e `codex plugin add ponytail@ponytail`. Revise os hooks em `/hooks` e confie neles se quiser ativá-los no seu Codex | Comandos do plugin, como `ponytail-review` | MIT |
| Impeccable | `npx impeccable install`, escolher Codex; `/hooks` e aprovar o hook. Chamar com `$impeccable` | Crítica e auditoria de UI (use nas etapas E2, E11, E12) | Apache-2.0 |
| `security-best-practices` | `$skill-installer security-best-practices` | Revisão de segurança (tem referência para front Vue) | Apache-2.0 |

Superpowers precisa de `multi_agent` ligado para o modo "subagent-driven" (já é o padrão atual do Codex). Não instale o plugin Supabase do marketplace: ele traz um MCP remoto que pede OAuth da sua conta Supabase, e as skills dele já estão copiadas aqui (`docs/skills-de-terceiros.md`).

O [AGENTS.md da raiz](../AGENTS.md) aplica as regras do Ponytail em todo o projeto. A seção adapta as instruções oficiais para pt-BR e entra no contexto do Codex junto com as demais regras do repositório. O plugin pessoal e os hooks são opcionais. [Ponytail](https://github.com/DietrichGebert/ponytail)

## Consultar o grafo do código

Com o `uv` disponível, rode os comandos da raiz do projeto no PowerShell. A extração inclui SQL e roda localmente, sem conta ou chave. Após mudar o código, repita `extract` e `cluster-only` para atualizar o grafo e o relatório. [Instalação do uv](https://docs.astral.sh/uv/getting-started/installation/)

```powershell
$env:GRAPHIFY_BACKEND = 'none'
$env:GRAPHIFY_QUERY_LOG_DISABLE = '1'
uvx --from 'graphifyy[sql]==0.9.126' graphify extract . --code-only
uvx --from 'graphifyy[sql]==0.9.126' graphify cluster-only .
uvx --from 'graphifyy[sql]==0.9.126' graphify query 'FakeAdapter'
```

Abra `graphify-out/graph.html` para navegar pelo código ou leia `graphify-out/GRAPH_REPORT.md` para ver o resumo. O Git ignora essa pasta. No Windows, se a instalação local em `graphify-out/.tools/runtime` já existir, você também pode chamar `./graphify-out/.tools/runtime/Scripts/graphify.exe` no lugar de `uvx --from 'graphifyy[sql]==0.9.126' graphify`.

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
- No Windows, use o Git Bash ou o WSL para rodar o conferidor de repositório público.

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

Na configuração inicial, ficaram sem verificação a seleção de skills e as conexões dos MCPs no Codex logado. A CLI do Codex 0.173.0 leu o `config.toml` e as regras com `codex mcp list` e `codex execpolicy check`. A validação dos TOML e dos cabeçalhos das skills passou, e o conferidor de repositório público detectou segredo, PDF e `.env` plantados num repositório de teste. As instalações dos plugins pessoais seguem as instruções dos respectivos projetos.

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
