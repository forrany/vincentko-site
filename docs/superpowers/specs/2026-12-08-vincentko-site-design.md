# `vincentko.top`（闻｜言）新个人站点设计文档

- 日期：2026-12-08
- 状态：已获作者批准定稿（2026-12-08）
- 作者与站主：Vincent Ko（`forrany` / `@im_vincent_ko`）
- 仓库规划：新建 GitHub 公开仓库（如 `forrany/vincentko-site`），建仓后本设计文档同步提交至 `docs/superpowers/specs/2026-12-08-vincentko-site-design.md`

---

## 1. 背景与目标（Intent & Why）

当前个人博客 `vincentko.top` 运行在腾讯云广州轻量机（`GuangZhou-VPS`，1.7 GB 内存 + 4 GB Swap）上的 Halo 2 + PostgreSQL 15 容器中，内存占用高且现已停机。与此同时，站主对外身份已明确为四位一体的构建者：

- 前端 / 大数据与 AI-Ops 工程师
- 独立产品作者（[Weaver](https://weavertab.work/) Chrome 新标签页扩展）
- Forward-Deployed Engineer（FDE，代表交付：比邻·Aside 桌面 AI Agent）
- 开源作者与贡献者（`Awesome-Ollama-Server`、`taobao-auto-clicker`、`TencentBlueKing/bk-aidev-agent`）

新站需要稳定承接 Weaver 宣发期的深度工程与产品长文（Waffo 支付复盘、多 Agent 协作发版管线、产品取舍、`feat/ai-organize` 开发连载），同时把个人作品与日常随想整合进一个零重服务器运维、近零成本、具有鲜明个人审美的长期主场。

### 目标（Goals）
1. **零服务器运维与近零成本**：撤离自建 Halo 容器，主站托管于 Cloudflare Pages，彻底消除小内存 VPS 宕机隐患。
2. **有辨识度的极简视觉与信息架构**：融合 `innei.in`（Yohaku/Shiro）的纸张留白排印美学与 `guizang.ai` 的首页作品权重，访客首屏即可同时看到核心作品与最新深度思考。
3. **随想站内原生呈现且抗单点故障**：在站内提供风格统一的「随想」栏目与首页近况区，后台复用另一台机器上已部署的 Blinko 作为公开随想数据源，通过 Cloudflare Pages Function + KV 缓存兜底，确保 Blinko 离线时主站不白屏。
4. **旧站公开文章与链接 100% 无损迁移**：从 `GuangZhou-VPS:/root/halo2/db`（PostgreSQL 15.4，最新至 2026-08-27）只读导出全部公开已发布文章、原始 `slug`、元数据与 1.8 MB 本地附件，完整保留 `/archives/<slug>`、`/upload/*` 与 RSS 订阅链路。
5. **高效写作与 Agent 协同友好**：长文与作品以 Markdown/MDX 存在 Git 仓库，支持本地与多 Agent 协同起草，推送即自动预览与发布。

### 非目标（Non-Goals）
- 不自建 CMS 后端、评论数据库或用户登录体系。
- 首期不做全站中英文双语界面切换（仅支持单篇文章按需以英文发布）。
- 首期不做站内点赞计数、阅读量统计或独立留言板。
- 首期不在个人站内嵌重型交互式 AI Demo 或播客播放器。

### 反目标（Anti-Goals）
- **避免模板撞脸感**：不直接套用未深度定制的现成博客主题。
- **避免断链与数据泄漏**：不破坏已有 `/archives/<slug>`、`/upload/*` 与 GitHub README 同步链路；严格禁止将 Halo 私密/内部文章或未发布草稿提交进公开 Git 仓库。
- **避免级联故障**：Blinko 实例延迟或宕机绝不能拖垮主站首屏或导致随想页报错。
- **避免过度堆砌**：不引入冗余运行时、花哨粒子动效或第三方统计挂件。

---

## 2. 现有资产与约束（已只读核实）

1. **旧 Halo 2 数据源（`GuangZhou-VPS`，`175.178.187.22`）**：
   - 数据库：`/root/halo2/db`（PostgreSQL 15.4，64 MB，最后更新 `2026-08-27`，容器已停止但数据完整）。
   - 本地附件：`/root/halo2/halo2/attachments/upload/`（1.8 MB，原站点路径 `/upload/...`）。
   - 外部图床：多数旧文图片托管于腾讯云 COS（`pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com`），已确认**长期保留**；已知 `Vibe-Coding` 一文存在 `undefinedtaishan.jpeg` 拼错路径需在迁移时修复。
   - 不复用 2025-12 `/root/halo2/astro-blog/` 中的半成品迁移文件（缺 2026 年新文且部分 slug 被改写），改由 Postgres 15.4 只读全量干净重导。
2. **域名与 DNS 现状**：
   - `vincentko.top` 当前托管于 DNSPod（`maggie.dnspod.net` / `colt.dnspod.net`），根域名 `A -> 175.178.187.22`。
   - 已确认存在子域名 `ollama.vincentko.top`（`CNAME -> cname.vercel-dns.com.`）及 `google-site-verification` TXT 记录，无 MX 邮局记录。
   - 已确认可将 `vincentko.top` DNS 迁入 Cloudflare，与 `weavertab.work` 统一管理。
3. **GitHub 主页自动同步链路**：
   - `github.com/forrany/forrany/.github/workflows/blog-post-workflow.yml` 当前每小时拉取 `http://feed.vincentko.top/` 更新 README 最新文章列表。
4. **Blinko 实例**：
   - 独立机器运行，通过公网 HTTPS 提供 `POST /api/v1/note/public-list`；已确认**全量公开笔记同步，且仅需在 Cloudflare 侧缓存文本 JSON**（不需额外图片代理/R2 转存）。

---

## 3. 备选方案与最终选型（Approaches）

前期已排除仍需重型 VPS 的方案（如 `Mix Space + Shiro/Yohaku` 依赖 NestJS + MongoDB + Redis，且 Yohaku Web 需赞助、Shiro 仅维护），对比了三套轻量方案：

| 方案 | 核心架构 | Blinko 随想机制 | 权衡结论 |
| --- | --- | --- | --- |
| **方案 A（已选定）** | **Astro 5 定制极简主题 + Cloudflare Pages** | 同项目 Pages Function + Cloudflare KV 缓存容灾 | 首屏极快、零服务器运维、视觉完全自主定制、与 Weaver 官网共用 Cloudflare 体系且无免费版商业引流限制。 |
| 方案 B | Next.js (App Router) + Vercel | Server Component 原生 ISR | React/Motion 动效上限高，但需多维护一个平台，Vercel Hobby 有商业条款灰区，国内直连稳定性弱于 Cloudflare。 |
| 方案 C | 开源 Astro 现成主题 + GitHub Pages | GitHub Actions 定时任务重建 | 起步最快，但模板感重，且缺边缘层导致随想更新机制粗糙。 |

**最终决策**：采用 **方案 A（Astro 5 定制极简主题 + Cloudflare Pages）**。

---

## 4. 站点信息架构与页面设计

### 4.1 品牌与语言策略
- **站点名称**（我的默认建议）：中文主名沿用旧站「**闻｜言**」，英文标识 `Vincent Ko`（与 GitHub / X 个人号统一）。
- **语言策略（已确定）**：中文为主，全站 UI 默认中文；文章支持 frontmatter `lang: "zh" | "en"`，英文文章展示轻量 `EN` 标签并适配 `<html lang="en">` 与排印。

### 4.2 全局导航与基础交互
- 顶部单行极简导航：站点标识（回首页） + `首页` · `作品` · `文章` · `随想` · `归档` · `关于` + 右侧 `⌘K` 全局搜索 + 浅色/石墨暗色切换。
- `⌘K` 搜索：基于构建期静态索引，秒搜全部文章标题、标签、正文与作品。

### 4.3 核心页面规格（明确以「个人数字主页 + 作品展示」为核心，而非单纯博客）
1. **首页（`/`）**
   - **Hero**：克制的构建者定位陈述（前端与 AI-Ops / 独立产品作者 / FDE）+ 精简社交与订阅入口（X `@im_vincent_ko`、GitHub `forrany`、RSS、公开邮箱 `im.vincentko@gmail.com`）+ 两个主 CTA（直达「查看全部作品」与「阅读文章」）。
   - **精选作品展示区（首屏视觉主角，吸收 `guizang.ai` 作品墙质感）**：
     - 不是纯文字外链，而是带视觉封面/截图、状态徽章与直达操作按钮的作品卡片区：
     - **头号主推宽幅卡 · Weaver**：展示真实产品视觉图（复用 `magic-tab` 已定稿高清截图/封面），标注「Chrome 扩展 · 已上架」，提供直达按钮（官网 `weavertab.work`、Chrome 商店安装、36 秒演示短片 `youtu.be/mIKkNkEyK28`、作品详情页）。
     - **精选次级卡 · 比邻·Aside**：标注「FDE 商业交付 · 闭源」，采用简洁产品图标/架构抽象卡片（严守 GitHub 主页公开边界，不放内部截图），说明跨平台桌面 AI Agent 端到端交付角色。
     - **精选次级卡 · Awesome-Ollama-Server**：标注「开源项目 · 391+ Star」，展示控制台界面预览，直达 GitHub 与 `ollama.vincentko.top` 在线体验。
   - **近期文章区**（吸收 `innei.in` 编号阅读列表）：最新 5 篇长文（编号、日期、标题、摘要、`EN` 标）。
   - **随想近况区**：原生渲染最近 3–5 条 Blinko 公开随想 +「全部随想」入口。
   - **极简页脚**：归档时间线、RSS、版权。
2. **作品墙（`/works`）与独立作品详情页（`/works/<slug>`）**：
   - 作为与「文章」「随想」并列（且在首页排第一优先级）的一等公民栏目，由类型化 Content Collection（`src/content/works/`）驱动；后续每做新产品或开源项目，只需新增一个 Markdown 文件即可自动同步到作品墙与首页精选。
   - **分组展示**：分为「独立产品与 FDE 商业交付」（Weaver、比邻·Aside）与「开源项目与社区贡献」（`Awesome-Ollama-Server`、`taobao-auto-clicker`、`TencentBlueKing/bk-aidev-agent`），支持按类型标签筛选。
   - **作品详情页（`/works/<slug>`）**：每个重要作品拥有独立展示页，承载「为什么做 / 核心特性 / 截图或视频展示 / 技术栈 / 外链入口」，并**自动聚合关联该作品的技术复盘长文与开发连载**（通过文章 frontmatter `relatedWork` 双向打通，实现「看文章进产品、看产品读复盘」闭环）。
3. **文章页（`/posts`）与归档时间线（`/timeline`）**：`/posts` 支持按标签/分类轻筛选（同时提供 `/tags/[tag]` 与 `/categories/[category]` 路由，避免旧站分类标签外链 404）；`/timeline` 参考 Innei 按年份/季节展示写作轨迹。
4. **文章详情页（`/archives/<slug>`）**：
   - 直接沿用 `/archives/<slug>` 作为规范永久链接，零重定向保住所有历史外链与 GitHub README 索引。
   - 单栏读宽约 `680px`，桌面端低干扰目录（TOC）、代码高亮与一键复制、图片灯箱（外部 COS 图片统一加 `referrerpolicy="no-referrer"` 避免预览域名触发防盗链）、上下篇导航、关联作品卡片。
   - **Giscus 评论区（已确定）**：绑定新站公开仓库的 GitHub Discussions，自动跟随站点浅色/暗色切换并懒加载。
5. **随想页（`/musings`）**：独立时间流，原生渲染 Blinko 公开随想 Markdown 文本、标签与分页加载。
6. **关于页（`/about`）**：站主背景、技术栈、开源履历、联系方式与站点 Colophon。
7. **订阅与 SEO**：生成 `/rss.xml`（并同步提供 `/feed.xml` 别名）与 `/sitemap-index.xml`、基础 Open Graph / Twitter Card。切流时在 Cloudflare 配置 `feed.vincentko.top` 301 指向 `https://vincentko.top/rss.xml`，并同步把 `forrany/forrany` 的 `blog-post-workflow.yml` 升级到 `https://vincentko.top/rss.xml`。

---

## 5. 视觉语言与设计方向

- **整体气质**：以 Innei（Yohaku/Shiro）的「纸张、墨色、克制留白」为底，融入 Weaver 的清晰秩序与歸藏的作品卡片层次。
- **主题与色彩**：浅色采用温润纸白底 + 三级中性墨色层级 + 极细 1px 边框 + 单一克制强调色；暗色采用深石墨灰底色（避免纯黑刺眼）。
- **排印与动效**：中英文混排细节与等宽数字对齐（`tabular-nums`）；微弱反馈动效且严格尊重 `prefers-reduced-motion`。

---

## 6. 技术架构与关键实现方案

### 6.1 仓库与工程栈
- **仓库策略（已确定）**：新建公开 GitHub 仓库（如 `forrany/vincentko-site`），开启 GitHub Discussions 并安装 Giscus App 直接承载评论。因为仓库公开，所有未发布敏感草稿、私密文章与运行密钥均严禁提交入库（`.gitignore` 明确排除迁移临时目录与 `.env`）。
- **框架与样式**：Astro 5（`output: 'static'` + `@astrojs/cloudflare` 适配器，仅 `/api/musings` 按需服务端执行 `prerender = false`）+ Tailwind CSS v4 + 深度定制 `@tailwindcss/typography` + 局部轻量交互岛。
- **内容 Schema**：Astro Content Collections + Zod 校验（`src/content/posts/`、`src/content/works/`）。

### 6.2 Blinko 随想边缘接入与容灾
- **服务端端点**：Cloudflare Pages Function `GET /api/musings?page=1&size=20`，内部调用 `POST ${BLINKO_BASE_URL}/api/v1/note/public-list` 同步全量公开笔记。
- **数据清洗**：仅输出标准化 JSON（`id`、`content`、`createdAt`、`updatedAt`、`tags` 及公开附带图片 URL），不透传私有字段或凭据。
- **缓存与兜底（我的默认参数）**：
  - 使用 Cloudflare KV（`MUSINGS_KV`）缓存标准化 JSON 与 `fetchedAt`，默认软刷新周期 **5 分钟（300 秒）**。
  - 上游刷新超时设为 **4 秒**；若 Blinko 离线、超时或返回异常，立即无缝返回 KV 最近一次成功快照，保证首页与 `/musings` 永不报错白屏。
  - 首次冷启动未配置环境变量时返回优雅空状态。
- **凭据安全**：`BLINKO_BASE_URL` 与可选鉴权变量仅配置在 Cloudflare Pages Environment Secrets 中。

### 6.3 Halo 2 无损迁移流程
- **只读原则**：对 `GuangZhou-VPS:/root/halo2` 全程只读不修改。
- **安全边界（我的默认调用）**：仅导出 `PUBLISHED` 且 `visible: PUBLIC` 的公开文章；严格跳过 `PRIVATE`、`INTERNAL` 及回收站文章，防止私密内容进入公开仓库。
- **格式兼容（我的默认调用）**：读取 Postgres 15.4 `extensions` 表中 `Post`、`Snapshot`、`Category`、`Tag` 的原始结构化 JSON，正确处理 UTF-8 中文；对于 Markdown 原文直接保留，对于 Halo 富文本 HTML 文章（`rawType: html`）执行 HTML-to-Markdown 清洗转换并输出为标准 `.md`（而非 `.mdx`，防止残留 HTML 标签破坏 MDX 编译）。
- **附件与图床处理**：
  1. 复制 `/root/halo2/halo2/attachments/upload/*`（1.8 MB）至新仓库 `public/upload/`，保持 `/upload/...` 路径零修改生效。
  2. 保留腾讯云 COS（`pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com`）原有外链，在文章渲染组件对外部图片加 `referrerpolicy="no-referrer"` 兜底预览访问。
  3. 跑图片与链接巡检脚本，定位并修复已知拼错路径（如 `undefinedtaishan.jpeg`）与其他异常链接。
- **验收门禁**：
  - 导出公开文章数与数据库 `PUBLISHED + PUBLIC` 记录数严格一致。
  - 构建产物校验全部文章 `/archives/<slug>` 返回 HTTP 200。
  - 所有 `/upload/*` 本地引用存在且无死链；`/rss.xml` 与 `/feed.xml` 格式校验通过。

### 6.4 部署与 DNS 切流
1. **预览验收**：在 Cloudflare Pages 创建项目（如 `vincentko-site`），绑定 GitHub 仓库与 `MUSINGS_KV`，配置 Blinko Secret 与 Giscus 参数，先在 `*.pages.dev` 完整验收视觉、旧文链接、Blinko 随想容灾与 Giscus 评论。
2. **DNS 迁入 Cloudflare（已确定）**：先从 DNSPod 完整导出并核对现有 DNS 记录（务必保留 `ollama.vincentko.top -> cname.vercel-dns.com.` 与 Google 验证 TXT 等全部记录），在 Cloudflare 建立 Zone 并逐条核验后修改域名 NS。
3. **正式切流**：在 Cloudflare Pages 绑定 `vincentko.top` 与 `www.vincentko.top`（301 跳转至根域名），配置 `feed.vincentko.top` 301 至 `https://vincentko.top/rss.xml` 并更新 `forrany/forrany` workflow。
4. **旧机收尾**：线上稳定运行后，保留一份 `GuangZhou-VPS:/root/halo2` 的归档备份，再按需清理旧 Halo 目录。

---

## 7. 决策清单与留给实施阶段的边界

### 已由作者确认的决策
- 架构选型：方案 A（Astro 5 定制极简主题 + Cloudflare Pages）。
- 内容与随想架构：Git Markdown/MDX 长文与作品 + Blinko API 全公开同步（仅缓存文字 JSON）。
- 仓库与评论：新站 GitHub 公开仓库 + 直接复用其 Discussions 接入 Giscus。
- 旧站迁移：从 `GuangZhou-VPS` Postgres 15.4 完整无损导出公开文章并保留 `/archives/<slug>`；继续保留腾讯云 COS 图床外链。
- 语言策略：中文为主，按需发英文文章。
- DNS 托管：`vincentko.top` 从 DNSPod 迁至 Cloudflare 统一管理。

### 我的默认判断（请作者审阅时确认，随时可改）
1. 站点中文主名沿用旧站「闻｜言」，英文标识 `Vincent Ko`。
2. 永久链接直接保留 `/archives/<slug>`，不引入额外重定向层；同时提供 `/tags/*`、`/categories/*` 与 `/feed.xml` 兼容旧外链。
3. Halo 导出严格只导 `PUBLISHED + PUBLIC` 公开文章（排除 `PRIVATE`/`INTERNAL` 防止进公开仓库泄漏），并对历史 HTML 富文本文章做安全转 Markdown 输出为 `.md`。
4. Blinko KV 软缓存周期设为 5 分钟，上游请求超时 4 秒即无缝回退缓存快照。
5. `比邻·Aside` 作品页严格遵循 GitHub 主页已公开描述边界，不放闭源内部截图；外部 COS 图片加 `referrerpolicy="no-referrer"` 避免预览域名触发防盗链。
6. 切流时一并把 `feed.vincentko.top` 301 到 `https://vincentko.top/rss.xml` 并更新 `forrany/forrany` 的 GitHub Action 配置。

### 留给实施阶段（Builder）自主决定的细节
- Tailwind CSS 具体色值 Token、字号阶梯、间距与排版微调（实施前可先出视觉稿确认）。
- `⌘K` 全局搜索具体实现方案（如 Pagefind 或构建期轻量 JSON 检索）。
- Shiki 代码高亮配色与 rehype/remark 插件组合。
- 仓库具体目录命名与自动化校验脚本拆分。
