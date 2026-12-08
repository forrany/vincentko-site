---
title: Taobao Auto Clicker
slug: taobao-auto-clicker
tagline: 支持可视化点选目标元素和精确到秒定时点击的淘宝／天猫油猴脚本。
group: open-source
statusBadge: 开源脚本
featured: false
featuredOrder: 4
links:
  - label: GitHub 仓库
    url: https://github.com/forrany/taobao-auto-clicker
    primary: true
techStack: [JavaScript, Tampermonkey, Userscript]
publishedAt: 2024-11-02
---

写这个小工具的初衷很直接：大促抢券、准点下单时，总不能一直盯着表手工狂点，而现成脚本大多要自己打开 DevTools 抠 CSS 选择器，门槛偏高。

于是做了一个带轻量悬浮面板的油猴脚本：

- **点一下就能选目标**：开启可视化选择模式后，鼠标移到按钮上会自动高亮，点击即可生成可用的 CSS 选择器，也支持手动微调。
- **到点自动触发与收尾**：支持精确到秒的定时启动、高频重试和随时启停；中途刷新页面会自动恢复状态，按钮变成「去使用」时则自动停手。

算是一个解决个人刚需的周末小项目，代码以 MIT 协议开源，也同步发布到了 Greasy Fork。
