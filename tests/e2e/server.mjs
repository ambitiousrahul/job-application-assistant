// Serves the e2e fixture pages and a bundled React form. Nothing here is part of the extension.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const fixtures = join(root, 'fixtures');
const port = Number(process.env.E2E_PORT ?? 4173);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

const bundle = await build({
  entryPoints: [join(root, 'react-form.tsx')],
  bundle: true,
  write: false,
  format: 'iife',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  absWorkingDir: join(root, '..', '..'),
});
const reactForm = bundle.outputFiles[0].text;

createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (path === '/react-form.js') {
    res.writeHead(200, { 'content-type': types['.js'] }).end(reactForm);
    return;
  }
  const file = normalize(join(fixtures, path === '/' ? 'standard.html' : path));
  if (!file.startsWith(fixtures)) return void res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(port, () => console.log(`fixtures on http://localhost:${port}`));
