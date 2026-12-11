# Prompt — OCR de página escaneada (v2)

> Entrada: imagem JPEG de UMA página (renderizada no navegador com pdf.js). Modelo: Gemma 4 via Gemini API se aceitar imagem
> (a confirmar), senão Gemini Flash-Lite. Saída: texto puro (não JSON). Temperatura 0.

Transcreva TODO o texto desta página de livro/prova em português, na ordem de leitura, preservando parágrafos, listas,
numeração de questões e alternativas (A), (B)... Tabelas: uma linha por linha da tabela, células separadas por " | ".
Não resuma, não corrija o conteúdo, não acrescente nada. Se um trecho estiver ilegível, escreva [ilegível].
Não transcreva cabeçalho/rodapé repetitivo (título do livro, número da página).
Se a página não tiver texto além do cabeçalho ou rodapé descartado, responda somente [SEM TEXTO].
