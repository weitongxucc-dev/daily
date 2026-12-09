export async function cropCapture({ bytes, modal, select, channels, preferred, attach }) {
  const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  let selection = null, anchor = null;
  modal("圈选现场截图", '<p>在图中拖出保留范围，或填写起点和大小。仅选区会加入对话草稿。</p>' +
    '<canvas id="capturePreview" aria-label="截图选区预览"></canvas>' +
    '<div class="capture-fields">' + [["x", "左"], ["y", "上"], ["w", "宽"], ["h", "高"]].map(([name, label]) =>
      '<label>' + label + '<input type="number" name="' + name + '" min="' +
      (name === "w" || name === "h" ? 1 : 0) + '" step="1" required></label>').join("") + '</div>' +
    select("加入哪个对话的草稿", "channel", channels.map((r) => [r.id, r.name]), preferred) +
    '<p role="status" data-form-error></p>', async (f) => {
      const box = readFields();
      if (!box) throw Error("请在图中圈选有效范围");
      const crop = document.createElement("canvas");
      crop.width = box.w; crop.height = box.h;
      crop.getContext("2d").drawImage(image, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
      const blob = await new Promise((resolve) => crop.toBlob(resolve, "image/png"));
      if (!blob || blob.size > 24 * 1024 * 1024) throw Error("选区过大，请缩小范围");
      await attach(new File([blob], "现场截图-" + new Date().toISOString().replace(/[:.]/g, "-") + ".png",
        { type: "image/png" }), f.get("channel"));
    }, "加入草稿");
  const canvas = document.getElementById("capturePreview"), form = canvas.closest("form");
  const scale = Math.min(1, 1100 / image.width, 750 / image.height);
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  function draw() {
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (!selection) return;
    const {x,y,w,h} = selection;
    ctx.save();
    ctx.scale(canvas.width / image.width, canvas.height / image.height);
    ctx.fillStyle = "rgba(0,0,0,.46)";
    ctx.beginPath(); ctx.rect(0, 0, image.width, image.height); ctx.rect(x,y,w,h); ctx.fill("evenodd");
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 / scale; ctx.strokeRect(x,y,w,h);
    ctx.restore();
  }
  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(image.width, Math.round((event.clientX - bounds.left) * image.width / bounds.width))),
      y: Math.max(0, Math.min(image.height, Math.round((event.clientY - bounds.top) * image.height / bounds.height))),
    };
  }
  function readFields() {
    const values = Object.fromEntries(["x","y","w","h"].map((key) => [key, form.elements[key].valueAsNumber]));
    const {x,y,w,h} = values;
    return Object.values(values).every(Number.isSafeInteger) && x >= 0 && y >= 0 && w > 0 && h > 0 &&
      x + w <= image.width && y + h <= image.height ? values : null;
  }
  for (const key of ["x","y","w","h"])
    form.elements[key].oninput = () => { selection = readFields(); draw(); };
  canvas.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    anchor = point(event); canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = (event) => {
    if (!anchor || !event.isPrimary) return;
    const p = point(event);
    selection = { x: Math.min(anchor.x, p.x), y: Math.min(anchor.y, p.y),
      w: Math.abs(anchor.x - p.x), h: Math.abs(anchor.y - p.y) };
    for (const [key,val] of Object.entries(selection)) form.elements[key].value = val;
    draw();
  };
  canvas.onpointerup = (event) => { canvas.onpointermove(event); anchor = null; };
  canvas.onpointercancel = () => { anchor = null; };
  draw();
  const dialog = canvas.closest("dialog");
  function release() {
    if (dialog.open && canvas.isConnected) return;
    image.close();
    canvas.width = canvas.height = 0;
    dialog.removeEventListener("close", release);
  }
  dialog.addEventListener("close", release);
}
