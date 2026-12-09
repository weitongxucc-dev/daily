import { useState, type KeyboardEvent } from "react";
import type { Issue, View } from "../types";
import { Modal } from "./Modal";

export const views: Array<{ id: View; name: string; icon: string }> = [
  { id: "overview", name: "项目总览", icon: "▤" },
  { id: "issue", name: "任务", icon: "◈" },
  { id: "evidence", name: "证据", icon: "◇" },
  { id: "deliverable", name: "交付物", icon: "▧" },
];

type Command = { id: string; title: string; detail?: string; terms?: string; run: () => void };

export function CommandPalette({
  issues,
  onIssue,
  onView,
  onAction,
  canCreate,
  connected,
  onClose,
}: {
  issues: Issue[];
  onIssue: (issue: Issue) => void;
  onView: (view: View) => void;
  onAction: (action: "new" | "agents" | "settings") => void;
  canCreate: boolean;
  connected: boolean;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const commands: Command[] = [
    ...views.map((view) => ({ id: view.id, title: `打开${view.name}`, terms: view.id, run: () => onView(view.id) })),
    ...(canCreate ? [{ id: "new", title: "新建 Issue", terms: "new 创建 任务", run: () => onAction("new") }] : []),
    ...(connected
      ? [
          { id: "agents", title: "管理 Agent", terms: "agents 智能体", run: () => onAction("agents") },
          { id: "settings", title: "打开设置", terms: "settings connector", run: () => onAction("settings") },
        ]
      : []),
    ...issues.map((issue) => ({
      id: `issue:${issue.id}`,
      title: issue.title,
      detail: issue.id,
      terms: issue.type,
      run: () => onIssue(issue),
    })),
  ];
  const terms = query.trim().toLocaleLowerCase().split(/\s+/);
  const matches = commands.filter((command) => {
    const text = [command.title, command.detail, command.terms].join(" ").toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const selected = Math.min(activeIndex, matches.length - 1);

  function activate(command: Command) {
    onClose();
    command.run();
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !matches.length) return;
    if (event.key === "Enter") {
      event.preventDefault();
      activate(matches[selected]);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const index = (selected + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      setActiveIndex(index);
      document.getElementById(`command-option-${index}`)?.scrollIntoView({ block: "nearest" });
    }
  }

  return (
    <Modal title="命令与检索" onClose={onClose} className="command-palette">
      <input
        type="search"
        data-initial-focus
        aria-label="搜索命令或本地任务"
        placeholder="搜索命令、Issue 标题或编号…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={navigate}
        role="combobox"
        aria-expanded={matches.length > 0}
        aria-autocomplete="list"
        aria-controls="command-results"
        aria-activedescendant={selected >= 0 ? `command-option-${selected}` : undefined}
      />
      <ul className="command-results" id="command-results" role="listbox" aria-label="检索结果">
        {matches.map((command, index) => (
          <li
            key={command.id}
            id={`command-option-${index}`}
            role="option"
            aria-selected={index === selected}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => activate(command)}
          >
            {command.title}
            {command.detail && <code>{command.detail}</code>}
          </li>
        ))}
      </ul>
      {!matches.length && <p className="empty-state">没有匹配的命令或本地任务。</p>}
      <footer className="command-hint">
        <kbd>↑</kbd> <kbd>↓</kbd> 选择 <kbd>Enter</kbd> 打开 <kbd>Esc</kbd> 关闭
      </footer>
    </Modal>
  );
}
