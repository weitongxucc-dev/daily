# Plane 参考与隔离边界

## 产品关系

Daily、Plane 和 Multica 是三个独立产品。

- Plane 的源码和产品交互为 Daily 提供 Work Item、状态、协作和项目管理方面的参考。
- Daily 自己提供桌面客户端入口、Workspace、Issue、问题诊断、Agent、Run、Evidence、Context Package 和交付编排能力。
- Daily 可以在没有 Plane 服务的情况下独立运行。Plane 不属于 Daily 当前核心路径或 MVP 验收。

Plane API、Webhook、导入、同步和回写属于未来单独评审的外部集成候选。Daily 的本地对象始终是权威记录。

## 源码组织

官方 Plane `preview` 分支以 Git subtree 放在 `upstream/plane`。Daily 的独立实现放在顶层 `apps`、`packages` 和 `docs` 中。

当前上游基线：

```text
Plane branch: preview
Plane commit: 3ad2c27
```

更新上游源码使用：

```bash
git fetch plane-upstream preview
git subtree pull --prefix=upstream/plane plane-upstream preview --squash
```

## 复用边界

当前允许借鉴 Plane 的以下代码和设计作为研究材料：

- `packages/types`
- `packages/constants`
- `packages/services`
- `packages/shared-state`
- `packages/editor`
- Plane Work Item、Project 和 Workspace 的对象与交互模型

这些内容不能改变 Daily 的领域模型、启动路径和测试验收。Plane 代码只允许通过隔离包被引用。

Daily 自有代码负责：

- Agent 和 Squad
- Runtime 和 Run
- Connector
- Evidence 和 Evidence Bundle
- Context Package
- 问题诊断和交付工作流
- Electron Main Process 和本地项目运行环境

当前 `packages/plane-reuse` 已建立类型复用边界，直接引用 `upstream/plane/packages/types` 的 `TIssue`、`IProject` 和 `IWorkspace`。Daily 的本地领域对象和 UI 不要求 Plane 服务包运行。

## 许可证

Plane 源码采用 AGPL-3.0。Daily 复用或修改 Plane 源码时保留版权、许可证和对应的源代码提供义务。

## 当前状态

Plane 源码已经纳入 Daily 仓库，作为参考和隔离兼容代码来源。`packages/plane-adapter` 与 `packages/plane-reuse` 不属于 Daily 核心闭环。除非未来完成单独的产品、许可证、安全和验收评审，否则不得把它们写入默认入口或开发主线。
