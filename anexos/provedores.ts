// Contrato dos provedores de IA (Edge Functions, Deno/TypeScript).
// Trocar de modelo = mudar linhas em public.provedores_modelo, não o código.

export type Etapa = 'gerador' | 'respondedor' | 'auditor' | 'ocr' | 'estruturacao' | 'embedding';

export interface Mensagem { papel: 'sistema' | 'usuario'; conteudo: string; imagemBase64?: { mime: string; dados: string } }

export interface ResultadoChamada<T> {
  dados: T;                       // já validado com Zod a partir do JSON Schema da etapa
  tokensEntrada: number;
  tokensSaida: number;
  latenciaMs: number;
  httpStatus: number;
}

export class ErroDeCota extends Error {      // 429 / cota esgotada
  constructor(public tentarDepoisEm: Date, mensagem: string) { super(mensagem); }
}
export class ErroDeSaidaInvalida extends Error {} // JSON fora do esquema após 1 nova tentativa
export class ErroTransitorio extends Error {}    // 5xx, timeout: tentar outro modelo (cuidado: no Gemini 503 também consome RPD)

export interface ProvedorLLM {
  readonly id: string;            // = provedores_modelo.id, ex. 'groq:openai/gpt-oss-120b'
  readonly familia: string;
  gerarJson<T>(opts: {
    mensagens: Mensagem[];
    esquema: object;              // JSON Schema (esquemas/*.schema.json)
    validar: (x: unknown) => T;   // Zod .parse
    temperatura: number;
    maxTokensSaida: number;
    sinal: AbortSignal;           // respeitar a janela de 110 s da invocação
  }): Promise<ResultadoChamada<T>>;
  gerarTexto?(opts: { mensagens: Mensagem[]; temperatura: number; maxTokensSaida: number; sinal: AbortSignal }): Promise<ResultadoChamada<string>>;
}

export interface ProvedorEmbedding {
  readonly id: string;            // ex. 'cloudflare:@cf/baai/bge-m3'
  readonly dimensoes: 1024;
  embutir(textos: string[], sinal: AbortSignal): Promise<{ vetores: number[][]; tokens: number }>;
}

// Adaptadores previstos:
//  - GeminiAdapter: REST generateContent com responseMimeType=application/json + responseJsonSchema;
//    imagens como inlineData (OCR).
//  - OpenAICompativelAdapter: Groq, OpenRouter, Z.ai (e NVIDIA só no script de avaliação):
//    POST {baseUrl}/chat/completions; response_format json_schema quando o modelo suportar,
//    senão json_object + validação Zod. Base URLs: Groq https://api.groq.com/openai/v1,
//    OpenRouter https://openrouter.ai/api/v1, Z.ai https://api.z.ai/api/paas/v4,
//    NVIDIA https://integrate.api.nvidia.com/v1.
//  - CloudflareEmbeddingAdapter: POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/@cf/baai/bge-m3
//    body {"text": [...]} — a confirmar formato exato da resposta na doc do modelo.
//  - FakeAdapter (testes): respostas gravadas em fixtures, sem rede.
