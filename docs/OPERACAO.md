# Publicação e backup

## Primeira publicação

Use o projeto Supabase Free destinado à Julia e o plano Cloudflare Free. Confira a organização e o projeto no painel antes de aplicar migrações. No Supabase, desative novos cadastros, habilite Cron e pg_net e mantenha as contas da Julia e do André na lista de perfis da seção 7.6 do desenho. Os identificadores reais ficam no Supabase.

Com o CLI do projeto fixado em `3.4.0`, use `supabase db push --remote=<ref> --dry-run` para conferir o histórico e `supabase db push --remote=<ref>` para publicar as migrações. O comando de produção roda sem `--include-seed`. A primeira configuração de conta e perfil é conferida no painel antes de criar a prova na E16.

No Vault, crie `project_url` com a URL base do projeto e `cron_secret` com um valor aleatório. Configure o mesmo valor em `CRON_SECRET` nas Edge Functions. Os nomes das chaves de provedores estão em `.env.example`. Adicione as chaves apenas nos secrets do Supabase quando precisar dos provedores.

No GitHub, configure o ambiente `producao` do repositório do app.

| Onde | Nomes |
|---|---|
| Variáveis do ambiente | `SUPABASE_PROJECT_REF`, `NUXT_PUBLIC_SUPABASE_URL`, `NUXT_PUBLIC_SUPABASE_KEY` (chave publicável) e `CLOUDFLARE_ACCOUNT_ID` |
| Secrets do ambiente | `SUPABASE_ACCESS_TOKEN` com escopo de deploy de funções do projeto e `CLOUDFLARE_API_TOKEN` com permissão de publicar o Worker na conta escolhida |

Na aba **Actions**, execute **Publicar produção** selecionando a branch `main`. O workflow gera o site, publica as Edge Functions `ingestao` e `gerar-questoes` e envia os arquivos estáticos para o Worker. Pegue a URL HTTPS do Worker no painel e configure-a como Site URL no Supabase Auth. Autorize também a URL exata de retorno terminada em `/login`.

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

## Ativar o backup privado

1. Crie o repositório privado de backup e deixe o GitHub no plano Free sem forma de pagamento. Copie os dois arquivos de [operacao/backup-privado](../operacao/backup-privado), preservando o caminho `.github/workflows/backup.yml`. Eles ficam na raiz desse repositório.
2. Com `age` 1.4.0 ou mais recente, gere uma identidade com `age-keygen -o identidade-estudos.txt`. O workflow usa a versão 1.4.0, que suporta as chaves pós-quânticas geradas por padrão. Guarde o arquivo no seu gerenciador de senhas ou em armazenamento privado. Use `age-keygen -y identidade-estudos.txt` para obter a parte pública. [Versão 1.4.0 do age](https://github.com/FiloSottile/age/releases/tag/v1.4.0)
3. No repositório privado, cadastre a parte pública como variável `BACKUP_AGE_DESTINATARIO`. Cadastre como secret `SUPABASE_DB_URL` a conexão do **Session pooler** (porta 5432), com autenticação e TLS.
4. Execute **Backup semanal do banco** uma vez pela aba **Actions** e confirme que a Release privada contém `estudos.tar.gz.age`. O workflow roda semanalmente e remove apenas Releases de backup geradas por ele com mais de oito semanas.

O pacote inclui o esquema de `public` e os dados de `public` e `auth`. Sessões, tokens temporários, logs de auditoria do Auth, Vault e arquivos do Storage ficam fora do backup. Guarde os PDFs originais separadamente e recrie os segredos no projeto de destino.

Se houver pausa por falta de uso, reative o projeto pelo painel do Supabase. Avalie o ping diário do §14.5 se o problema aparecer após a publicação.

## Ensaio de restauração

Com Docker Desktop, Bash, `age`, `age-keygen` e `tar` no PATH, rode `npm run backup:test`. O script inicia um Supabase isolado, usa as migrações e contas fictícias, cria um backup com uma chave descartável e confere os dados e a RLS depois de restaurar o pacote.

Para o ensaio mensal da cópia de produção, salve a Release em uma pasta privada e descriptografe o arquivo. Use uma instância Supabase local descartável com as mesmas migrações e sem seed. As migrações repõem o esquema, as políticas, o histórico e os jobs. `esquema.sql` fica como referência da cópia original.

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
