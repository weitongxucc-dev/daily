import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {allowSiteVersion,siteListener} from "../site-listener.mjs";
import {managePublication} from "../publications.mjs";
test("独立站点仅在本机授权后提供指定上线版，预览、API、私信资源和被撤回的版本不可读",async()=>{
 const space={docs:[{id:"doc",title:"稿",body:"一稿"},{id:"two",title:"修订",body:"二稿"}],tasks:[],channels:[]};
 const id=managePublication(space,"publish.create",{id:"doc"}),pub=space.publications[0];
 const listener=siteListener(()=>[space],{MIRADESK_SITE_PORT:"0"});
 try{
  await once(listener.server,"listening");const request=(path,opts)=>fetch(listener.origin+path,opts);
  assert.equal((await request("/p/"+id)).status,404);
  allowSiteVersion(space,id,{enabled:true,expectedRevision:pub.revision});
  assert.match(await(await request("/p/"+id)).text(),/一稿/);
  for(const path of ["/api/state","/api/command","/pv/"+id+"/1","/pair","/files/doc"])assert.equal((await request(path)).status,404);
  assert.equal((await request("/p/"+id,{method:"POST"})).status,405);
  managePublication(space,"publish.stage",{id,doc:"two"});assert.match(await(await request("/p/"+id)).text(),/一稿/);
  managePublication(space,"publish.promote",{id,version:2});assert.equal((await request("/p/"+id)).status,404);
  space.docs[1].privateOwner="member";assert.throws(()=>allowSiteVersion(space,id,{enabled:true,expectedRevision:pub.revision}));
  space.docs[1].privateOwner=null;allowSiteVersion(space,id,{enabled:true,expectedRevision:pub.revision});
  managePublication(space,"publish.revoke",{id});assert.equal((await request("/p/"+id)).status,404);
 }finally {await new Promise(r=>listener.server.close(r));}
});
