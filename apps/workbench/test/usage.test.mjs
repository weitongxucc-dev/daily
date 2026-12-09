import assert from "node:assert/strict";
import test from "node:test";
import {configureRate,startMeasurement,updateMeasurement,endMeasurement,recoverMeasurements} from "../usage.mjs";
import {filteredUsage,estimate,usageCSV} from "../public/usage.js";
import {initial} from "../model.mjs";
import {scopedSpace} from "../privacy.mjs";
import {authorize} from "../access.mjs";
import {engineEvents} from "../engine-events.mjs";

test("每轮冻结采用的费率，后续改价、变更默认模型或移除定价不会回算历史",()=>{
  const space=initial().spaces[0],t={id:"t",title:'=字段,"引号"',engine:"codex",model:"",epoch:1},time="2026-12-08T08:00:00Z";
  configureRate(space,{engine:"codex",model:"",currency:"USD",input:1,output:2});
  configureRate(space,{engine:"codex",model:"m",currency:"CNY",input:3,output:8});
  const book=space.usageRates;
  startMeasurement(t,book,time);
  configureRate(space,{engine:"codex",model:"m",currency:"CNY",input:50,output:50});
  updateMeasurement(t,1,{model:"m",input:1_000_000,output:500_000},book);
  endMeasurement(t,1,"completed");
  t.epoch=2;startMeasurement(t,space.usageRates,time);
  updateMeasurement(t,2,{model:"m",input:1_000_000,output:500_000},space.usageRates);endMeasurement(t,2,"completed");
  configureRate(space,{engine:"codex",model:"m",remove:true});
  assert.equal(estimate(t.usage[0]),7);assert.equal(estimate(t.usage[1]),75);
  updateMeasurement(t,1,{input:0,output:0},[]);assert.equal(estimate(t.usage[0]),7);
  space.tasks=[t];
  const shown=filteredUsage(space,{engine:"codex",model:"m",from:"2026-12-08",to:"2026-12-08"});
  assert.equal(shown.length,2);assert.equal(filteredUsage(space,{engine:"kimi"}).length,0);
  const csv=usageCSV(shown);assert.match(csv,/"'=字段,""引号"""/);assert.match(csv,/"CNY","3","8","7"/);
  assert.throws(()=>configureRate(space,{engine:"codex",model:"",currency:"USD",input:NaN,output:0}),/费率/);
});
test("未知计量、历史回填、跨设备可见范围与宿主专用费率",()=>{
  const s=initial().spaces[0];
  const t={id:"p",title:"私人报表",privateOwner:"a",engine:"kimi",epoch:1,events:[]};
  startMeasurement(t,[]);recoverMeasurements(t);assert.equal(t.usage[0].status,"interrupted");assert.equal(estimate(t.usage[0]),null);
  const h={id:"h",title:"旧任务",engine:"codex",events:[{id:"old",kind:"engine",body:"Codex 完成本轮 · 输入 6、输出 2 token",at:"2026-12-08T08:00:00Z"}]};
  recoverMeasurements(h);recoverMeasurements(h);assert.equal(h.usage.length,1);assert.deepEqual(h.usage[0].counts,{input:6,output:2});assert.equal(h.usage[0].rate,null);
  s.tasks=[t,h];const member=scopedSpace(s,"b");
  assert.equal(filteredUsage(member).length,1);assert.doesNotMatch(usageCSV(filteredUsage(member)),/私人/);
  assert.throws(()=>authorize({role:"owner",space:s.id,local:false},"usage.rate",{space:s.id}),/宿主/);
});
test("Claude 上报缓存与未缓存输入，失败轮次的已报告用量仍可记录",()=>{
  const reports=[],events=engineEvents("claude",()=>{},v=>reports.push(v));
  events.push(JSON.stringify({type:"system",subtype:"init",model:"synthetic"})+"\n");
  events.push(JSON.stringify({type:"result",subtype:"error_during_execution",usage:{input_tokens:2,output_tokens:4,cache_read_input_tokens:10,cache_creation_input_tokens:3}})+"\n");
  assert.throws(()=>events.finish());assert.deepEqual(reports,[{model:"synthetic"},{input:15,output:4}]);
});
