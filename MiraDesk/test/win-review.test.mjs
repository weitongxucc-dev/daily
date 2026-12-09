import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {createWinReview} from "../win-review.mjs";
import {editLibrary} from "../library.mjs";

test("系统审稿独立草稿、来源与预览版本检查，冲突后可复核并保留历史",async t=>{
  const root=mkdtempSync(join(tmpdir(),"desk-review-test-"));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const space=randomUUID(),id=randomUUID(),doc={id,title:"审稿",body:"原文\n",created:new Date().toISOString()},s={docs:[doc]};
  let file;
  const services={readDoc:async()=>doc,saveDoc:async(_space,id,p)=>editLibrary(s,"doc.edit",{...p,id}),
    launch:async p=>{file=p;}};
  let review=createWinReview(root,services);
  await assert.rejects(review.open(space,"../other"));await review.open(space,id);
  assert.equal(readFileSync(file,"utf8"),"原文\n");
  const initialFile=file;
  writeFileSync(file,"修改一\n");const preview=await review.preview(space,id);assert.ok(preview.token);
  writeFileSync(file,"修改二\n");await assert.rejects(review.confirm(space,id,preview.token),/再次保存/);
  assert.equal(doc.body,"原文\n");
  const next=await review.preview(space,id);
  editLibrary(s,"doc.edit",{id,expectedRevision:1,title:doc.title,body:"其他人已修改"});
  await assert.rejects(review.confirm(space,id,next.token),/已被其他人修改/);
  review=createWinReview(root,services);await review.open(space,id);
  assert.equal(file,initialFile);assert.equal(readFileSync(file,"utf8"),"修改二\n");
  const conflict=await review.preview(space,id);assert.ok(conflict.conflict);assert.equal(conflict.token,undefined);
  const merged=await review.preview(space,id,true);assert.equal(merged.revision,2);
  assert.equal(await review.confirm(space,id,merged.token),3);
  assert.equal(doc.body,"修改二\n");assert.deepEqual(doc.history.map(v=>v.body),["原文\n","其他人已修改"]);
  await assert.rejects(review.confirm(space,id,merged.token),/重新预览/);
  assert.equal((await review.preview(space,id)).changed,false);
});
