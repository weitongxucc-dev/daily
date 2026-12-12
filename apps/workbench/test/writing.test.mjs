import test from "node:test";
import assert from "node:assert/strict";
import { initial, runCommand, complete } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { readChanges, splitSelection } from "../writing.mjs";
import { promptFor } from "../engines.mjs";

const excerpt = "种子醒了。小草发芽了！";
const body = "\uFEFF# 科学的春天\r\n\r\n"+excerpt+"\r\n\r\n**实验**  "+excerpt+"\r\n\r\n尾声。";
const start = body.lastIndexOf(excerpt);
const ranges = [{start,stop:start+excerpt.length,value:excerpt}];

function caseFile() {
  const state=initial(), s=state.spaces[0];
  synchronizePrivacy(s);
  const cmd=(op,p)=>runCommand(state,op,{space:s.id,...p});
  const id=cmd("doc.save",{title:"作文.md",body:"交付说明"});
  const input=s.docs.find(d=>d.id===id);
  input.files=[{path:"科学的春天.md",text:body}];
  const request={assistant:s.assistants[1].id,doc:id,file:0,instruction:"改得更形象",ranges};
  const task=cmd("writing.request",request);
  synchronizePrivacy(s);
  const t=s.tasks.find(t=>t.id===task);
  const changes=readChanges(t.writing,JSON.stringify({sentences:["种子伸了个懒腰。","小草探出了头。"]}));
  complete(s,t,"改写对照");
  const version=t.versions.at(-1);
  s.docs.find(d=>d.id===version).changes=changes;
  synchronizePrivacy(s);
  return {s,input,t,cmd,request,choose:(index,accept,revision=index)=>cmd("writing.choose",{task,version,revision,index,accept}),
    save:(revision=2)=>cmd("writing.save",{task,version,revision})};
}

test("只发送选区，修改重复段落中的第二处，保留 BOM、CRLF、空格和未采纳句",()=>{
  const {cmd,s,t,input,choose,save}=caseFile();
  assert.ok(!/尾声|实验|交付说明|科学的春天/.test(promptFor(t,"")));
  assert.equal(t.privateOwner,"owner");
  choose(0,true);
  assert.throws(()=>save(1),/逐条/);
  assert.throws(()=>choose(1,false,0),/状态/);
  choose(1,false);
  const revised=save();
  assert.equal(s.docs.find(d=>d.id===revised).body,body.slice(0,start)+"种子伸了个懒腰。小草发芽了！\r\n\r\n尾声。");
  assert.equal(s.docs.find(d=>d.id===revised).privateOwner,"owner");
  assert.equal(input.files[0].text,body);
  assert.throws(()=>save(),/结束/);
});

test("改主意和全部拒绝都不覆盖原件，失效或越界选择不能写入",()=>{
  const {s,input,choose,save}=caseFile();
  choose(0,true);
  choose(0,false,1);
  choose(1,false,2);
  const count=s.docs.length;
  assert.equal(save(3),input.id);
  assert.equal(s.docs.length,count);
  const other=caseFile();
  other.choose(0,true);
  other.choose(1,false);
  other.input.files[0].text+="修改";
  assert.throws(()=>other.save(),/已变化/);
  assert.throws(()=>splitSelection(body,[...ranges,...ranges]),/变化/);
  assert.throws(()=>splitSelection(body,[{...ranges[0],start:1}]),/变化/);
});

test("错误数量、非文本或工具指令都不能作为改写结果执行",()=>{
  const {t,input,cmd,request}=caseFile();
  for (const invalid of ['{"sentences":["短"]}','{"sentences":[1,2]}','{"collect":[]}','任意文字'])
    assert.throws(()=>readChanges(t.writing,invalid),/对齐/);
  input.privateOwner="other";
  assert.throws(()=>cmd("writing.request",request),/不可用/);
});
