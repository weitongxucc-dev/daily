import assert from "node:assert/strict";
import { withheld } from "./group-document-sse-fixture.mjs";

const pathA = "甲组/科学的春天.html";
const pathB = "乙组/科学的春天.html";
const first = "嫩芽长高了。";
const second = "长高三厘米";
const firstAfter = "嫩芽从泥土里探出了头。";
const secondAfter = "未测";
const memo = "下次记得带一把尺子。";
const layout = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<link rel="stylesheet" href="spring.css"><title>科学的春天</title></head>
<body><main><small>观察手记　 /　 03</small><h1>科学的春天</h1>
<p id="story">请在这里写入故事</p>
<section><b>窗台上的发现</b><p id="leaf">${first}</p></section>
<h2>三月观察表</h2>
<table><thead><tr><th>日期</th><th>花盆</th><th>测量记录</th></tr></thead>
<tbody><tr><td>3 月 12 日</td><td>乙组</td><td id="height">${second}</td></tr></tbody></table>
<p id="memo">${memo}</p></main></body></html>`;
const css = `body{background:#faf9f5;color:#203433;font:14px/1.8 "Microsoft YaHei",sans-serif;margin:0}main{max-width:660px;margin:auto;padding:26px}
h1{font-size:28px;line-height:1.35;margin:6px 0 14px;color:#16493d}small{color:#246050;letter-spacing:2px}h2{font-size:16px;margin:16px 0 3px}
section{background:#e5f2ec;padding:12px 16px;border-left:3px solid #308366}section p{margin:4px 0}
table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #cedcd6;text-align:left;padding:7px}#memo{color:#566961;font-size:12px}`;
const files = [{path:pathA, text:"<!doctype html><html><body>甲组课前稿</body></html>"},
  {path:pathB,text:layout},{path:"乙组/spring.css",text:css}];
export const htmlRequest = [
  "《科学的春天》课堂展板。写作和研究助手并行提供故事和核查建议，最后由总控整理为 HTML 交付包。",
  "总控按下面 JSON 对象原样输出，唯一变动是将乙组正文中的“请在这里写入故事”替换为约 80 字的中文故事。写孩子在窗台发现豆芽的真实感受，缺测的数字不作为事实。表格是待批注的原始记录，请保留原字。不要加代码围栏。",
  JSON.stringify({ delivery:"《科学的春天》课堂展板已整理好，表格数据待核。",primaryFile:pathB,files }),
].join("\n");

export async function reviewHtml({app, page, source, button, dock, notes, card, shot, snapshot, writer, researcher, usage, restart}) {
  const file = source.files?.[1];
  assert.deepEqual(source.files?.map(f=>f.path),files.map(f=>f.path));
  assert.equal(source.primaryFile,pathB);
  const original = file.text;
  assert.ok(original.includes(first) && original.includes(second) && !original.includes("请在这里写入故事"));
  const frame = () => dock().frameLocator("iframe").first();
  const expectPreview = async (text) => {
    await frame().getByText(text,{exact:true}).waitFor({timeout:10000});
    assert.equal(await frame().locator("h1").evaluate(h=>getComputedStyle(h).color),"rgb(22, 73, 61)");
    assert.equal(await page.locator("dialog[open]").count(),0);
  };
  await expectPreview(first);
  assert.deepEqual(await page.evaluate(()=>globalThis.automaticallyOpened),[[source.id,1]]);
  assert.equal(await page.locator("#draft").inputValue(),"主稿生成途中仍在编辑这条合成消息");
  await shot("03-html");
  const instructions = [
    "这是虚构作文。请只把「嫩芽长高了。」改成「嫩芽从泥土里探出了头。」。用一项修改返回，保留标点。",
    "我们没有测量高度。只将表格中的「长高三厘米」改为「未测」，不得改变其他文字。返回一项修改，before 和 after 不要标点。",
    withheld,
  ];
  const pick = async (selector,i,drag=false) => {
    await page.bringToFront();
    const toggle = dock().locator("#readerHtmlSelect");
    if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click({timeout:5000});
    const target = frame().locator(selector);
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    const x=box.x+4, y=box.y+3;
    if(drag){
      // Use the native Electron input path for a drag inside an embedded frame.
      const win = await app.browserWindow(page);
      const event = async (type, x, y) => win.evaluate((window, input) =>
        window.webContents.sendInputEvent(input), {
          type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1,
          modifiers: type === "mouseMove" ? ["leftButtonDown"] : [],
        });
      const endX=box.x+box.width-4, endY=box.y+box.height-3;
      await event("mouseDown",x,y);
      try {
        await event("mouseMove",endX,endY);
        await dock().locator(".reader-html-overlay span").first().waitFor({timeout:5000});
        await shot("04-region");
      } finally {
        await event("mouseUp",endX,endY);
        await win.dispose();
      }
    }else{
      await page.mouse.move(x+9,y+6);
      if(!i)await shot("04-point");
      await page.mouse.click(x+9,y+6);
    }
    await notes().getByRole("textbox",{name:"批注意见"}).fill(instructions[i],{timeout:5000});
    await button(notes(),"保存意见").click();
    await card(instructions[i]).waitFor({timeout:6000});
  };
  await pick("#leaf",0);
  await pick("tbody tr",1,true);
  await pick("#memo",2);
  const before = await snapshot();
  const rows=before.docs.find(d=>d.id===source.id).annotationReviews;
  assert.deepEqual(rows.map(r=>r.htmlAnchor.kind),["element","area","element"]);
  assert.equal(rows[0].quote,first);
  assert.ok(rows[1].quote.includes(second) && !rows[1].quote.includes(memo));
  for(const [i,bot] of [writer,researcher].entries())
    await card(instructions[i]).getByLabel("收件助手").selectOption(bot.id);
  for (const note of instructions.slice(0,2)) await card(note).getByRole("checkbox").check();
  assert.equal(await card(withheld).getByRole("checkbox").isChecked(),false);
  await button(notes(),"核对收件人与引文").click();
  assert.ok(!(await notes().textContent()).includes(withheld));
  await button(notes(),"返回批注").click();
  assert.equal((await snapshot()).tasks.length,before.tasks.length);
  await button(notes(),"核对收件人与引文").click();
  await shot("05-review-scope");
  await button(notes(),"确认分发").click();
  for (const [i,action] of ["接受","拒绝"].entries()) {
    const change = card(instructions[i]).locator(".annotation-change");
    const item = card(instructions[i]);
    await item.getByText(/^(已提修改|需确认|未改|未收到反馈)$/).first().waitFor({timeout:90000});
    assert.equal(await item.locator(".annotation-status").innerText(),"已提修改");
    await change.waitFor({timeout:5000});
    assert.equal(await change.locator("del").innerText(),[first,second][i]);
    assert.equal(await change.locator("ins").innerText(),[firstAfter,secondAfter][i]);
    await button(change,action).click();
    await change.getByText("已"+action,{exact:true}).waitFor();
  }
  await shot("06-choices");
  await button(notes(),"用已接受修改保存修订稿").click();
  await expectPreview(firstAfter);
  await frame().getByText(second,{exact:true}).waitFor();
  await shot("07-saved");
  const final = await snapshot();
  const saved = final.docs.find(d=>d.annotationDraft?.doc===source.id);
  assert.ok(saved && saved.id!==source.id);
  const verify = state => {
    const old=state.docs.find(d=>d.id===source.id);
    const revision=state.docs.find(d=>d.id===saved.id);
    assert.deepEqual(old.files,source.files);
    assert.equal(revision.files.find(f=>f.path===pathB)?.text, original.replace(first,firstAfter));
    assert.deepEqual(old.annotationReviews.map(n=>n.choices),[[true],[false],undefined]);
    assert.equal(old.annotationReviews[2].assignment,undefined);
    assert.equal(state.items.length,0);
    return old.annotationReviews.slice(0,2).map((row,i)=>{
      assert.equal(row.assignment.assistant,[writer,researcher][i].id);
      return usage(state.tasks.find(t=>t.id===row.assignment.task));
    });
  };
  const receipts=verify(final);
  await restart();
  assert.deepEqual(verify(await snapshot()),receipts);
  return {docId:source.id,revision:saved.id,modelUsage:receipts,choices:["accepted","rejected","withheld"],restart:true,items:0};
}
// For the local SSE run, reject unintended context before issuing any annotation response.
export function fixtureReply(prompt) {
  if (prompt.includes(withheld)) return;
  if (prompt.includes("原任务：按各份交稿汇总") && prompt.includes(pathB))
    return ["summary", JSON.stringify({ delivery:"课堂展板",primaryFile:pathB,
      files:files.map(f=>({...f,text:f.text.replace("请在这里写入故事","课间，我走到窗边，发现泥土松动了。")})) })];
  if (prompt.includes(memo) || prompt.includes("spring.css") || prompt.includes("甲组课前稿")) return;
  for (const [label,before,after,other] of [["write",first,firstAfter,second],["research",second,secondAfter,first]]) {
    if (prompt.includes(before) && !prompt.includes(other))
      return [label+"-annotation", JSON.stringify({status:"changed",reason:"按批注修改。",changes:[{before,after}]})];
  }
}
