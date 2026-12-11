# Publicação e backup

## Primeira publicação

Use o projeto Supabase Free destinado à Julia e o plano Cloudflare Free. Confira a organização e o projeto no painel antes de aplicar migrações. No Supabase, desative novos cadastros, habilite Cron e pg_net e mantenha as contas da Julia e do André na lista de perfis da seção 7.6 do desenho. Os identificadores reais ficam no Supabase.

Com o CLI do projeto fixado em `3.4.0`, use `supabase db push --remote=<ref> --dry-run` para conferir o histórico e `supabase db push --remote=<ref>` para publicar as migrações. O comando de produção roda sem `--include-seed`. A primeira configuração de conta e perfil é conferida no painel antes de criar a prova na E16.

No Vault, crie `project_url` com a URL base do projeto e `cron_secret` com um valor aleatório. Configure o mesmo valor em `CRON_SECRET` nas Edge Functions. Os nomes das chaves de provedores estão em `.env.example`. Adicione as chaves apenas nos secrets do Supabase quando precisar dos provedores.

No GitHub, configure o ambiente `producao` do repositório do app.

| Onde | Nomes |
|---|---|
| Variáveis do ambiente | `SUPABASE_PROJECT_REF`, `NUXT_PUBLIC_SUPABASE_URL`, `NUXT_PUBLIC_SUPABASE_KEY` (chave publicável) e `CLOUDFLARE_ACCOUNT_ID` |
| Secret para publicar o site | `CLOUDFLARE_API_TOKEN` com permissão de publicar o Worker na conta escolhida |
| Secret para a publicação manual de funções | `SUPABASE_ACCESS_TOKEN` com escopo de deploy de funções do projeto |

Depois que a CI de um push na `main` passar, **Publicar produção** gera o site desse commit e envia os arquivos estáticos ao Worker. Acompanhe o resultado na aba **Actions**. Para publicar manualmente, execute o mesmo workflow na `main`. Marque **Publicar também as Edge Functions do Supabase** quando precisar publicar `ingestao` e `gerar-questoes`.

Na primeira publicação, use a URL HTTPS do Worker como Site URL no Supabase Auth e autorize também a URL exata de retorno terminada em `/login`.

Para entregar os links de acesso a usuários fora da equipe do projeto, configure um SMTP autorizado no Supabase Auth. O serviço padrão só aceita membros da equipe. A escolha do serviço de envio para produção está pendente. [Limites do SMTP padrão do Supabase](https://supabase.com/docs/guides/auth/auth-smtp)

Abra o site e confira o login, o onboarding do admin e o estado sem prova da estudante. No navegador do celular, confira a opção de instalar a PWA e abra o app instalado. Depois que passarem dois minutos, a consulta abaixo deve mostrar as execuções dos jobs de geração e ingestão. Com banco vazio, ambas terminam com zero linhas. A consulta pode ser rodada no SQL Editor.

```sql
select j.jobname, d.status, d.return_message, d.end_time
from cron.job_run_details d
join cron.job j using (jobid)
where j.jobname in ('gerar-questoes', 'ingestao')
order by d.start_time desc
limit 6;
```

## Ativar o backup semanal

1. Use a identidade de backup que você já guarda em local privado. Caso precise criar uma, use `age` 1.4.0 e `age-keygen -o identidade-estudos.txt`. Obtenha a parte pública com `age-keygen -y identidade-estudos.txt`. A identidade privada fica fora do GitHub. [Versão 1.4.0 do age](https://github.com/FiloSottile/age/releases/tag/v1.4.0)
2. No repositório do app, crie o ambiente `backup` em **Settings → Environments** e restrinja-o à branch `main`. Nesse ambiente, cadastre a parte pública como variável `BACKUP_AGE_DESTINATARIO`. Cadastre como secret `SUPABASE_DB_URL` a conexão do **Session pooler** (porta 5432) do projeto da Julia, com autenticação e TLS.
3. Com o workflow na `main`, execute **Backup semanal do banco** na aba **Actions**. Confira que o artefato contém apenas `estudos.tar.gz.age` e que sua identidade consegue descriptografá-lo. Só então desative o agendamento anterior no repositório privado.
4. O workflow roda aos domingos às 07h23 UTC (04h23 em Brasília). Cada artefato expira após 30 dias. Confira a cota de armazenamento de artefatos em **Billing & licensing** à medida que o banco crescer. [Uso do GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

O pacote inclui o esquema de `public` e `private` e os dados de `public`, `private` e `auth`. O Supabase de destino fornece o esquema gerenciado de `auth`. Sessões, tokens temporários, logs de auditoria do Auth, Vault e arquivos do Storage ficam fora do backup. Guarde os PDFs originais separadamente e recrie os segredos no projeto de destino.

## Separar a cota do Nails

Mova o projeto da Julia para uma organização Free dedicada se ele ainda estiver junto com o Nails. O Storage é contabilizado por organização. Confira as condições de transferência no painel e valide login, site e backup depois da mudança. [Limites e cobrança por organização](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Requisitos da transferência](https://supabase.com/docs/guides/platform/project-transfer/requirements)

## Ensaio de restauração

Com Docker Desktop, Bash, `age`, `age-keygen` e `tar` no PATH, rode `npm run backup:test`. O script inicia um Supabase isolado, usa as migrações e contas fictícias, cria um backup com uma chave descartável e confere os dados e a RLS depois de restaurar o pacote.

Para o ensaio mensal da cópia de produção, baixe o artefato em uma pasta privada e extraia o arquivo cifrado. Use uma instância Supabase local descartável com as mesmas migrações e sem seed. As migrações repõem o esquema, as políticas, o histórico e os jobs. Se o backup incluir objetos de `private` ausentes nas migrações, recrie-os a partir de `esquema.sql` antes de importar os dados.

```bash
age -d -i identidade-estudos.txt -o estudos.tar.gz estudos.tar.gz.age
tar -xzf estudos.tar.gz
psql --single-transaction -v ON_ERROR_STOP=1 "$BANCO_LOCAL_DESCARTAVEL" \
  -c 'SET session_replication_role = replica' \
  -c 'DELETE FROM public.configuracoes; DELETE FROM public.provedores_modelo; DELETE FROM public.conquistas' \
  -f dados.sql
```

As três tabelas são preenchidas pelas migrações. O ensaio remove esses registros iniciais antes de repor os valores da cópia. Confira as contagens de contas, perfis, provas e questões no destino e elimine a cópia descriptografada quando terminar.

Referências

- [Deploy de Edge Functions](https://supabase.com/docs/guides/functions/deploy)
- [Backup e restauração com o CLI do Supabase](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Arquivos estáticos no Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/)
- [Uso incluído do GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
