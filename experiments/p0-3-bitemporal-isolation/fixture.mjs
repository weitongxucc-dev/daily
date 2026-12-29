import { mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { append, atomic, createStore } from './graph.mjs';
import { sign } from './people.mjs';

export const A = 'manufacturing', B = 'pharma';
export const official = 'rule_official_01', implicit = 'rule_implicit_02', sap = 'form_sap_01';
export const version2 = '取消单部门限制，统一含费用分摊';

function seed(db) {
  db.prepare('INSERT INTO project VALUES (?,?),(?,?)')
    .run(A,'某制造集团 · 报销交付',B,'某医药企业 · 质检追溯');
  db.prepare('INSERT INTO grant_bot VALUES (?,?),(?,?)').run(A,'diagnosis',B,'quality');
  const evidence = db.prepare('INSERT INTO evidence VALUES (?,?,?,?,?,?,?,?)');
  evidence.run(A,'policy1','policy',1,'报销制度 v1 · 第 2 页','单部门报销，员工提交 → 直属主管审批 → 财务复核 → 付款','record',10);
  evidence.run(A,'policy2','policy',2,'报销制度 v2 · 第 2 页',version2,'record',40);
  evidence.run(A,'interview','interview_b',1,'复核访谈 B · 03:12','李敏确认跨部门需加签','quote',10);
  evidence.run(A,'sample','approval',1,'财务历史审批单抽样','费用承担部门已加签','record',10);
  evidence.run(A,'objection','F1',1,'F1 01:24','李敏反对当时方案','counter',10);
  evidence.run(A,'spec','design',1,'流程清单 · 第 3 页','费用审批与接口对照','record',10);
  evidence.run(B,'spec','design',1,'批次追溯 · 第 1 页','质检追溯','record',10);

  function node(projectId,nodeId,kind,title,description,refs=['spec'],status='confirmed') {
    db.prepare('INSERT INTO entity VALUES (?,?,?)').run(projectId,nodeId,kind);
    return append(db,projectId,{nodeId,kind,title,description,status,validFrom:5,recordedAt:10},refs);
  }
  node(A,official,'rule','报销制度','单部门报销，员工提交 → 直属主管审批 → 财务复核 → 付款',['policy1']);
  const draft = node(A,implicit,'rule','现场规则','跨部门报销需费用承担部门加签',['interview','sample'],'draft');
  append(db,A,{nodeId:implicit,rev:draft,title:'现场规则',description:'跨部门报销需费用承担部门加签',
    status:'confirmed',validFrom:5,recordedAt:12},['interview','sample']);
  db.prepare('INSERT INTO dissent VALUES (?,?,?,?)').run(A,implicit,'objection','counter');

  node(A,sap,'form','SAP 费用接口','流程清单 ret_submitted_at / ret_persisted_at / notify_delivered_at');
  node(A,'approval','process','复核','审批口径');
  node(A,'AC4','criterion','费用分摊验收','核对审批单');
  node(A,'P1','problem','报销制度','审批耗时');
  node(A,'draft','term','流程清单','未采纳草稿',['spec'],'draft');
  node(A,'rejected','term','流程清单','驳回原文',['spec'],'rejected');
  node(B,'batch','form','流程清单','医药质检追溯');
  const edge = db.prepare('INSERT INTO edge VALUES (?,?,?,?,?,?,?,?,?)');
  edge.run(A,'conflict',implicit,official,'conflicts_with','interview',5,null,12);
  edge.run(A,'policy_link','approval',official,'depends_on','policy1',5,null,10);
  edge.run(A,'criterion_link','AC4',official,'depends_on','policy1',5,null,10);
  edge.run(A,'indirect','P1','approval','depends_on','spec',5,null,10);
  for (const id of [official,'AC4','P1','draft','rejected']) {
    edge.run(A,'sap_'+id,sap,id,'related','spec',5,null,10);
  }

  const person = db.prepare('INSERT INTO person VALUES (?,?,?,?,?,?,0)');
  person.run(A,'fde','张三','交付组',0,'fde');
  person.run(A,'client','张三','业务组',1,'contact');
  person.run(A,'li','李敏','财务',1,'contact');
  person.run(A,'zhou','周总','财务',1,'decision_maker');
  person.run(A,'chen','陈浩','信息部',1,'it');
  person.run(B,'qc','张三','质检部',1,'contact');
  const work = db.prepare('INSERT INTO work VALUES (?,?,?,?,?)');
  work.run(A,'1','chen','task','open');
  work.run(A,'2','chen','task','open');
  work.run(A,'3','chen','proposal','open');
  work.run(A,'4','chen','commitment','open');
  work.run(A,'5','chen','task','done');
  work.run(A,'6','li','task','open');
}

// Tiny integer instants stand for milliseconds on a synthetic timeline.
export function fixture(t) {
  const dir = mkdtempSync(fileURLToPath(new URL('./.run-',import.meta.url)));
  const path = dir + '/test.sqlite';
  const db = createStore(path);
  t.after(() => {
    db.close();
    rmSync(dir,{recursive:true});
  });
  atomic(db,() => seed(db));
  sign(db,A,'signed','AC4','zhou','li',20);
  return {db,path};
}
