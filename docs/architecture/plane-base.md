# Daily 的 Plane 源码基础

## 产品关系

Daily 和 Plane 是两个独立产品。

- Plane 保留项目、Workspace、成员、Work Item、状态、权限、编辑器和协作基础能力。
- Daily 提供桌面客户端入口、问题诊断、Agent、Run、Evidence、Context Package 和交付编排能力。
- Daily 可以连接 Plane 服务，也可以在后续阶段运行自己的服务部署。

Daily 不把 Agent 和 Evidence 逻辑写入 Plane 的基础对象。两套对象通过稳定的外部标识和同步事件关联。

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

第一阶段优先复用 Plane 的以下代码：

- `packages/types`
- `packages/constants`
- `packages/services`
- `packages/shared-state`
- `packages/editor`
- Plane Work Item、Project 和 Workspace 的数据访问模型

Daily 自有代码负责：

- Agent 和 Squad
- Runtime 和 Run
- Connector
- Evidence 和 Evidence Bundle
- Context Package
- 问题诊断和交付工作流
- Electron Main Process 和本地项目运行环境

当前 `packages/plane-reuse` 已建立类型复用边界，直接引用 `upstream/plane/packages/types` 的 `TIssue`、`IProject` 和 `IWorkspace`。Plane 的完整服务包和 UI 包会在 Daily 的 pnpm 工作区接线阶段接入。

## 许可证

Plane 源码采用 AGPL-3.0。Daily 复用或修改 Plane 源码时保留版权、许可证和对应的源代码提供义务。

## 当前状态

Plane 源码已经纳入 Daily 仓库，但 Daily 的桌面入口仍在逐步接入 Plane 的共享包。现阶段的独立 Runtime 和领域模型会继续保留，直到 Plane 类型、服务和 UI 复用边界完成迁移。
