import test from "node:test";
import assert from "node:assert/strict";
import {initial,runCommand} from "../model.mjs";
import {invokeTool,manageTool,augmentTask} from "../toolbox.mjs";
test("内置 MCP 工具完成标准握手、枚举和调用，绑定助手后随派单冻结",async()=>{
 const db=initial(),s=db.spaces[0],a=s.assistants[0],id="markdown-outline";
 const p={tool:id,assistant:a.id};manageTool(s,"tool.install",p);manageTool(s,"tool.assign",{...p,enabled:true});
 const doc=runCommand(db,"doc.save",{space:s.id,title:"说明",body:"# 一级\n~~~\n# 排除\n~~~\n## 二级"});
 runCommand(db,"task.create",{space:s.id,channel:s.channels[0].id,assistant:a.id,docs:[doc],text:"读取大纲"});
 const t=structuredClone(s.tasks[0]);manageTool(s,"tool.remove",p);assert.deepEqual(t.tools,[id]);
 await augmentTask(t,new AbortController().signal);
 const result=JSON.parse(t.inputs.at(-1).body);assert.deepEqual(result.headings.map(h=>h.line),[1,5]);assert.equal(s.tasks[0].inputs.length,1);
 assert.equal(JSON.parse(await invokeTool("text-metrics","你好")).han,2);
 assert.equal(JSON.parse(await invokeTool("table-preview","x\ty\n1\t2")).rowCount,1);
 await assert.rejects(invokeTool("unknown","x"));await assert.rejects(invokeTool(id,"x",AbortSignal.abort()));
});
