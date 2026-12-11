import { useEffect, useState } from "react";
import type { AgentFormInput, ConnectorStatus, Desktop } from "../types";
import { Modal } from "./Modal";

export function SettingsModal({
  desktop,
  onConnectorsChanged,
  settings,
  health,
  connectors,
  busy,
  onClose,
  onSave,
  onHealthCheck,
}: {
  desktop: Desktop;
  onConnectorsChanged: () => Promise<void>;
  settings: ReaCliSettings;
  health?: ReaHealthStatus;
  connectors?: ConnectorStatus[];
  busy: boolean;
  onClose: () => void;
  onSave: (input: Parameters<Desktop["configureReaCli"]>[0]) => Promise<void>;
  onHealthCheck: () => Promise<boolean>;
}) {
  const [command, setCommand] = useState(settings.command ?? "");
  const [args, setArgs] = useState(settings.args.join("\n"));
  const [cwd, setCwd] = useState(settings.cwd ?? "");
  const [timeoutMs, setTimeoutMs] = useState(String(settings.timeoutMs ?? 120_000));
  const [maxOutputBytes, setMaxOutputBytes] = useState(String(settings.maxOutputBytes ?? 8 * 1024 * 1024));

  return (
    <Modal title="本机连接器设置" onClose={onClose}>
      <div className="connector-status-list">
        <h2>Connector Gateway</h2>
        {!connectors?.length && (
          <p className="empty-state">{connectors ? "网关未返回连接器。" : "尚未获取网关状态。"}</p>
        )}
        {connectors?.map((connector) => (
          <div className="connector-status-row" key={connector.id}>
            <div>
              <strong>{connector.name}</strong>
              <small>
                {connector.id} · {connector.kind}
              </small>
              <ul>
                {connector.capabilities.map((capability) => (
                  <li key={capability.name}>
                    <code>{capability.name}</code> · {capability.access}
                    {capability.requiresApproval && " · 须审批"}
                  </li>
                ))}
              </ul>
            </div>
            <span className={`source-status ${connector.ok ? "ready" : "unconfigured"}`}>
              {connector.ok ? "就绪" : "不可用"}
            </span>
          </div>
        ))}
      </div>
      <McpSettings desktop={desktop} changed={onConnectorsChanged} />
      <form aria-labelledby="rea-heading"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave({
            command: command.trim(),
            args: args
              .split("\n")
              .map((item) => item.trim())
              .filter(Boolean),
            cwd: cwd.trim() || undefined,
            timeoutMs: Number(timeoutMs),
            maxOutputBytes: Number(maxOutputBytes),
          });
        }}
      >
        <h2 id="rea-heading">REA CLI</h2>
        <p className="modal-copy">配置本机可执行文件。请通过设备侧的凭据配置提供密钥，命令与参数仅填写非敏感值。</p>
        <label>
          命令
          <input
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            placeholder="/opt/rea/bin/rea"
            required
          />
        </label>
        <label>
          参数 <span className="label-hint">每行一个</span>
          <textarea rows={3} value={args} onChange={(event) => setArgs(event.target.value)} />
        </label>
        <label>
          工作目录 <span className="label-hint">可选</span>
          <input value={cwd} onChange={(event) => setCwd(event.target.value)} />
        </label>
        <div className="form-grid">
          <label>
            超时（毫秒）
            <input
              type="number"
              min="1"
              value={timeoutMs}
              onChange={(event) => setTimeoutMs(event.target.value)}
              required
            />
          </label>
          <label>
            输出上限（字节）
            <input
              type="number"
              min="1"
              value={maxOutputBytes}
              onChange={(event) => setMaxOutputBytes(event.target.value)}
              required
            />
          </label>
        </div>
        {health && (
          <p className="modal-health" data-ok={health.ok}>
            {health.ok ? "REA 健康检查通过" : "REA 健康检查未通过"} · {health.checkedAt}
          </p>
        )}
        <div className="modal-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={() => void onHealthCheck()}>
            检查健康状态
          </button>
          <button className="primary-button" type="submit" disabled={busy || !command.trim()}>
            保存设置
          </button>
        </div>
      </form>
    </Modal>
  );
}

