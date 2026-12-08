---
title: Awesome-Ollama-Server
slug: awesome-ollama-server
tagline: 批量探测 Ollama 节点可用性、延迟与生成速度（TPS）的双语监控台。
group: open-source
statusBadge: 开源 · 391+ Star
featured: true
featuredOrder: 3
links:
  - label: GitHub 仓库
    url: https://github.com/forrany/Awesome-Ollama-Server
    primary: true
  - label: 在线体验
    url: https://ollama.vincentko.top/
techStack: [Next.js 14, TypeScript, Tailwind CSS, Ollama, Vercel]
publishedAt: 2025-02-24
---

之前折腾本地和公网上的 Ollama 推理服务时，最头疼的就是手头一堆节点地址，不知道哪些还活着、挂着什么模型、实际吐字速度怎么样。每次手动 `curl` 一遍太费劲，就顺手写了这个 Web 控制台。

它把服务探测和基准测试合在了一起：

- **批量检测与模型盘点**：一次导入多个节点，实时拉回在线状态和可用模型清单，支持结果导出与按模型筛选。
- **真实性能对比**：不只看能不能连上，还会实测响应延迟和每秒生成 Token 数（TPS），方便按速度排序挑出能打的节点。
- **双语响应式界面**：基于 Next.js 14 和 `next-intl` 实现中英文一键切换，手机和桌面都能直接看。

项目开源后在 GitHub 收获了 390+ Star，在线演示站也一直保持运行，方便随时测一测手边的 Ollama 服务。
