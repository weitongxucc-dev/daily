import { userError } from "./user-error.js";
import { sourcePositions } from "./review.js";
import { attachDocumentAnnotations, documentAnnotationTarget, openDocumentAnnotations } from "./document-annotations.js";

function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function action(label, fn, cls = "") {
  const b = node("button",cls,label);
  b.type = "button";
  b.onclick = fn;
  return b;
}

function selection(preview,bom) {
  const selected = window.getSelection();
  if (!selected?.rangeCount || selected.isCollapsed) return;
  const range = selected.getRangeAt(0).cloneRange();
  if (!preview.contains(range.commonAncestorContainer)) return;
  const nodes = document.createTreeWalker(preview,NodeFilter.SHOW_TEXT);
  const ranges = [];
  let anchor;
  for (let text = nodes.nextNode();text;text=nodes.nextNode()) {
    if (!range.intersectsNode(text)) continue;
    const from = text === range.startContainer ? range.startOffset : 0;
    const to = text === range.endContainer ? range.endOffset : text.length;
    const value = text.data.slice(from,to);
    if (!value.trim()) continue;
    if (!sourcePositions.has(text)) return {error:"请选择正文段落，避开标题、表格和代码。"};
    anchor = text.parentElement.closest("p");
    const start = sourcePositions.get(text)+bom+from;
    ranges.push({start,stop:start+value.length,value});
  }
  return ranges.length ? {ranges,range,anchor} : null;
}

function diff(row,before,after) {
  const a = Array.from(before), b = Array.from(after);
  let start=0, tail=0;
  while(start<a.length && a[start]===b[start]) start++;
  while(tail<Math.min(a.length,b.length)-start && a.at(-1-tail)===b.at(-1-tail)) tail++;
  for (const [chars,tag,label] of [[a,"del","原句"],[b,"ins","改为"]]) {
    const line = node("div","wr-line");
    const text = node("span");
    text.append(chars.slice(0,start).join(""),node(tag,"",chars.slice(start,chars.length-tail).join("")),
      chars.slice(chars.length-tail).join(""));
    line.append(node("small","",label),text);
    row.append(line);
  }
}

