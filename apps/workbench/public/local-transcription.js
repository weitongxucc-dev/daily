import { userError } from "./user-error.js";
// Paths and the file picker live exclusively in the desktop main process.
export async function setupTranscription({ modal, esc, button, select }, id) {
  const configure = window.dailyDesktopKeys?.transcription;
  if (!configure) throw Error("请在本机桌面选择转写模型");
  const current = await configure("read");
  if (current.error) throw Error(current.error);
  const model = value => value || "未选择模型";
  const back = id ? button("返回录音", "chat.recording", id) : "";
  modal("本地转写设置",
    "<p>识别只使用本机 CPU 和已安装的 Faster Whisper 模型，不上传录音，不下载模型。设置仅保存在本机，所有空间共用。</p>" +
    '<p>模型文件夹 · <strong data-model>' + esc(model(current.model)) + "</strong></p>" +
    '<button type="button" class="btn" data-pick="model">选择模型文件夹</button>' +
    '<p>Python 解释器 · <strong data-python>' + esc(current.python) + "</strong></p>" +
    '<button type="button" class="btn" data-pick="python">选择 Python 解释器</button>' +
    "<p>仅选择你信任的解释器。自检会运行该程序，检查依赖并加载模型。</p>" +
    select("录音语言", "language", [["auto", "自动识别"], ["zh", "中文"], ["en", "英语"]], current.language) +
    '<p role="status"></p><p data-form-error role="alert"></p>' + back,
    async form => {
      const status = panel.querySelector('[role="status"]');
      status.textContent = "正在检查依赖并加载模型…";
      const dialog = panel.closest("dialog");
      const cancel = () => {
        if (!dialog.open || !panel.isConnected) configure("cancel");
      };
      dialog.addEventListener("close", cancel);
      let result;
      try { result = await configure("save", form.get("language")); }
      finally {
        dialog.removeEventListener("close", cancel);
        status.textContent = "";
      }
      if (result.error) throw Error(result.error);
      if (!panel.isConnected || !panel.closest("dialog").open) return;
      modal("本地转写已就绪", "<p>已检查 Python、Faster Whisper 和本机模型 " + esc(result.model) +
        "，设置已保存。转写后可逐段回听，交给助手前需另行确认。</p>" + back);
    }, "自检并保存");
  const panel = document.querySelector("#modalForm");
  for (const picker of panel.querySelectorAll("[data-pick]")) {
    picker.onclick = async () => {
      const key = picker.dataset.pick;
      const result = await configure(key);
      panel.querySelector("[data-form-error]").textContent = result.error || "";
      if (!result.error) panel.querySelector("[data-" + key + "]").textContent = key === "model" ? model(result.model) : result.python;
    };
  }
}

export function transcribeAudio({ modal, cmd, button, openDoc, space }, recording, task) {
  const id = recording.id;
  const setup = window.dailyDesktopKeys?.transcription
    ? button("本地转写设置", "asr.setup", id + ":" + task) : "";
  modal("本地转写", "<p>宿主仅使用本机模型识别录音，并按起止时间保存分段。关闭窗口可取消本次识别。</p>" +
    (recording.original ? "<p>转写成功后将替换该资料当前转录。已引用的原文仍保留在对应审查记录中。</p>" : "") +
    setup + '<p role="status" data-asr-progress></p><p role="alert" data-form-error></p>',
    async () => {
      const progress = document.querySelector("[data-asr-progress]");
      const dialog = progress.closest("dialog");
      const job = crypto.randomUUID();
      const cancel = () => {
        if (dialog.open && progress.isConnected) return;
        cmd("doc.cancelTranscription", { space, id, job }).catch(() => {});
      };
      dialog.addEventListener("close", cancel);
      const settings = dialog.querySelector('[data-act="asr.setup"]');
      if (settings) settings.disabled = true;
      progress.textContent = "正在本机识别录音…";
      try {
        await cmd("doc.transcribe", { space, id, job, task, expectedRevision: recording.revision || 1 });
        if (dialog.open && progress.isConnected) {
          openDoc(id, task);
          document.querySelector("#modalForm details")?.setAttribute("open", "");
        }
      } catch (error) {
        throw Error("未生成转录。可检查设置后重试，或手动补充时间戳转录。" + userError(error));
      } finally {
        dialog.removeEventListener("close", cancel);
        if (settings) settings.disabled = false;
        progress.textContent = "";
      }
    }, "开始转写");
}
