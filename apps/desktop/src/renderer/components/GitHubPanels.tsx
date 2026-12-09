import { useState } from "react";
import type { DeliveryArtifact, DeliveryVerification, GitHubDeliveryInput, Issue } from "../types";
import { displayStatus } from "../utils";
import { Modal } from "./Modal";

export function GitHubDeliveryPanel({
  issue,
  source,
  artifacts,
  verifications,
  busy,
  onRun,
  onConfigure,
}: {
  issue: Issue;
  source: GitHubSourceConfig;
  artifacts: DeliveryArtifact[];
  verifications: DeliveryVerification[];
  busy: boolean;
  onRun: (input: GitHubDeliveryInput) => Promise<boolean> | undefined;
  onConfigure: () => void;
}) {
  const repository = source.configured ? source.repository : undefined;
  const branch = `daily/${issue.id.toLowerCase()}`;
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3>GitHub 交付</h3>
          <p>{repository ? `${repository} · 写入须经批准` : "配置 GitHub 来源后可使用交付能力。"}</p>
        </div>
      </div>
      {repository && (
        <div className="panel-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={onConfigure}>
            配置交付动作
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={busy}
            onClick={() =>
              void onRun({ capability: "create_branch", repository, branch, baseRef: source.ref ?? "main" })
            }
          >
            申请创建分支
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={busy}
            onClick={() => void onRun({ capability: "get_checks", repository, ref: source.ref ?? "main" })}
          >
            读取 CI 检查
          </button>
        </div>
      )}
      <div className="delivery-record-list">
        {artifacts.map((item) => (
          <div className="delivery-record" key={item.id}>
            <div>
              <strong>{item.name}</strong>
              <small>{item.uri}</small>
            </div>
            <span className="type-chip">{item.kind}</span>
          </div>
        ))}
        {verifications.map((item) => (
          <div className="delivery-record" key={item.id}>
            <div>
              <strong>{item.kind}</strong>
              <small>{item.summary}</small>
            </div>
            <span className="issue-status" data-status={item.status}>
              <i />
              {displayStatus(item.status)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function GitHubDeliveryModal({
  issue,
  source,
  busy,
  onClose,
  onSubmit,
}: {
  issue: Issue;
  source: GitHubSourceConfig;
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: GitHubDeliveryInput) => Promise<void>;
}) {
  const repository = source.repository ?? "";
  const branch = `daily/${issue.id.toLowerCase()}`;
  const [capability, setCapability] = useState<GitHubDeliveryInput["capability"]>("create_pull_request");
  const [branchName, setBranchName] = useState(branch);
  const [baseRef, setBaseRef] = useState(source.ref ?? "main");
  const [title, setTitle] = useState(issue.title);
  const [body, setBody] = useState(issue.description);
  const [head, setHead] = useState(branch);
  const [ref, setRef] = useState(source.ref ?? "main");
  return (
    <Modal title="配置 GitHub 交付" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const common = { capability, repository };
          const input =
            capability === "create_branch"
              ? { ...common, branch: branchName.trim(), baseRef: baseRef.trim() }
              : capability === "create_pull_request"
                ? { ...common, title: title.trim(), body, head: head.trim(), base: baseRef.trim() }
                : { ...common, ref: ref.trim() };
          void onSubmit(input);
        }}
      >
        <p className="modal-copy">创建分支和 Pull Request 须在执行记录中批准。</p>
        <label>
          目标仓库
          <input value={repository} readOnly />
        </label>
        <label>
          动作
          <select
            data-initial-focus
            value={capability}
            onChange={(event) => setCapability(event.target.value as GitHubDeliveryInput["capability"])}
          >
            <option value="create_branch">创建分支</option>
            <option value="create_pull_request">创建 Pull Request</option>
            <option value="get_checks">读取 CI 检查</option>
          </select>
        </label>
        {capability === "create_branch" && (
          <label>
            新分支
            <input value={branchName} onChange={(event) => setBranchName(event.target.value)} required />
          </label>
        )}
        {capability === "create_pull_request" && (
          <>
            <label>
              标题
              <input value={title} onChange={(event) => setTitle(event.target.value)} required />
            </label>
            <label>
              说明
              <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={4} />
            </label>
            <label>
              来源分支
              <input value={head} onChange={(event) => setHead(event.target.value)} required />
            </label>
          </>
        )}
        {capability === "get_checks" ? (
          <label>
            引用
            <input value={ref} onChange={(event) => setRef(event.target.value)} required />
          </label>
        ) : (
          <label>
            基准引用
            <input value={baseRef} onChange={(event) => setBaseRef(event.target.value)} required />
          </label>
        )}
        <div className="modal-actions">
          <button className="secondary-button" type="button" onClick={onClose}>
            取消
          </button>
          <button className="primary-button" type="submit" disabled={busy || !repository}>
            {capability === "get_checks" ? "读取检查" : "提交审批"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function GitHubSourceModal({
  source,
  busy,
  onClose,
  onSave,
}: {
  source: GitHubSourceConfig;
  busy: boolean;
  onClose: () => void;
  onSave: (input: { repository: string; ref?: string; baseUrl?: string }) => Promise<void>;
}) {
  const [repository, setRepository] = useState(source.repository ?? "");
  const [ref, setRef] = useState(source.ref ?? "main");
  const [baseUrl, setBaseUrl] = useState(source.baseUrl ?? "https://api.github.com");
  return (
    <Modal title="配置 GitHub 调研来源" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onSave({
            repository: repository.trim(),
            ref: ref.trim() || undefined,
            baseUrl: baseUrl.trim() || undefined,
          });
        }}
      >
        <p className="modal-copy">调研使用只读连接器，认证由本机主进程管理。</p>
        <label>
          仓库
          <input
            data-initial-focus
            value={repository}
            onChange={(event) => setRepository(event.target.value)}
            placeholder="owner/repository"
            required
          />
        </label>
        <label>
          分支或引用
          <input value={ref} onChange={(event) => setRef(event.target.value)} />
        </label>
        <label>
          API 地址
          <input type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} />
        </label>
        <div className="modal-actions">
          <button className="secondary-button" type="button" onClick={onClose}>
            取消
          </button>
          <button className="primary-button" type="submit" disabled={busy || !repository.trim()}>
            保存来源
          </button>
        </div>
      </form>
    </Modal>
  );
}
