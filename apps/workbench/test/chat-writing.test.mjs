import test from "node:test";
import assert from "node:assert/strict";
import { complete, initial, runCommand } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { chatPlan } from "../chat-dispatch.mjs";

function example() {
  const state = initial(), s = state.spaces[0];
  synchronizePrivacy(s);
  const room = s.channels.find(c=>c.assistantId===s.assistants[1].id);
  const post = text => runCommand(state,"message.post",{space:s.id,channel:room.id,text});
  post("写一篇《山茶》");
  const t = s.tasks[0];
  complete(s,t,"# 山茶\n\n清晨的 **花**。");
  synchronizePrivacy(s);
  const source = s.docs[0];
  return {s,room,post,t,source};
}

test("纯文本私信按原文另存 Markdown，无须模型，不修改首稿",()=>{
  const {s,post,t,source,room} = example();
  post("把刚才这篇作文原文输出成《山茶.md》，不要改字。");
  const result = s.docs[0];
  assert.equal(s.tasks.length,1);
  assert.equal(result.title,"山茶.md");
  assert.equal(result.body,source.body);
  assert.equal(result.privateOwner,"owner");
  assert.equal(room.messages.at(-1).artifact,result.id);
  assert.deepEqual(t.versions,[source.id]);
  assert.equal(t.status,"review");
});

test("省略文件名时取标题，明确修订才沿用上一稿",()=>{
  const {s,post} = example();
  post("输出成.md文档");
  assert.equal(s.docs[0].title,"山茶.md");
  const other = example();
  other.post("把第二段改得口语一些");
  assert.equal(other.s.tasks.length,1);
  assert.equal(other.t.status,"queued");
  assert.equal(other.t.notes.at(-1),"把第二段改得口语一些");
  const fresh = example();
  fresh.post("请写一首关于秋天的诗");
  assert.equal(fresh.s.tasks.length,2);
});

test("没有清晰指代、身份不符、已撤回、带外部材料时不自动取稿",()=>{
  for (const change of [
    ({s})=>s.channels[0], ({room})=>{room.messages.at(-1).withdrawn=true;},
    ({room})=>{room.messages[0].deleted=true;}, ({source})=>{source.deletedAt="today";},
    ({source})=>{source.privateOwner="another";}, ({t})=>{t.revokedInputs=["old"];},
    ({t})=>{t.inputs=[{id:"source"}];}, ({room})=>{room.messages.push({body:"别的事"});},
    ({source})=>{source.files=[{path:"file.md",text:"另一篇"}];},
  ]) {
    const o=example(), room=change(o)||o.room;
    assert.ok(!chatPlan(o.s,room,null,"把刚才的作文原样保存成 Markdown",false,"owner").actions.some(a=>a.markdown));
  }
  const {s,room}=example();
  for(const [prompt,hasDocs,actor] of [["输出成.md",true,"owner"],["输出成.md",false,"other"],
    ["修改第一段再输出成.md",false,"owner"],["不要输出成.md",false,"owner"]])
    assert.ok(!chatPlan(s,room,null,prompt,hasDocs,actor).actions.some(a=>a.markdown));
});
