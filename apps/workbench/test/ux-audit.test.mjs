import test from "node:test";
import assert from "node:assert/strict";
import {pendingActions} from "../public/pending-actions.js";
import {teamTraceSummary} from "../public/chat-trace.js";
import {searchWorkspace} from "../public/workspace-search.js";
import {turnIslandState} from "../turn-island-state.mjs";
test("T01 unassigned write • permission, dedupe and removal",()=>{
  const w={id:"w",run:"r",origin:"m",channel:"c",ticket:"W-17",status:"awaiting_approval"};
  const i={id:"i",seq:1,message:"m",channel:"c",mayDecideReview:true,reviewWrites:[w,w]};
  const s={id:"s",tasks:[{id:"r",channel:"c",origin:"m",versions:[],status:"review"}],channels:[{id:"c",messages:[{id:"m"}]}],items:[i],docs:[],pendingProposals:[],assistants:[]};
  const rows=pendingActions(s);
  assert.equal(rows.length,1);assert.equal(rows[0].item,"w");
  assert.ok(turnIslandState([s]).items.some(x=>x.targetRoute.action===rows[0].key&&!x.canQuickReply));
  assert.deepEqual(pendingActions(s,{role:"viewer"}),[]);
  i.mayDecideReview=false;assert.deepEqual(pendingActions(s),[]);i.mayDecideReview=true;
  for(const status of ["completed","canceled","approved","uncertain"]){w.status=status;assert.deepEqual(pendingActions(s),[]);}
});
test("T02 distinguish names at search",()=>{
  const s={channels:[],fileWorkspaces:[{id:"b",name:"乙方"}],docs:[{id:"doc",title:"签收记录.md",filePath:"材料/签收记录.md",fileWorkspace:"b",revision:2}]};
  assert.match(JSON.stringify(searchWorkspace(s,"签收记录")),/乙方.*材料.*v2/);
});
test("T03 retries require real capacity",()=>{
  const run={used:2,budget:3,status:"failed",steps:[{status:"failed"},{status:"ready"}]};
  const summary=()=>teamTraceSummary(run,()=>null);
  assert.match(summary(),/剩.*1.*不足/);run.used++;run.status="budget";
  assert.match(summary(),/未交稿/);assert.doesNotMatch(summary(),/重试/);
  run.steps[1].result="draft";assert.match(summary(),/1.*稿/);
});

import { taskTraceSummary } from "../public/chat-trace.js";
test("T01 separate human wait and local approval tool from generation",()=>{
 const trace=[{kind:"model",epoch:1,started:"2026-01-01T00:00:00Z",finished:"2026-01-01T00:00:11Z"},
 {kind:"approval",epoch:1,approvalRef:"w",started:"2026-01-01T00:00:20Z",finished:"2026-01-01T00:00:50Z"}];
 const s=taskTraceSummary({trace,epoch:1},{completed:true}).label;
 assert.match(s,/用时 11/);assert.match(s,/审批等待 30/);assert.match(s,/1 次模型调用/);
});
