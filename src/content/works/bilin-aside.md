---
title: 比邻·Aside
slug: bilin-aside
tagline: 面向留学顾问与内容团队的本地优先桌面 AI Agent 工作台。
group: product-fde
kind: fde
statusBadge: FDE 商业交付 · 闭源
featured: true
featuredOrder: 2
cover: /works/bilin-aside/cover.png
links: []
techStack: [Tauri v2, Next.js 15, FastAPI, SQLite, Desktop AI Agent]
publishedAt: 2026-12-08
---

很多业务团队想把 AI 用进日常工作，但真落地时往往卡在两件事上：文件都在本地硬盘里，直接往云端网页传既麻烦又不放心；通用聊天框又不懂行业流程，每次都得从头调教。

比邻·Aside 就是顺着这个实际痛点做出来的桌面端。它是一个本地优先的 AI Agent 工作台，不用注册账号，也不用把资料交出去，文档、对话记录和生成的产物全都留在用户自己的电脑上。模型推理既可以接本地的 Ollama / Rapid-MLX，也可以填自己的云端 Key（BYOK）按需切换。

在这个项目里，我从一线业务需求出发，把产品形态、桌面端交互、业务技能插件，一直做到三端打包与自动更新：

- **本地文件与 Artifact 工作台**：直接读写 DOCX、XLSX、PPTX、PDF 等本地目录文件，支持多会话后台并行执行、长上下文自动压缩，以及复杂任务下的多子 Agent 协作。
- **贴合业务场景的内置工作流**：把美本申请咨询、公众号选题与正文写作拆成可独立升级的技能插件，并接入会议录音转写与双模型纪要核对，让顾问能直接拿到可交付的报告与文稿。
- **开箱即用的桌面交付**：基于 Tauri v2 + Next.js + FastAPI + 本地 SQLite 构建，覆盖 macOS、Windows 与 Linux，配合签名校验与静默自动更新，减少团队的维护成本。

目前产品已经在比邻团队内部投入日常使用，属于闭源商业交付，这里仅展示公开的产品界面与能力概览。
