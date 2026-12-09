import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {repositoryReader} from "../worktrees.mjs";

test("绑定仓库只读工具锁定会话启动时的提交，拒绝路径、游离对象、二进制和大文件",()=>{
  const cwd=mkdtempSync(join(tmpdir(),"miradesk-reader-")),git=(...args)=>execFileSync("git",["-C",cwd,"-c","user.name=fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false",...args],{encoding:"utf8",windowsHide:true});
  try{
    git("init","--quiet");const old="A".repeat(16000)+"末段";writeFileSync(join(cwd,"sample.txt"),old);
    writeFileSync(join(cwd,"binary"),Buffer.from([0,1,2]));writeFileSync(join(cwd,"large"),"a".repeat(250001));
    git("add",".");git("commit","--quiet","-m","sample");
    const reader=repositoryReader(cwd),list=reader.call("miradesk_repo_list",{});
    const oid=name=>list.files.find(f=>f.path===name).oid;
    assert.deepEqual(reader.tools.map(t=>t.name),["miradesk_repo_list","miradesk_repo_read"]);
    assert.equal(reader.call("miradesk_repo_list",{query:"sam"}).total,1);
    assert.equal(reader.call("miradesk_repo_read",{oid:oid("sample.txt")}).nextOffset,16000);
    writeFileSync(join(cwd,"sample.txt"),"other commit");git("add","sample.txt");git("commit","--quiet","-m","changed");
    assert.equal(reader.call("miradesk_repo_read",{oid:oid("sample.txt"),offset:16000}).text,"末段");
    for(const unsuitable of [git("rev-parse","HEAD:sample.txt").trim(),"../../never",oid("binary"),oid("large")])
      assert.throws(()=>reader.call("miradesk_repo_read",{oid:unsuitable}));
    assert.throws(()=>reader.call("miradesk_repo_list",{offset:-1}));
    assert.throws(()=>reader.call("write",{}));
  }finally{rmSync(cwd,{recursive:true,force:true,maxRetries:4,retryDelay:100});}
});
