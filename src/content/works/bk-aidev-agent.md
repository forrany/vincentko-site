---
title: bk-aidev-agent
slug: bk-aidev-agent
tagline: 腾讯蓝鲸开源企业级 AI Agent「小鲸」的前端组件与交互能力贡献。
group: open-source
statusBadge: 开源贡献
featured: false
featuredOrder: 5
links:
  - label: GitHub 仓库
    url: https://github.com/TencentBlueKing/bk-aidev-agent
    primary: true
techStack: [Vue 3, TypeScript, AI Agent, Chat UI]
publishedAt: 2025-04-11
---

腾讯蓝鲸面向企业运维场景开源了 AI Agent 项目「小鲸」（`bk-aidev-agent`），我主要参与了前端对话组件与交互体验这一块的研发和开源维护。

在公开仓库里，这段时间主要推进了几个偏实用体验的改动：

- **分支会话（Fork）交互**：打通了从任意历史消息节点分叉新会话、保留上下文并快速切回原会话的完整链路，方便排查复杂问题时并行试探不同思路。
- **可嵌入的悬浮球与对话细节**：让小鲸悬浮球支持自定义大小与位置，补齐空会话重命名保护等边界体验，适配不同业务系统的接入样式。
- **二开文档与 Playground**：补充动态上下文、欢迎快捷按钮等交互示例，以及前后端二次开发指南，降低外部团队接入和定制的门槛。

这也是我在 AI-Ops 方向上长期投入的一条主线：比起单点 Demo，更在意怎么把 Agent 稳妥地揉进真实的工程工作台里。
