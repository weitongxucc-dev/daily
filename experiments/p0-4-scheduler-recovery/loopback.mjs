import { createServer } from 'node:http';
import { once } from 'node:events';

export async function loopback() {
  const events = [];
  const gets = [];
  const posts = [];
  const server = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/publish') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const key = req.headers['idempotency-key'];
        // Intentionally no server-side deduplication. Count every received write.
        posts.push({ key, body: JSON.parse(body) });
        if (server.mode === 'drop') return req.socket.destroy();
        if (server.mode === 'hold') {
          server.emit('held', () => res.writeHead(201).end(key));
          return;
        }
        res.writeHead(201).end(key);
      });
      return;
    }
    const after = Number(new URL(req.url, 'http://localhost').searchParams.get('after'));
    const tag = '"' + events.length + '"';
    const condition = req.headers['if-none-match'];
    gets.push({ after, condition });
    if (server.mode === 'offline') return req.socket.destroy();
    res.setHeader('ETag', tag);
    if (condition === tag) return res.writeHead(304).end();
    res.end(JSON.stringify(events.slice(after)));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, port: server.address().port, events, gets, posts };
}
