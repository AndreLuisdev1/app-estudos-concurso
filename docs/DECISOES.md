# Decisões — App de Estudos (Julia)

Decisões do André em 02 e 03/12/2026. A D17 atualiza a escolha de modelos da D3 e o uso dos lotes da D11.

| # | Tema | Decisão |
|---|---|---|
| D1 | Supabase | Projeto Free próprio para a Julia (2º projeto ativo; o 1º é o da Rachel, cujos testes são locais) |
| D2 | Ingestão | ★ Híbrido: texto extraído no navegador (pdf.js); páginas escaneadas → OCR por IA no cron; `ocrmypdf` local para livros grandes |
| D3 | Modelos | O desenho inicial previa gerador, respondedor e auditor. A D17 substitui essa cadeia na produção de questões. OCR, estruturação e embeddings seguem a §6 do desenho |
| D4 | Volume/data | **Volume decidido (P2): 20 questões novas por dia**, configurável (`provas.limite_novas_dia`, `meta_questoes_dia`). **Prova e data: o André confirma na semana que vem (a partir de 07/12/2026)** (P1); até lá o código é feito sem prova e sem materiais |
| D5 | Custo | **Zero absoluto.** Nada pago, nem US$10 no OpenRouter; nada que vire cobrança automática |
| D6 | Privacidade Gemini | ★ Aceito (só materiais/questões vão ao Google) |
| D7 | Embeddings | **P3: Cloudflare Workers AI bge-m3** (1024 dim; troca do Gemini Embedding 2, que fica como alternativa) |
| D8 | Formato | ★ Múltipla escolha com N alternativas configurável; C/E só no banco. Pesquisa: Unicamp Enfermeiro (Edital 73/2026 DGRH): 40 questões, 5 alternativas (a confirmar) |
| D9 | Edital | ★ Importação de JSON pelo admin; questões antigas classificadas por IA e revisadas |
| D10 | Provas reais | ★ Aparecem para a Julia (modo "prova real") |
| D11 | Lote | O André prepara a base inicial no ChatGPT e importa os lotes no admin. A reposição opcional usa pg_cron e Edge Function (§9) |
| D12 | Contestação | **Sai do estoque definitivamente, sem fila de revisão** |
| D13 | Offline | Pacote com até 30 questões novas, limitado ao saldo do dia. Cache de arquivos públicos com Workbox e dados de estudo por conta no IndexedDB. Respostas e contestações são sincronizadas ao voltar a conexão |
| D14 | Backup | Dump semanal de `public`, `private` e `auth`, cifrado com `age` e guardado por 30 dias como artefato do repositório do app. Chave privada fora do GitHub |
| D15 | Escopo | ★ Fora da v1: SRS, simulado, notificações; dentro: "refazer as que errei" |
| D16 | Repositório | **Público** (portfólio). Sem segredos, PDFs, materiais ou dados da Julia |
| D17 | Banco inicial e reposição (03/12/2026) | Usar o mês de Plus já contratado para preparar lotes privados por assunto com gabarito, justificativa e fonte. Começar com um piloto e ajustar o volume após a revisão. O app valida as citações e o André aprova cada questão. Modelos gratuitos sugerem reposições com exemplos aprovados no prompt. Questões oficiais revisadas também entram no estudo e em Prova real |
| P1 | Prova e data | Só na semana que vem. **Código já, sem prova cadastrada e sem materiais**; app nasce vazio (estados vazios + onboarding do curador); cron não faz nada sem material; pré-carga vira etapa posterior (E16) |
| P2 | Volume e gamificação | **20 novas/dia**, configurável. Gamificação estilo Duolingo: meta diária, sequência com proteção, XP por acerto, níveis, conquistas simples, Treino (revisão das erradas). Sem push na v1 (lembrete só dentro do app) |
| P4 | Z.ai GLM-4.7-Flash | **Sim, como reserva, ativada só se passar na avaliação em pt-BR** (DESENHO §6.4) |
| P6 | Estilo da banca | **Cadernos da Funcamp como referência provisória**; trocar de prova/banca é só trocar materiais e exemplos (DESENHO §2.4) |

## Perguntas que restam
Ver DESENHO §18.2 (Q1–Q4). Nenhuma bloqueia o código; Q1 (qual prova e data) só bloqueia a pré-carga (E16).
