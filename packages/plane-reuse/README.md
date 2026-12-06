# Plane Reuse Layer

Daily 通过这个边界隔离引用 Plane 上游的类型和数据模型。这个包只承载参考和兼容代码，不放置 Daily 的 Agent、Evidence 或 Context Package 逻辑，也不属于 Daily 核心运行依赖。

当前复用目标：

- Plane `TBaseIssue` 和 `TIssue`
- Plane `IProject`
- Plane `IWorkspace`

`PlaneResourceStore` 将 Plane 的 Workspace 和 Project 响应转换成 Daily 桌面端使用的轻量资源摘要。

源文件位于 [`upstream/plane`](../../upstream/plane)。更新上游版本时先更新 subtree，再运行 Daily 的类型检查。