export function writingReview({pane,file,bom,target,bots,source,cmd,openDoc,toast,preferred,task,doc,
  externalComment = false, canRewrite = true, readOnly = false, legacyReview, htmlView}) {
  const preview = pane.querySelector("#documentPreview");
  const toolbar = pane.querySelector("#documentReaderActions");
  const scroll = preview.parentElement;
  const session = new AbortController();
  const opts = {signal:session.signal};
  const panel = node("section","wr-panel");
  panel.setAttribute("aria-label","选段改写");
  panel.hidden = true;
  const hint = action("选段改写",compose,"btn wr-start");
  let annotationSelection;
  function rememberAnnotationSelection() {
    if (htmlView) return htmlView.selected();
    const picked = selection(preview, bom);
    if (picked?.ranges.length)
      annotationSelection = { start: picked.ranges[0].start, end: picked.ranges.at(-1).stop };
    else if (picked?.error) annotationSelection = undefined;
    return annotationSelection;
  }
  const noteOptions = {
    pane, externalTrigger: externalComment, liveDoc: () => doc(source), task, bots, cmd, openDoc,
    readOnly, legacyReview,
    ...(htmlView && { html: true }),
    selected: rememberAnnotationSelection,
    locate(row) {
      if (htmlView) return htmlView.locate(row);
      const walker = document.createTreeWalker(preview, NodeFilter.SHOW_TEXT);
      let first, last;
      for (let item = walker.nextNode(); item; item = walker.nextNode()) {
        if (!sourcePositions.has(item)) continue;
        const start = sourcePositions.get(item) + bom, end = start + item.length;
        if (!first && row.start >= start && row.start < end) first = [item, row.start - start];
        if (row.end > start && row.end <= end) last = [item, row.end - start];
      }
      if (!first || !last) return toast("请在批注中查看该处原始引文。");
      const range = new Range();
      range.setStart(...first);
      range.setEnd(...last);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      first[0].parentElement.scrollIntoView({ block: "center" });
    },
  };
  let notes = attachDocumentAnnotations(target || documentAnnotationTarget(doc(source), file ?? -1), noteOptions);
  if (!readOnly && !htmlView) {
    document.addEventListener("selectionchange", rememberAnnotationSelection, opts);
    preview.addEventListener("pointerup", rememberAnnotationSelection, opts);
    preview.addEventListener("keydown", event => {
      if (!event.shiftKey && /^(Arrow|Home$|End$|Page|Escape$)/.test(event.key))
        annotationSelection = undefined;
    }, opts);
    document.addEventListener("pointerdown", event => {
      if (!event.target.closest(".document-annotations, [data-document-comment]"))
        annotationSelection = undefined;
    }, { ...opts, capture: true });
  }
  hint.title = "选中正文后让助手改写";
  if (canRewrite) toolbar.querySelector('[data-act="reader.edit"]')?.before(hint);
  const pop = action("让助手改写",compose,"wr-pop");
  pop.hidden = true;
  pop.onpointerdown = hint.onpointerdown = e=>e.preventDefault();
  if (canRewrite) pane.append(pop);
  let chosen, runId, last, busy = false, instruction = "", botId, savedTop;
  botId = (bots.find(a=>a.id===preferred) || bots.find(a=>a.name==="写作助手") || bots[0])?.id;
  function hidePop() { pop.hidden=true; }
  function position() {
    if (!panel.hidden || session.signal.aborted) return;
    chosen = selection(preview,bom);
    if (!chosen?.range) return hidePop();
    const rect = chosen.range.getClientRects();
    const end = Array.from(rect).filter(r=>r.width>0).at(-1);
    if (!end) return hidePop();
    const bounds = pane.getBoundingClientRect();
    pop.hidden=false;
    pop.style.left = Math.max(bounds.left+10,Math.min(bounds.right-pop.offsetWidth-12,end.right-40))+"px";
    pop.style.top = (end.bottom+45<bounds.bottom ? end.bottom+6 : end.top-37)+"px";
  }
  if (canRewrite) {
    preview.addEventListener("pointerup",()=>requestAnimationFrame(position),opts);
    document.addEventListener("selectionchange",()=>{
      if (!pop.hidden && !selection(preview,bom)) hidePop();
    },opts);
    scroll.addEventListener("scroll",hidePop,opts);
    window.addEventListener("resize",hidePop,opts);
  }
  function cancel() {
    hidePop();
    panel.hidden=true;
    panel.remove();
    toolbar.hidden=false;
    preview.hidden=false;
    for(const d of scroll.querySelectorAll(":scope > details")) d.hidden = false;
    CSS.highlights?.delete("daily-writing");
    runId=last=chosen=undefined;
    if (savedTop!=null) scroll.scrollTop=savedTop;
    savedTop=undefined;
  }
  function reset() {
    session.abort();
    cancel();
    hint.remove();
    pop.remove();
    notes.reset();
  }
  function compose() {
    chosen = selection(preview,bom) || chosen;
    if (!chosen?.range || !chosen.range.toString().trim())
      return toast(chosen?.error || "先在右栏选中想修改的正文。");
    notes.close();
    hidePop();
    const count = chosen.ranges.reduce((n,r)=>n+r.value.length,0);
    if (count>4000) return toast("一次最多选 4000 个字符");
    const anchor = chosen.anchor || preview;
    savedTop=scroll.scrollTop;
    if(CSS.highlights) CSS.highlights.set("daily-writing",new Highlight(chosen.range));
    window.getSelection().removeAllRanges();
    const head=node("div","wr-head");
    const pick=node("select");
    pick.setAttribute("aria-label","改写助手");
    for (const bot of bots) pick.add(new Option(bot.name,bot.id));
    pick.value=botId;
    pick.onchange=()=>{botId=pick.value;};
    head.append(node("b","","改写选段"),pick,action("取消",cancel));
    const box=node("textarea");
    box.setAttribute("aria-label","改写要求");
    box.rows=2;
    box.maxLength=600;
    box.placeholder="希望怎么改？例如，让景物描写更具体，保留原意";
    box.value=instruction;
    const bottom=node("div","wr-actions");
    const send=action("开始改写",async()=>{
      if (busy) return;
      instruction=box.value.trim() || "润色所选文字，表达自然简洁，保留原意";
      const ranges=chosen.ranges;
      busy=true;
      send.disabled=true;
      try {
        const id=await cmd("writing.request",{doc:source,file,ranges,instruction,assistant:botId});
        if (panel.isConnected && box.isConnected) resume(id);
      } catch(e) {toast(userError(e));}
      finally {busy=false; send.disabled=false;}
    },"wr-primary");
    bottom.append(node("small","","仅发选中文字和要求到助手私信 · "+count+" 字符"),send);
    box.onkeydown=e=>{
      if (e.key==="Escape" || e.key==="Enter") e.stopPropagation();
      if (e.key==="Escape") cancel();
      if (e.key==="Enter" && !e.shiftKey && !e.isComposing) {e.preventDefault();send.click();}
    };
    panel.replaceChildren(head,box,bottom);
    panel.className="wr-panel wr-compose";
    panel.hidden=false;
    toolbar.hidden=true;
    anchor.after(panel);
    box.focus({preventScroll:true});
    panel.scrollIntoView({block:"nearest"});
  }
  function resume(id) {
    const w=task(id)?.writing;
    if (!canRewrite || !w || w.source!==source || w.file!==file || session.signal.aborted) return;
    notes.close();
    runId=id;
    last=undefined;
    savedTop ??= scroll.scrollTop;
    hidePop();
    CSS.highlights?.delete("daily-writing");
    toolbar.hidden=preview.hidden=true;
    for(const d of scroll.querySelectorAll(":scope > details")) d.hidden=true;
    preview.before(panel);
    panel.className="wr-panel wr-review";
    panel.hidden=false;
    scroll.scrollTop=0;
    refresh();
  }
  async function decide(op,p) {
    if (busy || !runId) return;
    const id=runId;
    const run=task(id);
    busy=true;
    panel.setAttribute("aria-busy","true");
    try {
      const saved = await cmd(op,{task:id,version:run.versions.at(-1),revision:run.writing.revision||0,...p});
      if (op==="writing.save" && runId===id && panel.isConnected) {
        if (saved===source) {cancel();toast("已保留原文");}
        else {openDoc(saved);toast("已保存修订稿，原文保留");}
      }
    } catch(e) {toast(userError(e));}
    finally {busy=false;panel.removeAttribute("aria-busy");}
  }
  function refresh() {
    notes.refresh();
    if (!runId) return;
    const run=task(runId);
    if (!run) return cancel();
    const w=run.writing;
    const delivery=doc(run.versions.at(-1));
    const key=[run.status,delivery?.id,w.revision,w.saved,delivery?.deletedAt].join("/");
    if(last===key) return;
    const top=scroll.scrollTop;
    const focus=panel.contains(document.activeElement) && document.activeElement.dataset.key;
    last=key;
    const head=node("div","wr-head");
    head.append(node("b","","改写对照"),action("返回正文",cancel));
    const status=node("small","wr-status");
    status.setAttribute("role","status");
    const intro=node("div","wr-intro");
    intro.append(head,status);
    panel.replaceChildren(intro);
    if (w.saved) {
      status.textContent=w.saved===source?"已保留原文":"已保存修订稿";
      panel.append(action("查看正文",()=>openDoc(w.saved),"wr-primary"));
      return;
    }
    if (!delivery?.changes || delivery.deletedAt || run.status!=="review") {
      status.textContent=["running","queued"].includes(run.status)
        ? (bots.find(b=>b.id===run.assistant)?.name || "助手")+"正在改写选段…"
        : "本次改写未完成。请查看助手私信，原文未变。";
      panel.append(node("p","wr-excerpt",w.parts.map(p=>p.before).join("")));
      return;
    }
    const rows=delivery.changes;
    if (!rows.length) {status.textContent="助手保留了原句，没有修改建议。";return;}
    const choices=w.choices || rows.map(()=>null);
    const remaining=choices.filter(v=>v===null).length;
    const accepted=choices.filter(Boolean).length;
    status.textContent=remaining+" 条待确认 · 已接受 "+accepted+" · 已拒绝 "+(rows.length-accepted-remaining);
    for (const [index,change] of rows.entries()) {
      const value=choices[index];
      const row=node("section","wr-change");
      row.setAttribute("aria-label","修改 "+(index+1));
      const line=node("div","wr-actions");
      const caption=value===null?"待确认":value?"已接受":"已拒绝";
      line.append(node("small","","第 "+(index+1)+" 条 · "+caption));
      for (const [label,flag] of [["拒绝",false],["接受",true]]) {
        const button=action(label,()=>decide("writing.choose",{index,accept:flag===value?null:flag}));
        button.dataset.key=index+"-"+flag;
        button.setAttribute("aria-pressed",String(flag===value));
        line.append(button);
      }
      diff(row,change.before,change.after);
      row.append(line);
      panel.append(row);
    }
    const bottom=node("div","wr-actions wr-bottom");
    const save=action(accepted?"保存为新稿":"保留原文",()=>decide("writing.save",{}),"wr-primary");
    save.disabled=!!remaining;
    bottom.append(node("small","","原文保留 · 可重新选择"),save);
    panel.append(bottom);
    scroll.scrollTop=top;
    if(focus) panel.querySelector('[data-key="'+focus+'"]')?.focus({preventScroll:true});
  }
  return {resume,refresh,reset,cancel,
    chooseHtml: htmlView && !readOnly && typeof notes.chooseHtml === "function" ? range => {
      if (!panel.hidden) cancel();
      return notes.chooseHtml(range);
    } : undefined,
    onComment: (target) => {
    if (!notes.panel.hidden) notes.close();
    else {
      if (!panel.hidden) cancel();
      notes = openDocumentAnnotations(target, noteOptions);
    }
  }};
}
