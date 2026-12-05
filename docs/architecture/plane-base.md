# Daily 的 Plane 源码基础

## 产品关系

Daily 和 Plane 是两个独立产品。

- Plane 的源码和产品交互为 Daily 提供 Work Item、状态、协作和项目管理方面的参考。
- Daily 自己提供桌面客户端入口、Workspace、Issue、问题诊断、Agent、Run、Evidence、Context Package 和交付编排能力。
- Daily 可以在没有 Plane 服务的情况下独立运行。Plane 连接属于可选同步能力。

Daily 不把核心 Agent 和 Evidence 逻辑写入 Plane。启用连接器后，两套对象通过稳定的外部标识和同步事件关联。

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

第一阶段优先借鉴或选择性复用 Plane 的以下代码和设计：

- `packages/types`
- `packages/constants`
- `packages/services`
- `packages/shared-state`
- `packages/editor`
- Plane Work Item、Project 和 Workspace 的对象与交互模型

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

Plane 源码已经纳入 Daily 仓库，作为参考和可复用代码来源。Daily 的本地 Runtime 和领域模型是主路径，Plane adapter 只在用户主动启用同步时工作。
