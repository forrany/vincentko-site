# 生产部署

Cloudflare Pages 项目 `vincentko-site` 使用 Direct Upload。GitHub Actions 在 `main` 每次收到 push 时验证和构建站点，也可以从 Actions → Deploy Cloudflare Pages → Run workflow 选择 `main` 手动运行。

## 首次配置

在 GitHub 仓库的 Settings → Environments 中创建 `production`，将允许部署的分支限制为 `main`。按仓库的发布流程设置所需审批人。

| 名称 | 配置位置 | 用途 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | `production` 环境 Secret | 仅授权目标 Cloudflare 账户的 Account → Cloudflare Pages → Edit，并仅传入上传步骤 |
| `CLOUDFLARE_ACCOUNT_ID` | `production` 环境 Variable | 目标 Pages 项目所属的 Cloudflare 账户 ID |
| `PUBLIC_TURNSTILE_SITE_KEY` | 仓库级 Actions Variable | 构建时写入评论表单的公开 Turnstile site key |

`BLINKO_BASE_URL`、Blinko 凭据和 Turnstile 服务端凭据由 Pages 运行环境提供。构建只需要上表的公开 site key。仓库中的 `wrangler.jsonc` 随构建产物传递，其中定义 Pages 使用的绑定。

## 正常发布与核验

- 构建使用 Node 22、`packageManager` 固定的 pnpm 10.34.9 和冻结锁文件，运行 `pnpm verify`。构建产物包含完整的 `dist/` 与同一提交的 `wrangler.jsonc`。
- `production` 部署 job 下载本次运行的产物，确认 `dist/release.json` 只有完整的提交 SHA 字段 `sha`。上传前查询 GitHub 的 `main` 当前 SHA，过时的提交会跳过上传并在运行摘要中标为 superseded。正在运行的生产部署会继续执行。
- 上传后，工作流重试读取生产域名上的 `https://vincentko.top/release.json`。如果上传成功但域名核验超时，在 Cloudflare Deployments 确认该 SHA 的状态并检查域名，再决定重跑。产物保留七天，超期后重跑整个工作流以重新构建。

## 应急直传与回滚

需要应急直传时，在已审查的提交上设置公开 Turnstile site key，运行 `pnpm verify`，再用已授权的 Wrangler 会话执行 `pnpm deploy:production`。先确认 Actions 中没有等待或执行中的生产发布。本地应急命令会重新构建，Actions 的 `release.json` 由工作流生成。

回滚时进入 Cloudflare → Workers & Pages → `vincentko-site` → Deployments，从历史生产部署的菜单选择 **Rollback to this deployment**。回滚后检查首页、文章、搜索及目标部署的版本。若目标部署来自 Actions，可对比 `release.json` 中的 SHA。处理完故障后，通过修复提交恢复正常的 `main` 发布流程。

参考 [Cloudflare Direct Upload CI](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/) 和 [Cloudflare Pages 回滚](https://developers.cloudflare.com/pages/configuration/rollbacks/)。
