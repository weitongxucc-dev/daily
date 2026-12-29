import { request } from 'node:http';

export function exchange(port, path, headers, body, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, path, method: body ? 'POST' : 'GET', headers,
      agent: false, signal: AbortSignal.timeout(timeout)
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, etag: res.headers.etag, data }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

// This loopback source assigns contiguous sequence numbers, even to redeliveries.
export async function poll(host, port) {
  const { seq, etag } = host.db.prepare('SELECT * FROM cursor').get();
  const result = await exchange(port, '/events?after=' + seq, etag ? { 'If-None-Match': etag } : {});
  if (result.status === 304 && etag && result.etag === etag && !result.data) {
    return { status: 304, bytes: 0 };
  }
  if (result.status !== 200 || !result.etag) throw new Error('Invalid poll response');
  const batch = JSON.parse(result.data);
  return host.transaction(() => {
    let next = seq;
    let inserted = 0;
    for (const event of batch) {
      if (event.seq !== ++next) throw new Error('Gap in event stream');
      inserted += host.db.prepare(`INSERT INTO inbox VALUES (?, ?)
        ON CONFLICT(deliveryId) DO NOTHING`).run(event.id, event.value).changes;
    }
    const update = host.db.prepare('UPDATE cursor SET seq=?,etag=? WHERE seq=? AND etag IS ?');
    if (update.run(next, result.etag, seq, etag).changes !== 1) throw new Error('Stale cursor');
    return { status: 200, seq: next, inserted };
  });
}
