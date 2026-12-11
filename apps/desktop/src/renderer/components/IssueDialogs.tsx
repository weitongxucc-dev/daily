import { useState } from "react";
import type { Issue, IssuePatch, IssueType } from "../types";
import { Modal } from "./Modal";

export function IssueEditorModal({
  issue,
  issueTypes,
  issues,
  busy,
  onClose,
  onSubmit,
}: {
  issue: Issue;
  issueTypes: IssueType[];
  issues: Issue[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (patch: IssuePatch) => Promise<void>;
}) {
  const type = issueTypes.find((item) => item.id === issue.typeId);
  const [title, setTitle] = useState(issue.title);
  const [description, setDescription] = useState(issue.description);
  const [parentIssueId, setParentIssueId] = useState(issue.parentIssueId ?? "");
  const [customFields, setCustomFields] = useState(issue.customFields ?? {});
  return (
    <Modal title={`编辑 ${issue.id}`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onSubmit({
            title: title.trim(),
            description: description.trim(),
            customFields,
            parentIssueId: parentIssueId || null,
            completionCriteria: issue.completionCriteria ?? type?.completionCriteria,
          });
        }}
      >
        <label>
          标题
          <input data-initial-focus value={title} onChange={(event) => setTitle(event.target.value)} required />
        </label>
        <label>
          说明
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} />
        </label>
        <label>
          上游 Issue
          <select value={parentIssueId} disabled={Boolean(issue.inputContextPackageIds?.length)} onChange={(event) => setParentIssueId(event.target.value)}>
            <option value="">无</option>
            {issues
              .filter((item) => item.id !== issue.id)
              .map((item) => (
                <option value={item.id} key={item.id}>
                  {item.id} · {item.title}
                </option>
              ))}
          </select>
        </label>
        {type?.fieldDefinitions.map((field) => {
          const value = String(customFields[field.name] ?? "");
          const change = (input: string) =>
            setCustomFields((current) => ({
              ...current,
              [field.name]: field.type === "number" && input ? Number(input) : input,
            }));
          return (
            <label key={field.id}>
              {field.label}
              {field.type === "long_text" ? (
                <textarea
                  required={field.required}
                  rows={3}
                  value={value}
                  onChange={(event) => change(event.target.value)}
                />
              ) : field.type === "select" ? (
                <select required={field.required} value={value} onChange={(event) => change(event.target.value)}>
                  <option value="">请选择</option>
                  {field.options?.map((item) => (
                    <option value={item} key={item}>
                      {item}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  required={field.required}
                  type={field.type === "number" ? "number" : "text"}
                  value={value}
                  onChange={(event) => change(event.target.value)}
                />
              )}
            </label>
          );
        })}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="primary-button" disabled={busy || !title.trim()}>
            保存任务
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function NewIssueModal({
  issueTypes,
  agents,
  busy,
  onClose,
  onSubmit,
  onCreateType,
  onAddType,
}: {
  issueTypes: IssueType[];
  agents: DailyAgent[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: { title: string; description: string; typeId: string; agentId?: string }) => Promise<void>;
  onCreateType: (name: string) => Promise<{ id: string }>;
  onAddType: (action: () => Promise<void>) => Promise<boolean>;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedTypeId, setTypeId] = useState("");
  const [selectedAgentId, setAgentId] = useState<string>();
  const agentId = selectedAgentId ?? agents[0]?.id ?? "";
  const [newType, setNewType] = useState("");
  const typeId = selectedTypeId || issueTypes[0]?.id || "";

  return (
    <Modal title="新建 Issue" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onSubmit({
            title: title.trim(),
            description: description.trim(),
            typeId,
            agentId: agentId || undefined,
          });
        }}
      >
        <label>
          标题
          <input data-initial-focus value={title} onChange={(event) => setTitle(event.target.value)} required />
        </label>
        <label>
          说明
          <textarea rows={4} value={description} onChange={(event) => setDescription(event.target.value)} required />
        </label>
        <label>
          任务类型
          <select value={typeId} onChange={(event) => setTypeId(event.target.value)} required>
            {issueTypes.length === 0 && <option value="">请先添加类型</option>}
            {issueTypes.map((type) => (
              <option value={type.id} key={type.id}>
                {type.name}
              </option>
            ))}
          </select>
        </label>
        <div className="inline-create">
          <input
            aria-label="新任务类型名称"
            value={newType}
            onChange={(event) => setNewType(event.target.value)}
            placeholder="新类型名称"
          />
          <button
            className="secondary-button"
            type="button"
            disabled={busy || !newType.trim()}
            onClick={() =>
              void onAddType(async () => {
                const created = await onCreateType(newType.trim());
                setTypeId(created.id);
                setNewType("");
              })
            }
          >
            添加类型
          </button>
        </div>
        <label>
          Agent
          <select value={agentId} onChange={(event) => setAgentId(event.target.value)}>
            <option value="">暂不指派</option>
            {agents.map((agent) => (
              <option value={agent.id} key={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            className="primary-button"
            disabled={busy || !typeId || !title.trim() || !description.trim()}
          >
            创建任务
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function SquadConfigModal({
  issue,
  agents,
  busy,
  onClose,
  onRun,
}: {
  issue: Issue;
  agents: DailyAgent[];
  busy: boolean;
  onClose: () => void;
  onRun: (issue: Issue, agentIds: string[], strategy: "sequential" | "parallel") => Promise<void>;
}) {
  const initialIds = issue.agentIds?.length ? issue.agentIds : issue.agentId ? [issue.agentId] : [];
  const [agentIds, setAgentIds] = useState(() => initialIds.filter((id) => agents.some((agent) => agent.id === id)));
  const [strategy, setStrategy] = useState<"sequential" | "parallel">(issue.squadStrategy ?? "parallel");
  return (
    <Modal title="配置 Agent 小组" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onRun(issue, agentIds, strategy);
        }}
      >
        <label>
          执行策略
          <select
            data-initial-focus
            value={strategy}
            onChange={(event) => setStrategy(event.target.value === "parallel" ? "parallel" : "sequential")}
          >
            <option value="parallel">并行</option>
            <option value="sequential">顺序（按选中先后）</option>
          </select>
        </label>
        <fieldset className="squad-agent-picker">
          <legend>参与 Agent</legend>
          {agents.length === 0 && <p className="empty-state">工作区暂无可用 Agent。</p>}
          {agents.map((agent) => {
            const index = agentIds.indexOf(agent.id);
            return (
              <label className="checkbox-label squad-agent-option" key={agent.id}>
                <input
                  type="checkbox"
                  checked={index >= 0}
                  onChange={() => {
                    setAgentIds((ids) => (index >= 0 ? ids.filter((id) => id !== agent.id) : [...ids, agent.id]));
                  }}
                />
                {agent.name}
                {index >= 0 && strategy === "sequential" && <span className="meta">第 {index + 1} 位</span>}
              </label>
            );
          })}
        </fieldset>
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="primary-button" disabled={busy || agentIds.length === 0}>
            启动小组执行
          </button>
        </div>
      </form>
    </Modal>
  );
}