function McpSettings({ desktop, changed }: { desktop: Desktop; changed: () => Promise<void> }) {
  const [tools, setTools] = useState<Awaited<ReturnType<Desktop["listMcpTools"]>>>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    desktop.listMcpTools().then((rows) => { if (active) setTools(rows); })
      .catch(() => { if (active) setError("无法读取工具配置"); });
    return () => { active = false; };
  }, [desktop]);

  async function save(update: () => ReturnType<Desktop["listMcpTools"]>, form?: HTMLFormElement) {
    setPending(true);
    setError("");
    try {
      setTools(await update());
      form?.reset();
      await changed();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败");
    } finally {
      setPending(false);
    }
  }
  return <section>
    <h2 id="mcp-heading">MCP 审查工具</h2>
    <p>添加服务提供的只读工具，再到 Agent 设置中分配。执行时仅发送下列固定参数。</p>
    {tools.map((tool) => <div key={tool.id} className="connector-status-row">
      <div>
        <strong>{tool.name}</strong>
        <small>{tool.tool} · {tool.enabled ? "已启用" : "已停用"}</small>
        <details><summary>查看配置</summary><p>{tool.url}</p><pre>{JSON.stringify(tool.args, null, 2)}</pre></details>
      </div>
      <button type="button" disabled={pending} onClick={() => void save(() => desktop.toggleMcpTool(tool.id, !tool.enabled))}>
        {tool.enabled ? "停用" : "启用"}
      </button>
    </div>)}
    <form aria-labelledby="mcp-heading" onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      void save(() => desktop.addMcpTool({ name: String(data.get("name")), url: String(data.get("url")),
        tool: String(data.get("tool")), args: JSON.parse(String(data.get("args"))) }), form);
    }}>
      <label>显示名称<input required name="name" maxLength={128} /></label>
      <label>Streamable HTTP 地址<input required name="url" type="url" /></label>
      <label>工具名<input required name="tool" /></label>
      <label>发送给服务的 JSON 参数<textarea required name="args" defaultValue="{}" /></label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary-button" disabled={pending}>验证并添加工具</button>
    </form>
  </section>;
}

const fallbackConnectors = [
  { id: "local-files", name: "本地文件" },
  { id: "rea", name: "REA 分析" },
];
type SaveAgent = (input: AgentFormInput, agentId?: string) => Promise<boolean>;

export function AgentManagerModal({
  agents,
  connectors,
  busy,
  onClose,
  onSubmit,
}: {
  agents: DailyAgent[];
  connectors: ConnectorStatus[];
  busy: boolean;
  onClose: () => void;
  onSubmit: SaveAgent;
}) {
  const [editing, setEditing] = useState<DailyAgent>();
  const [formKey, setFormKey] = useState(0);
  const available = connectors.length ? connectors : fallbackConnectors;

  return (
    <Modal title="管理 Agent" onClose={onClose}>
      <div className="agent-list">
        {agents.length === 0 && <p className="empty-state">当前工作区暂无 Agent。</p>}
        {agents.map((agent) => (
          <div className="agent-list-row" key={agent.id}>
            <div>
              <strong>{agent.name}</strong>
              <small>{agent.connectorIds.join("、") || "未配置连接器"}</small>
            </div>
            <button className="text-button" type="button" disabled={busy} onClick={() => setEditing(agent)}>
              编辑
            </button>
          </div>
        ))}
      </div>
      <div className="agent-form-heading">
        <h2>{editing ? `编辑 ${editing.name}` : "新 Agent"}</h2>
        {editing && (
          <button className="text-button" type="button" disabled={busy} onClick={() => setEditing(undefined)}>
            新建 Agent
          </button>
        )}
      </div>
      <AgentForm
        key={editing?.id ?? formKey}
        editing={editing}
        available={available}
        busy={busy}
        onSubmit={async (input, id) => {
          if (await onSubmit(input, id)) {
            setEditing(undefined);
            setFormKey((current) => current + 1);
            return true;
          }
          return false;
        }}
      />
    </Modal>
  );
}

