import { randomUUID } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import { pathToFileURL } from "node:url";

export async function previewFixture({ port = 0, version = "v1", runId = randomUUID(), outside = "", optIn = true } = {}) {
  let submissions = 0;
  const server = http.createServer(async (request, response) => {
    if (request.url === "/.well-known/daily-running-preview" && optIn) {
      response.writeHead(200, { "content-type": "application/json" });
      return response.end(JSON.stringify({ protocol: 1, name: "科学的春天 · 课堂观察测试", runId, version, path: "/preview" }));
    }
    const invalid = !["/preview", "/submit"].includes(request.url);
    if (invalid) return response.writeHead(404).end();
    if (request.method === "POST" && request.url === "/submit") {
      for await (const _ of request) { /* The test application keeps only a counter. */ }
      submissions++;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>科学的春天 · 运行页面</title>
      <style>body{font:18px/1.7 system-ui,sans-serif;margin:32px;background:#eef5ed;color:#173c28}label{display:block;margin:12px 0}</style>
      <h1>科学的春天 · 课堂观察测试</h1>
      <label>观察组<select id="group"><option>全部</option><option>甲组</option><option>乙组</option></select></label>
      <p id="filtered">全部观察</p><p>已保存测试记录 ${submissions} 条</p>
      <form method="post" action="/submit"><label>测试观察<input name="observation" required></label><button>提交测试观察</button></form>
      ${outside ? `<p><a href="${outside}">打开未授权端口</a></p><img src="${outside}/pixel" alt="禁止外站资源">` : ""}
      <script>document.querySelector('#group').onchange = event => document.querySelector('#filtered').textContent = event.target.value + '观察';</script>`);
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return { port: server.address().port, runId, version, submissions: () => submissions,
    close() { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fixture = await previewFixture({ port: Number(process.env.DAILY_RUNNING_PREVIEW_PORT || 0),
    version: process.env.DAILY_RUNNING_PREVIEW_VERSION || "v1" });
  console.log(`运行服务 http://127.0.0.1:${fixture.port}/preview · ${fixture.version} · ${fixture.runId}`);
}
