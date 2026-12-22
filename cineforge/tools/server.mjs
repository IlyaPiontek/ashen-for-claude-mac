// Minimal static file server used by the capture tools and for live preview.
// v20: serve(root, port, { sink }) also accepts POST /__sink/<file> and writes the request body to <sink>/<file>.
// The local GPU render (tools/localrender.mjs) uses it so the page hands each finished MP4 part straight to disk.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const TYPES = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.css':'text/css', '.wasm':'application/wasm', '.ttf':'font/ttf', '.mp4':'video/mp4' };
export function serve(root, port = 0, { sink = null } = {}) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (req.method === 'POST' && u.startsWith('/__sink/')) {
        const name = path.basename(u);  // no sub-folders, no '..'
        if (!sink || !/^[\w.-]+$/.test(name)) { res.writeHead(403); return res.end(); }
        fs.mkdirSync(sink, { recursive: true });
        // written in place (no temp file + rename): the Mac's connected folders may not allow renames or deletes from the shell;
        // a part counts only once the page reports it and manifest.json lists it
        const fin = path.join(sink, name); const out = fs.createWriteStream(fin); let bytes = 0;
        req.on('data', (c) => { bytes += c.length; }); req.pipe(out);
        out.on('finish', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, name, bytes })); });
        out.on('error', (e) => { res.writeHead(500); res.end(String(e)); });
        return;
      }
      let p = path.join(root, u);
      if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
      fs.readFile(p, (err, buf) => {
        if (err) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(buf);
      });
    });
    srv.listen(port, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}
// run as a command only when this file itself is the entry point (v22: stillserver.mjs also ends in 'server.mjs')
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const root = path.resolve(process.argv[2] || '.');
  serve(root, +(process.argv[3] || 8080)).then(({ port }) => console.log('serving', root, 'on', port));
}