function AgentForm({
  editing,
  available,
  busy,
  onSubmit,
}: {
  editing?: DailyAgent;
  available: Array<{ id: string; name: string; ok?: boolean }>;
  busy: boolean;
  onSubmit: SaveAgent;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [instructions, setInstructions] = useState(editing?.instructions ?? "");
  const [selection, setSelection] = useState(editing?.connectorIds);
  const [provider, setProvider] = useState(editing?.model?.provider ?? "");
  const [model, setModel] = useState(editing?.model?.model ?? "");
  const [temperature, setTemperature] = useState(editing?.model?.temperature?.toString() ?? "");
  const [maxTokens, setMaxTokens] = useState(editing?.budget?.maxTokens?.toString() ?? "");
  const [access, setAccess] = useState<DailyAgent["access"]>(editing?.access ?? "workspace");
  const [approval, setApproval] = useState<DailyAgent["approvalPolicy"]["default"]>(
    editing?.approvalPolicy.default ?? "none",
  );
  const [highRiskActions, setHighRiskActions] = useState(editing?.approvalPolicy.highRiskActions.join(", ") ?? "");
  const [allowIssues, setAllowIssues] = useState(editing?.approvalPolicy.allowAgentToCreateIssues ?? false);
  const defaultConnector =
    available.find((item) => item.id === "local-files") ?? available.find((item) => item.ok) ?? available[0];
  const connectorIds = selection ?? (defaultConnector ? [defaultConnector.id] : []);
  const options = [
    ...available,
    ...connectorIds
      .filter((id) => !available.some((item) => item.id === id))
      .map((id) => ({ id, name: id, ok: false })),
  ];

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(
          {
            name: name.trim(),
            description: description.trim() || undefined,
            instructions,
            connectorIds,
            model:
              provider.trim() && model.trim()
                ? {
                    provider: provider.trim(),
                    model: model.trim(),
                    temperature: temperature ? Number(temperature) : undefined,
                  }
                : undefined,
            budget: maxTokens ? { ...editing?.budget, maxTokens: Number(maxTokens) } : editing?.budget,
            access,
            approvalPolicy: {
              default: approval,
              highRiskActions: highRiskActions
                .split(/[,，]/)
                .map((item) => item.trim())
                .filter(Boolean),
              allowAgentToCreateIssues: allowIssues,
            },
          },
          editing?.id,
        );
      }}
    >
      <label>
        名称
        <input value={name} onChange={(event) => setName(event.target.value)} required />
      </label>
      <label>
        说明 <span className="label-hint">可选</span>
        <input value={description} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <label>
        执行指令
        <textarea rows={4} value={instructions} onChange={(event) => setInstructions(event.target.value)} required />
      </label>
      <fieldset>
        <legend>连接器</legend>
        <div className="form-grid">
          {options.map((item) => (
            <label className="checkbox-label" key={item.id}>
              <input
                type="checkbox"
                checked={connectorIds.includes(item.id)}
                onChange={() =>
                  setSelection(
                    connectorIds.includes(item.id)
                      ? connectorIds.filter((id) => id !== item.id)
                      : [...connectorIds, item.id],
                  )
                }
              />
              {item.name}
              {item.ok === false && <span className="meta">不可用</span>}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="form-grid">
        <label>
          模型提供方
          <input
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
            required={Boolean(model.trim())}
          />
        </label>
        <label>
          模型名称
          <input value={model} onChange={(event) => setModel(event.target.value)} required={Boolean(provider.trim())} />
        </label>
        <label>
          采样温度
          <input
            type="number"
            min="0"
            max="2"
            step="0.1"
            value={temperature}
            onChange={(event) => setTemperature(event.target.value)}
          />
        </label>
        <label>
          Token 上限
          <input type="number" min="1" value={maxTokens} onChange={(event) => setMaxTokens(event.target.value)} />
        </label>
        <label>
          访问范围
          <select value={access} onChange={(event) => setAccess(event.target.value as DailyAgent["access"])}>
            <option value="owner_only">仅所有者</option>
            <option value="workspace">工作区</option>
            <option value="selected_members">指定成员</option>
          </select>
        </label>
        <label>
          默认审批
          <select
            value={approval}
            onChange={(event) => setApproval(event.target.value as DailyAgent["approvalPolicy"]["default"])}
          >
            <option value="none">默认无需审批</option>
            <option value="human">人工审批</option>
            <option value="rule">按规则审批</option>
          </select>
        </label>
      </div>
      <label>
        高风险动作 <span className="label-hint">逗号分隔</span>
        <input value={highRiskActions} onChange={(event) => setHighRiskActions(event.target.value)} />
      </label>
      <label className="checkbox-label">
        <input type="checkbox" checked={allowIssues} onChange={(event) => setAllowIssues(event.target.checked)} />
        允许该 Agent 创建 Issue
      </label>
      <div className="modal-actions">
        {connectorIds.length === 0 && <span className="meta">请至少选择一个连接器</span>}
        <button
          className="primary-button"
          type="submit"
          disabled={busy || !name.trim() || !instructions.trim() || !connectorIds.length}
        >
          {editing ? "保存 Agent" : "创建 Agent"}
        </button>
      </div>
    </form>
  );
}
