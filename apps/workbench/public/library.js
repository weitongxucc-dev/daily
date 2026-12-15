import { userError } from "./user-error.js";
import { markdownPreview, diffRows } from "./review.js";

export function createLibrary({
  getSpace,
  getState,
  esc,
  icon,
  head,
  empty,
  button,
  date,
  modal,
  cmd,
  toast,
  openDoc,
  finalDeliveryButton,
}) {
  const filters = new Map();
  const write = () => getState().actorRole !== "viewer";
  const kind = (d) => (d.task ? "delivery" : d.blob ? "attachment" : "text");
  const names = {
    text: "空间文本",
    delivery: "任务交付",
    attachment: "文件附件",
  };
  const filter = () => {
    const key = getSpace().id;
    if (!filters.has(key)) filters.set(key, { q: "", type: "all" });
    return filters.get(key);
  };
  function catalog() {
    return (
      head(
        "资料库",
        "可引用的材料与历次交付",
        write()
          ? button("导入文件", "import") +
              button("新建资料", "newdoc", "", "btn primary")
          : "",
      ) +
      '<div class="scrollarea listing"><div class="reviewControls"><label>搜索资料<input id="libraryQuery" type="search" placeholder="标题或正文" value="' +
      esc(filter().q) +
      '"></label>' +
      '<label>资料类型<select id="libraryKind"><option value="all">全部类型</option>' +
      Object.entries(names)
        .map(
          ([key, name]) =>
            '<option value="' +
            key +
            '"' +
            (key === filter().type ? " selected" : "") +
            ">" +
            name +
            "</option>",
        )
        .join("") +
      '</select></label></div><small role="status" id="libraryCount"></small><div id="libraryResults"></div></div>'
    );
  }
  function bindFilters() {
    const query = document.getElementById("libraryQuery"),
      type = document.getElementById("libraryKind");
    if (!query || !type) return;
    const update = () => {
      const criteria = filter();
      criteria.q = query.value;
      criteria.type = type.value;
      const needle = criteria.q.trim().toLocaleLowerCase();
      const docs = getSpace().docs.filter(
        (d) =>
          (type.value === "all" || kind(d) === type.value) &&
          [d.title, d.body, d.blob?.mime].some((value) =>
            value?.toLocaleLowerCase().includes(needle),
          ),
      );
      document.getElementById("libraryCount").textContent =
        docs.length + " 项资料";
      document.getElementById("libraryResults").innerHTML =
        docs
          .map(
            (d) =>
              '<article class="record">' +
              icon("docs") +
              "<div>" +
              button(esc(d.title), "doc", d.id, "recordlink") +
              "<small>" +
              names[kind(d)] +
              (d.privateOwner ? " · 仅你的私信可见" : " · 空间共享") +
              (d.blob ? "" : " · v" + (d.task ? d.version : d.revision || 1)) +
              " · " +
              date(d.updated || d.created) +
              "</small></div>" +
              button("查看", "doc", d.id) +
              "</article>",
          )
          .join("") ||
        (getSpace().docs.length
          ? empty("book", "没有匹配资料", "可调整关键词或资料类型。", "")
          : empty(
              "book",
              "资料库为空",
              "把参考材料放进来，派任务时可以直接引用。",
              write() ? button("新建资料", "newdoc") : "",
            ));
    };
    query.oninput = update;
    type.onchange = update;
    update();
  }
  function controls(doc) {
    if (doc.task || doc.blob) return "";
    return (
      '<div class="actions">' +
      (write() ? button("编辑 Markdown", "library.edit", doc.id) : "") +
      (window.miraDeskReview&&getState().localClient?
        button("用记事本审稿","library.notepad",doc.id)+button("预览已保存的草稿","library.draft",doc.id):"")+
      button("版本历史 · v" + (doc.revision || 1), "library.history", doc.id) +
      "</div>"
    );
  }
  async function read(space, id, params = {}) {
    const res = await fetch(
      "/api/library?" + new URLSearchParams({ space, id, ...params }),
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "读取资料失败");
    return data;
  }
  function edit(d) {
    let expected = d.revision || 1;
    const sid = getSpace().id;
    modal(
      "编辑 Markdown",
      '<label>标题<input name="title" maxlength="120" required value="' +
        esc(d.title) +
        '"></label>' +
        '<label>Markdown 正文<textarea name="body" rows="12" maxlength="200000">' +
        esc(d.body) +
        "</textarea></label>" +
        '<details id="libraryLive"><summary>预览草稿</summary><div></div></details><section id="libraryConflict" aria-live="polite"></section>',
      async (f) => {
        try {
          await cmd("doc.edit", {
            space: sid,
            id: d.id,
            expectedRevision: expected,
            title: f.get("title"),
            body: f.get("body"),
          });
        } catch (err) {
          const form = document.getElementById("libraryConflict");
          if (!form || !err.message.includes("已被其他人修改")) throw err;
          const [latest] = await read(sid, d.id);
          const current = await read(sid, d.id, { to: latest.revision });
          if (!form.isConnected) return;
          form.innerHTML =
            "<p>其他成员已保存 v" +
            current.revision +
            "。你的草稿仍在上方，可以核对后继续修改。</p>" +
            "<details open><summary>查看 v" +
            current.revision +
            " · " +
            esc(current.title) +
            '</summary><pre class="docbody">' +
            esc(current.body) +
            "</pre></details>" +
            '<button type="button" class="btn">以 v' +
            current.revision +
            " 为基础继续</button>";
          form.querySelector("button").onclick = () => {
            expected = current.revision;
            form.textContent =
              "已采用 v" + expected + " 为基准，保存将创建新版本。";
          };
          throw err;
        }
        openDoc(d.id);
      },
      "保存版本",
    );
    const panel = document.getElementById("libraryLive"),
      source = document.querySelector('#modalForm textarea[name="body"]');
    const preview = () => {
      if (panel.open)
        panel
          .querySelector("div")
          .replaceChildren(markdownPreview(source.value));
    };
    panel.ontoggle = preview;
    source.addEventListener("input", preview);
  }
  function history(d, selectedRevision) {
    const sid = getSpace().id;
    modal(
      "资料版本历史",
      '<section id="libraryHistory"><p role="status">读取版本…</p></section>',
    );
    const box = document.getElementById("libraryHistory");
    const fail = (err) => {
      if (box.isConnected) toast(userError(err));
    };
    read(sid, d.id)
      .then((rows) => {
        if (!box.isConnected) return;
        const options = (list) =>
          list
            .map(
              (v) =>
                '<option value="' +
                v.revision +
                '">v' +
                v.revision +
                " · " +
                esc(v.title) +
                "</option>",
            )
            .join("");
        const latest = rows[0].revision;
        box.innerHTML =
          '<label>查看版本<select name="version">' +
          options(rows) +
          '</select></label><div id="libraryVersion"></div>';
        const select = box.querySelector("select"),
          detail = box.querySelector("#libraryVersion");
        if (selectedRevision !== undefined) select.value = String(selectedRevision);
        let readIndex = 0;
        async function show() {
          const index = ++readIndex,
            rev = Number(select.value),
            source = await read(sid, d.id, { to: rev });
          if (!box.isConnected || index !== readIndex) return;
          const earlier = rows.filter((v) => v.revision < rev);
          detail.innerHTML =
            "<small>" +
            (rev === d.libraryFinal?.revision ? "定稿 · " + esc(d.libraryFinal.author) + " · " : "") +
            date(source.at) +
            (source.author ? " · " + esc(source.author) : "") +
            (source.restoredFrom ? " · 恢复自 v" + source.restoredFrom : "") +
            "</small><h2>" +
            esc(source.title) +
            "</h2>";
          detail.append(markdownPreview(source.body));
          detail.insertAdjacentHTML("beforeend", finalDeliveryButton(d, rev));
          if (earlier.length) {
            const compare = document.createElement("section");
            compare.innerHTML =
              '<label>对照基准<select name="base">' +
              options(earlier) +
              '</select></label><div aria-live="polite"></div>';
            detail.append(compare);
            const base = compare.querySelector("select"),
              out = compare.querySelector("div");
            async function diff() {
              const from = base.value;
              out.textContent = "正在读取差异…";
              const result = await read(sid, d.id, { from, to: rev });
              if (!out.isConnected || base.value !== from) return;
              out.replaceChildren();
              if (result.beforeTitle !== result.afterTitle) {
                const p = document.createElement("p");
                p.textContent =
                  "标题：" + result.beforeTitle + " → " + result.afterTitle;
                out.append(p);
              }
              diffRows(out, [
                { title: "v" + from + " → v" + rev, ...result.patch },
              ]);
            }
            base.onchange = () => diff().catch(fail);
            diff().catch(fail);
          }
          if (write() && rev < latest) {
            const restore = document.createElement("button");
            restore.type = "button";
            restore.className = "btn";
            restore.textContent = "恢复 v" + rev + " 为新版本";
            restore.onclick = () =>
              modal(
                "恢复资料版本",
                "<p>将 v" +
                  rev +
                  " 的标题和正文保存为 v" +
                  (latest + 1) +
                  "，原有版本均可继续查看。</p>",
                async () => {
                  await cmd("doc.restore", {
                    space: sid,
                    id: d.id,
                    expectedRevision: latest,
                    version: rev,
                  });
                  openDoc(d.id);
                },
                "恢复版本",
              );
            detail.append(restore);
          }
        }
        select.onchange = () => show().catch(fail);
        show().catch(fail);
      })
      .catch(fail);
  }
  async function action(name, id) {
    const d = getSpace().docs.find((v) => v.id === id);
    if (!d || kind(d) !== "text") return;
    if (name === "library.history") history(d);
    if (name === "library.edit" && write()) edit(d);
    const review=window.miraDeskReview,sid=getSpace().id;
    if(!review||!getState().localClient)return;
    if(name==="library.notepad"){
      const {base}=await review.open(sid,id);
      modal("记事本审稿","<p>已为《"+esc(d.title)+"》打开 v"+base+" 的独立草稿。在记事本保存后，回到这里核对改动。</p>"+
        button("预览已保存的草稿","library.draft",id));return;
    }
    if(name==="library.draft"||name==="library.recheck"){
      const v=await review.preview(sid,id,name==="library.recheck");
      const warning=v.conflict?"<p>草稿基于 v"+v.base+"，资料库当前为 v"+v.revision+"。请核对其他人已提交的修改。</p>":"";
      modal("审稿差异",warning+(!v.changed?"<p>草稿与当前版本一致。</p>":"")+
        '<div id="systemReviewPatch"></div>'+
        (v.conflict&&v.changed&&!v.token?button("对照最新版本重新核对","library.recheck",id):"")+
        '<details><summary>完整草稿</summary><pre class="docbody">'+esc(v.body)+'</pre></details>',
        v.token?async()=>{const rev=await review.confirm(sid,id,v.token);toast("已保存为 v"+rev);}:null,
        "确认保存为 v"+(v.revision+1));
      diffRows(document.getElementById("systemReviewPatch"),[{title:"资料 v"+v.revision+" 与记事本草稿",...v.patch}]);return;
    }
  }
  return { catalog, bindFilters, controls, action, history };
}
