-- A validação usa o texto normalizado, pois só espaços também passam no tamanho bruto.
alter table public.questao_citacoes
  add constraint citacao_com_texto check (length(public.normalizar_texto(citacao)) >= 20) not valid;
