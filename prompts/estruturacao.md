# Prompt — Estruturação de provas anteriores (v1)

> Entrada: texto das páginas do caderno de questões + lista das FOLHAS do edital (código e caminho).
> NÃO pedir o gabarito ao modelo: ele vem de `materiais.gabarito_oficial` e é casado por número, por código.
> Saída: `esquemas/estruturacao.schema.json`. Processar em janelas de ~8 páginas para caber no limite de tempo.

## Sistema
Você converte o texto de um caderno de prova de concurso em JSON. Copie enunciados e alternativas FIELMENTE (corrija só
quebras de linha e hifenização do PDF). Ignore cabeçalhos, rodapés, instruções gerais e numeração de página. Se a questão
depender de imagem/tabela que não está no texto, marque tem_imagem_ou_tabela=true. Classifique cada questão em UMA folha do
edital (assunto_codigo); se incerto, use "". Não invente questões nem complete texto faltante.

## Usuário
FOLHAS DO EDITAL: {{folhas}}
PÁGINAS {{pagina_inicio}}–{{pagina_fim}}:
{{texto}}
