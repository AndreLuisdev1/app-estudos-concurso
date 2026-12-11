# Estudos da Julia

App de estudos para concursos com materiais em PDF, questões por assunto e acompanhamento do progresso.

## Fluxo das questões

```mermaid
flowchart TD
    A["PDF enviado"] --> B["Extrair texto e usar OCR quando necessário"]
    B --> C["Material pronto com texto dividido em trechos"]
    C --> D["ChatGPT prepara o lote e o gabarito"]
    D -.-> E["Opcional: Claude responde às cegas e o relatório compara as respostas"]
    D --> F["Importar lote e validar formato e citações"]
    E -.-> H
    C --> G["IA sugere questões quando a reposição está habilitada"]
    F --> H["Revisão e aprovação no painel"]
    G --> H
    I["Caderno de prova anterior com gabarito oficial"] --> H
    H --> J["Questões aprovadas entram nas filas"]
    J --> K["Novas, Treino e Prova real"]
    K --> L["Responder e conferir gabarito, explicação e fonte"]
    L --> M["Atualizar progresso, XP e conquistas"]
    L --> N["Questão errada fica disponível no Treino"]
    N --> K
    M --> O["Meta do dia cumprida rende bônus e avança a sequência"]
    L --> P["Questão contestada sai das filas"]
```

A avaliação com o Claude acontece fora do app. O Claude recebe os enunciados e as alternativas, e o relatório compara as respostas com o gabarito no computador. As questões são liberadas depois da aprovação no painel. O modo **Prova real** usa questões de cadernos oficiais.
