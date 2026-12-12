import { portrait } from "./bot-portrait.js";
import { teams, catalogRoles, installedRole } from "./market-catalog.js";

const roles = { owner: "所有者", admin: "管理员", member: "协作者", viewer: "只读访客" };

export function teamMembers({ space, actor, modal, cmd, goRoom, esc }, room, templateId) {
  const team = room?.team;
  const template = teams.find(t => t.id === templateId);
  const editable = !team || (team.creator === actor.id && actor.role !== "viewer");
  const profiles = space.assistants;
  const people = [{ id:"owner", name:"空间所有者", role:"owner" }, ...(space.members || [])];
  const selected = team?.assistants ?? (template
    ? catalogRoles("team", template.id).map(r => installedRole(space, r)?.id).filter(Boolean)
    : []);
  const assistants = [...profiles].sort((a, b) => Number(selected.includes(b.id)) - Number(selected.includes(a.id)));
  const option = (row, person = false) => {
    const chosen = person ? row.id === actor.id || team?.members.includes(row.id) : selected.includes(row.id);
    if (!editable && !chosen) return "";
    const key = "pick-" + esc(row.id);
    const desc = person ? roles[row.role] : (row.engine === "local" ? "仅归档已有材料 · " : "") + row.role;
    return '<div class="crew-row"><input type="checkbox" id="' + key + '" name="' +
      (person ? "members" : "assistants") + '" value="' + esc(row.id) + '" aria-label="' + esc(row.name) + '"' +
      (chosen ? " checked" : "") + (!editable || (person && row.id === actor.id) ? " disabled" : "") +
      '><label for="' + key + '">' + (person ? "" : portrait(row)) +
      '<span><b>' + esc(row.name) + (person && row.id === actor.id ? "（我）" : "") +
      '</b><small title="' + esc(desc) + '">' + esc(desc) + '</small></span></label></div>';
  };
  const initialLead = team?.lead ?? selected[0];
  modal(team ? (editable ? "管理群成员" : "群成员") : "新建协作群",
    '<div class="crew"><div class="crew-top"><div><label for="crew-name">群名称</label>' +
    '<input id="crew-name" name="name" required maxlength="48" placeholder="例如，周末读书会" value="' +
    esc(room?.name || template?.name || "") + '"' + (editable ? "" : " readonly") + '></div>' +
    '<div><label for="crew-lead">总控助手</label><select id="crew-lead" name="lead" required></select></div></div>' +
    '<p class="crew-note">总控负责规划和汇总，你确认分工后才开始。群内成员可查看本群历史消息、附件和成果，私信不会带入。</p>' +
    '<fieldset><legend>助手 <span id="crew-count" aria-live="polite"></span></legend>' +
    '<div class="crew-list">' + assistants.map(a => option(a)).join("") + '</div></fieldset>' +
    '<fieldset><legend>空间成员</legend><div class="crew-list">' + people.map(m => option(m, true)).join("") +
    '</div></fieldset>' +
    (team && editable ? '<p class="crew-note">移出群后无法再查看群记录。调整成员会停止原有分工，请重新确认。</p>' : '') +
    '<p role="alert" data-form-error></p></div>',
    editable ? async form => {
      const id = await cmd(team ? "team.update" : "team.create", {
        name: form.get("name"), lead: form.get("lead"), assistants: form.getAll("assistants"),
        members: form.getAll("members"), ...(team && {id: room.id, expectedRevision: team.revision}),
      });
      goRoom(id);
    } : null, team ? "保存成员" : "创建并进入");
  const form = document.querySelector("#modalForm");
  const lead = form.querySelector("#crew-lead");
  function sync(prefer) {
    const chosen = [...form.querySelectorAll('[name="assistants"]:checked')].map(el => el.value);
    const old = prefer || lead.value;
    lead.replaceChildren(...chosen.map(id => new Option(profiles.find(a => a.id === id).name, id)));
    if (chosen.includes(old)) lead.value = old;
    if (!chosen.length) lead.add(new Option("先选择助手", ""));
    lead.disabled = !editable || !chosen.length;
    form.querySelector("#crew-count").textContent = "已选 " + chosen.length + (chosen.length < 2 ? " · 至少两位" : " 位");
    const save = form.querySelector("footer .primary");
    if (save) save.disabled = chosen.length < 2;
  }
  form.addEventListener("change", event => {
    if (event.target.name === "assistants") sync();
  });
  sync(initialLead);
}
