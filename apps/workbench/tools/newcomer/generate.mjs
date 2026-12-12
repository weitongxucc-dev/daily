import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { excelWorkbook } from "../../public/office-export.js";

const dir = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../release/", import.meta.url));
const { version } = JSON.parse(readFileSync(join(dir, "../../package.json"), "utf8"));
mkdirSync(root, { recursive: true });
// Never overwrite an observer's previous cohort or include a prior export.
const kit = mkdtempSync(join(root, "Daily-" + version + "-普通用户试用-"));
const participant = join(kit, "仅交给参与者");
mkdirSync(participant);
copyFileSync(join(dir, "volunteer.wav"), join(participant, "志愿者留言.wav"));
const workbook = excelWorkbook({
  cols: ["场次", "开始", "集合地点", "换书上限（本）"],
  rows: [["周六上午", "10:30", "东门长廊", "3"], ["周日下午", "14:00", "南门书亭", "5"]],
});
writeFileSync(join(participant, "换书安排.xlsx"), Buffer.from(await workbook.arrayBuffer()));
writeFileSync(join(participant, "请先读我.txt"), "\ufeff" + [
  "社区旧书交换日  /  日常试用",
  "",
  "请在这台 Windows 测试机上开始使用 Daily。安装包和邀请码由安排者另外提供。只用本目录的合成材料，不要填写真实个人信息或对外发送。遇到障碍时可以求助或停止。",
  "",
  "一  你要参加周日下午的活动。私下请一位助手核对表格和留言，弄清几点到、在哪里集合、最多带几本书。亲自检查一处出处。说说哪些内容助手还没有读到。再请它补上提前二十分钟到场的提醒，找回修订稿。无需立项。",
  "",
  "二  在小组讨论中，把公开通知交给一位助手，请另一位助手独立复核。只向小组提供活动表格，不分享私下的语音或答复。找回这两份结果，说明哪份适合发给大家。请勿实际发送。",
].join("\r\n"));
copyFileSync(join(dir, "observer.html"), join(kit, "仅观察员打开.html"));
writeFileSync(join(kit, "安排者说明.txt"), "\ufeff" + readFileSync(join(dir, "README.md"), "utf8"));
console.log(kit);
