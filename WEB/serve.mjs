import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'

const types = {
  '.html': 'text/html; charset=utf-8', '.css':'text/css', '.svg':'image/svg+xml',
  '.js':'text/javascript', '.woff2':'font/woff2', '.json':'application/json',
  '.txt':'text/plain; charset=utf-8',
}
export function serve(port = 0) {
  const server = createServer(async (req, res) => {
    const file = req.url.split('?')[0].slice(1) || 'index.html'
    try {
      if (!/^[\w.-]+$/.test(file) || !types[extname(file)]) throw Error()
      const data = await readFile(new URL('./dist/' + file, import.meta.url))
      res.writeHead(200, {'Content-Type':types[extname(file)], 'Cache-Control':'no-store'})
      res.end(data)
    } catch {
      res.writeHead(404).end()
    }
  })
  return new Promise((resolve, reject) => {
    server.on('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const url = 'http://127.0.0.1:' + server.address().port + '/'
      console.log(url)
      resolve({server,url})
    })
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await serve(Number(process.env.PORT || 5173))
