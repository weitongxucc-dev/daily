import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {once} from "node:events";
import {useConnector,connectorCommand,callReviewTool} from "../mcp-http.mjs";
test("外部 MCP 服务完成协商、分页面目录、SSE 调用并回收会话，只可执行目录中的只读工具",async()=>{
 const seen=[];const server=http.createServer(async(req,res)=>{
 if(req.method==="DELETE"){seen.push("close");res.writeHead(204).end();return;}
 const chunks=[];for await(const b of req)chunks.push(b);const m=JSON.parse(Buffer.concat(chunks));seen.push(m.method);
 const json=result=>res.writeHead(200,{"content-type":"application/json","mcp-session-id":"test-session"}).end(JSON.stringify({jsonrpc:"2.0",id:m.id,result}));
 if(m.method==="initialize")return json({protocolVersion:"2025-06-18",capabilities:{tools:{}}});
 assert.equal(req.headers["mcp-session-id"],"test-session");
 if(m.method==="notifications/initialized")return res.writeHead(202).end();
 if(m.method==="tools/list")return m.params.cursor?json({tools:[{name:"echo",inputSchema:{type:"object"},annotations:{readOnlyHint:true}}]}):json({tools:[{name:"change",annotations:{destructiveHint:true}}],nextCursor:"p2"});
 res.writeHead(200,{"content-type":"text/event-stream"});res.end("event: message\r\ndata: "+JSON.stringify({jsonrpc:"2.0",id:m.id,result:{content:[{type:"text",text:m.params.arguments.text}]}})+"\r\n\r\n");
 });
 server.listen(0,"127.0.0.1");await once(server,"listening");
 try{
 const s={},url="http://127.0.0.1:"+server.address().port+"/mcp";
 const id=connectorCommand(s,"connector.add",{name:"测试目录",url}),c=s.connectors[0];assert.equal(c.id,id);
 assert.deepEqual((await useConnector(c,"list")).map(t=>t.name),["echo"]);
 assert.equal(await useConnector(c,"call",{tool:"echo",args:{text:"收到"}}),"收到");
 await assert.rejects(useConnector(c,"call",{tool:"change",args:{}}));
 assert.equal(seen.filter(m=>m==="tools/call").length,1);assert.equal(seen.filter(m=>m==="close").length,3);
 assert.throws(()=>connectorCommand(s,"connector.add",{name:"其他",url:"http://example.com"}));
 connectorCommand(s,"connector.remove",{id});assert.equal(s.connectors.length,0);
 }finally{await new Promise(r=>server.close(r));}
});

test("目录握手期间撤回审查授权，宿主不会发出 tools/call", async () => {
  const assistant = "reviewer";
  const space = { id: "space", assistants: [{ id: assistant }] };
  let calls = 0, serverId, binding;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { method, id } = JSON.parse(Buffer.concat(chunks));
    const reply = (result) => res.writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ id, jsonrpc: "2.0", result }));
    if (method === "initialize") return reply({ protocolVersion: "2025-06-18", capabilities: { tools: {} } });
    if (method === "notifications/initialized") return res.writeHead(202).end();
    if (method === "tools/list") {
      connectorCommand(space, "connector.toggle", { id: serverId, binding, enabled: false });
      return reply({ tools: [{ name: "inspect", annotations: { readOnlyHint: true } }] });
    }
    if (method === "tools/call") calls++;
    res.writeHead(400).end();
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    serverId = connectorCommand(space, "connector.add", { name: "只读", url: "http://127.0.0.1:" + server.address().port });
    binding = connectorCommand(space, "connector.bind", { id: serverId, tool: "inspect", assistant, args: {} });
    const task = { assistant, mcpBinding: binding, id: "review", epoch: 1 };
    await assert.rejects(callReviewTool(task, () => space), /MCP 工具已停用或移除/);
    await assert.rejects(callReviewTool({ ...task, assistant: "other" }, () => space), /MCP 工具已停用或移除/);
    assert.equal(calls, 0);
  } finally { await new Promise((done) => server.close(done)); }
});
