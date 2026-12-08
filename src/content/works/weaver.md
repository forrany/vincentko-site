---
title: Weaver
slug: weaver
tagline: 把书签、开着舍不得关的标签页和随手便签，放回同一个 Chrome 新标签页。
group: product-fde
kind: product
statusBadge: Chrome 扩展 · 已上架
featured: true
featuredOrder: 1
cover: /works/weaver/cover.png
links:
  - label: 产品官网
    url: https://weavertab.work
    primary: true
  - label: Chrome 应用商店
    url: https://chromewebstore.google.com/detail/weaver/kplgjpmkepoonjoliohgeihakmaodlok
  - label: 36 秒演示
    url: https://youtu.be/mIKkNkEyK28
techStack: [TypeScript, Chrome Extension, Supabase, Cloudflare Pages, Waffo]
publishedAt: 2026-12-07
---

浏览器标签页一开就是几十个，书签栏越存越乱，随手记下的几句话转头又忘了放在哪。Weaver 是我自己每天都在用的解法：把书签、当前打开的标签页和临时便签，收进同一个新标签页里。

工作、学习和日常资料可以按空间隔开，手头开着的标签页直接拖进文件夹收起来，需要时搜一下就能拉回现场，不用在一排缩成小图标的标签里盲翻。

它默认纯本地运行，不强迫登录，网站图标也只取本机缓存，不往外面发请求。如果要在多台电脑之间接着用，免费版就能云同步一个空间；Pro 版补上了多端对象级合并和历史版本恢复，改乱了也能随时找回。

对我来说，这也是第一次把一个独立产品从头到尾跑通：除了扩展本体，自己接了 Supabase 数据同步、Waffo 订阅支付，还在 Cloudflare Pages 搭了官网，现在已经上架 Chrome 应用商店并持续迭代。
