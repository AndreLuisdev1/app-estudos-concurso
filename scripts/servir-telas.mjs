import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'

const raiz = resolve('.output/public')
const tipos = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.mjs': 'text/javascript',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
}

createServer(async (pedido, resposta) => {
  try {
    const caminho = decodeURIComponent(new URL(pedido.url, 'http://127.0.0.1').pathname)
    const destino = resolve(raiz, '.' + caminho)
    if (destino !== raiz && !destino.startsWith(raiz + sep)) throw new Error()
    const candidatos = [destino, resolve(destino, 'index.html'), destino + '.html']
    if (pedido.headers.accept?.includes('text/html')) candidatos.push(resolve(raiz, '200.html'))
    for (const arquivo of candidatos) {
      if (!(await stat(arquivo).catch(() => null))?.isFile()) continue
      resposta.setHeader('Content-Type', tipos[extname(arquivo)] ?? 'application/octet-stream')
      if (pedido.method === 'HEAD') resposta.end()
      else createReadStream(arquivo).pipe(resposta)
      return
    }
  }
  catch { /* Caminho inválido. */ }
  resposta.writeHead(404).end()
}).listen(4173, '127.0.0.1')
