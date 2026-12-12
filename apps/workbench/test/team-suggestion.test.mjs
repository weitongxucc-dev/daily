import test from "node:test";
import assert from "node:assert/strict";
import { suggestDivision } from "../public/team-suggestion.js";

test("按当前需求与自定义职责建议主责及互补参与者，不固定总控或特定 Bot", () => {
  const team = [
    {id:"p",name:"小青",role:"协调"},
    {id:"q",name:"伙伴乙",role:"翻译及本地化"},
    {id:"r",name:"伙伴丙",role:"数据分析，核算"},
    {id:"s",name:"伙伴丁",role:"访谈纪要"},
  ];
  const proposal = suggestDivision("对照访谈原话和台账数据", team, "p");
  assert.deepEqual(proposal.filter(x=>x.selected).map(x=>x.id),["r","s"]);
  assert.match(proposal.find(x=>x.id==="s").instruction,/时间点/);
  assert.match(proposal.find(x=>x.id==="r").instruction,/单元格/);
  assert.equal(suggestDivision("翻译成英文",team,"p").find(x=>x.primary).id,"q");
  assert.equal(suggestDivision("请帮我看看",team,"p").find(x=>x.primary).id,"p");
});
