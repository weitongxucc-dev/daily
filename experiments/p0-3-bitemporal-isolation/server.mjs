import { DatabaseSync } from 'node:sqlite';
import { createInterface } from 'node:readline';
import { graph, atomic } from './graph.mjs';

const [file, projectId, botId] = process.argv.slice(2);
if (!file || !projectId || !botId) throw new Error('missing host binding');
const reader = new DatabaseSync(file,{readOnly:true});
const audit = new DatabaseSync(file);
const record = audit.prepare('INSERT INTO audit(projectId,botId,recordedAt,outcome,operation,hits) VALUES (?,?,?,?,?,?)');

const field = {type:'string',minLength:1,maxLength:256};
const tool = {
  name:'daily_graph', description:'读取本项目已确认的流程图谱，可按节点或关键词查询。',
  annotations:{readOnlyHint:true},
  inputSchema:{type:'object',properties:{nodeId:field,query:field},
    additionalProperties:false,maxProperties:1}
};
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const only = (v,keys) => object(v) && Object.keys(v).every(k => keys.includes(k));
const error = (code,message) => ({error:{code,message}});

function call(request, ready) {
  const {params} = request;
  const args = params?.arguments === undefined ? {} : params.arguments;
  let operation = 'invalid';
  function finish(outcome, rows=[]) {
    const hits = rows.map(({nodeId,evidenceRefs}) => ({nodeId,evidenceRefs}));
    record.run(projectId,botId,Date.now(),outcome,operation,JSON.stringify(hits));
    if (outcome !== 'allowed') return error(-32003,'无权执行此查询。');
    const nodes = rows.map(({nodeId,kind,title,description,status,conflictFlag,links,evidenceRefs}) =>
      ({nodeId,kind,title,description,status,conflictFlag,links,evidenceRefs}));
    return {result:{content:[{type:'text',text:JSON.stringify(nodes)}],structuredContent:{nodes}}};
  }
  if (!ready || !Object.hasOwn(request,'id') || !only(request,['jsonrpc','method','params','id']) ||
      !only(params,['name','arguments']) || params.name !== tool.name ||
      !only(args,['nodeId','query']) || Object.keys(args).length>1 ||
      Object.values(args).some(v => typeof v !== 'string' || !v.trim() || v.includes('\0') || v.length>256))
    return finish('invalid_arguments');

  operation = args.nodeId ? 'nodeId' : args.query ? 'query' : 'list';
  if (!reader.prepare('SELECT 1 FROM grant_bot WHERE projectId=? AND botId=?').get(projectId,botId))
    return finish('unauthorized');
  const rows = graph(reader,projectId,args);
  // One failure for unknown, foreign, and non-confirmed IDs. Never look up the foreign project.
  if (args.nodeId && !rows.length) return finish('inaccessible_id');
  return finish('allowed',rows);
}

let phase = 'new';
function dispatch(request) {
  const {method} = request;
  if (method === 'ping') return {result:{}};
  if (method === 'initialize' && phase === 'new' && Object.hasOwn(request,'id')) {
    phase = 'starting';
    return {result:{protocolVersion:'2025-06-18',capabilities:{tools:{}},
      serverInfo:{name:tool.name,version:'1.0.0'}}};
  }
  if (method === 'notifications/initialized' && phase === 'starting' && !Object.hasOwn(request,'id')) {
    phase = 'ready';
    return;
  }
  // Serialize grant changes and audit writes around the separate read-only graph connection.
  if (method === 'tools/call') return atomic(audit,() => call(request,phase === 'ready'));
  if (method === 'tools/list' && phase === 'ready') return {result:{tools:[tool]}};
  return error(-32601,'请求的方法不可用。');
}

function send(id,body) {
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...body})+'\n');
}

try {
  for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    let request;
    try {
      request = JSON.parse(line);
    } catch (err) {
      send(null,error(-32700,'消息格式有误。'));
      continue;
    }
    if (!object(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
        ('id' in request && !Number.isSafeInteger(request.id) && typeof request.id !== 'string')) {
      send(null,error(-32600,'请求格式有误。'));
      continue;
    }
    try {
      const response = dispatch(request);
      if ('id' in request) send(request.id,response);
    } catch (err) {
      console.error('Graph or audit unavailable',err.code ?? err.name);
      if ('id' in request) send(request.id,error(-32603,'暂时无法完成查询。'));
    }
  }
} finally {
  reader.close();
  audit.close();
}
