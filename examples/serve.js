// A tiny static server for the examples: node examples/serve.js [port]   (then open http://localhost:PORT/examples/hands.html)
// Serves the repo root, so ../src, node_modules/three and the examples' own files all resolve.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), port = Number(process.argv[2] ?? 8080);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png' };
const srv = http.createServer((q, res) => {
  let f = path.join(root, decodeURIComponent((q.url ?? '/').split('?')[0]));
  if (f.startsWith(root) && fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.statusCode = 404; res.end('not found'); return; }
  res.setHeader('Content-Type', types[path.extname(f)] ?? 'application/octet-stream');
  fs.createReadStream(f).pipe(res);
});
srv.listen(port, () => console.log(`roomxr examples on http://localhost:${port}/examples/`));
