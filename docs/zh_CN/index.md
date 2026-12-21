# 文章互动投票

在文章正文中通过 `[[poll:<slug>]]` 短代码内联插入单选、多选互动投票卡片，也可按需开启独立的 `/polls` 投票归档页，支持零额外 D1 RTT 的文章页 SSR 合并查询、R2 静态镜像下的实时结果回填与隐私友好防刷机制。

- **正文内联嵌入与工具栏插入**：在文章编辑器工具栏点击投票按钮即可搜索并插入现有投票，或直接新建投票并自动插入 `[[poll:<slug>]]` 短代码；同时兼容历史 `entrySlug` 文末绑定并自动去重。
- **隐私友好防刷票**：仅保存 `SHA-256(IP | UA | pollId)` 哈希摘要，绝不落库原始访客 IP，并由数据库唯一索引与原子批处理强制限制单选 / 多选与重复投票。
- **R2 静态镜像兼容**：文章页内联投票通过 `ssr.addProseEmbed("poll")` 批量加载并随 HTML 一并渲染，变更投票时精确失效 `plugin:polls|embed:poll:<slug>`；前端 Island 挂载后自动调用 `GET /api/v1/polls/results?ids=...` 回填最新票数与已投状态，投票提交接口设置 `setCacheScope("none")` 避免重建静态缓存。
- **默认关闭的独立归档页**：独立 `/polls`（及 `/polls/page/:page`）归档页与导航入口默认关闭（`showPublicPage: false`），开启后会在每张投票卡片底部展示来自 `entry_embeds` 与旧 `entry_slug` 的相关文章链接（最多镜像 20 页）。
- **管理后台与 MCP**：提供支持分页、短代码一键复制、状态徽章、实时票数占比条、设置弹窗（开关独立 `/polls` 页）与创建/编辑弹窗的管理界面，并注册 `list_polls`、`create_poll`、`get_poll_results`、`close_poll` 四个 MCP 工具。

## 界面预览

![文章互动投票 /polls 页面，支持单选与多选投票及截止时间展示](/screenshots/plugin-polls-public.webp)

![文章互动投票管理后台列表，支持查看票数结果与状态切换](/screenshots/plugin-polls-admin.webp)

## 安装与使用

1. 在站点部署环境变量 `RIN_PLUGINS` 中添加本仓库：

```bash
RIN_PLUGINS="openRin/plugin-polls#main"
```

2. 重新部署并执行插件数据库迁移后，前往管理后台 **内容管理** → **文章互动投票**：
   - 点击 **新建投票**，填写投票问题与 2–8 个选项，按需开启 **允许多选**，并可选设置 **截止时间** 与初始状态（进行中 / 草稿 / 已结束）；
   - 在文章编辑器中点击工具栏的 **插入投票** 图标，可搜索插入已有投票或直接新建并插入 `[[poll:<slug>]]` 短代码；也可在后台列表点击短代码按钮一键复制；
   - 点击后台右上角 **设置** 可开关独立的 `/polls` 投票归档页与顶部导航入口（默认关闭；开启后归档页投票卡片底部会自动展示关联文章链接）；
   - 在列表中实时查看票数分布，并随时进行关闭、重开、编辑或删除操作。

<details>
<summary>开发者参考（Manifest、API、MCP 与数据表）</summary>

### 清单声明

| 字段 | 值 |
| --- | --- |
| `id` | `polls` |
| `version` | `1.0.0` |
| `defaultEnabled` | `true` |
| `islands` | `{ "polls": "./src/island.ts" }` |
| `ownedTables` | `polls`, `poll_options`, `poll_votes` |
| `serverCapabilities.routes` | `["/v1/admin/polls", "/v1/polls"]` |
| `serverCapabilities.publicReadRoutes` | `["/v1/polls"]` |
| `serverCapabilities.services` | `["db", "router", "mcp"]` |

### HTTP API

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/v1/polls` | 公开 | 分页返回公开投票（`active` 与 `closed`，不含 `draft`），支持 `?entrySlug=`、`?page=`、`?pageSize=`。 |
| `GET /api/v1/polls/results?ids=...` | 公开 | 返回指定投票 ID 的最新票数、状态与当前访客的 `votedOptionIds`（`Cache-Control: no-store`）。 |
| `GET /api/v1/polls/:id` | 公开 | 返回单个公开投票详情与当前访客 `votedOptionIds`（`Cache-Control: no-store`）。 |
| `POST /api/v1/polls/:id/vote` | 公开（限流） | 接收 `{ optionIds: number[] }`，设置 `setCacheScope("none")` 与 `skipD1Bookmark()`，原子写入选票并更新计数。 |
| `GET /api/v1/admin/polls` | `site:manage` | 分页返回后台投票列表（支持 `?status=` 与 `?q=`）。 |
| `GET /api/v1/admin/polls/settings` | `site:manage` | 读取插件公开设置（`{ showPublicPage }`，默认 `false`）。 |
| `PUT /api/v1/admin/polls/settings` | `site:manage` | 更新插件公开设置并写入 `site_settings.polls.settings`，设置 `setCacheScope("full")`。 |
| `GET /api/v1/admin/polls/:id` | `site:manage` | 返回单个投票完整信息与选项统计。 |
| `POST /api/v1/admin/polls` | `site:manage` | 创建投票与 2–8 个选项，设置 `setCacheScope("plugin:polls|embed:poll:<slug>")`。 |
| `PUT /api/v1/admin/polls/:id` | `site:manage` | 更新投票配置与选项（保留既有选项票数）；Slug 未变时失效 `embed:poll:<slug>`，变更时失效 `embed:poll`。 |
| `POST /api/v1/admin/polls/:id/close` | `site:manage` | 关闭投票，设置 `setCacheScope("plugin:polls|embed:poll:<slug>")`。 |
| `POST /api/v1/admin/polls/:id/reopen` | `site:manage` | 重新开启投票，设置 `setCacheScope("plugin:polls|embed:poll:<slug>")`。 |
| `DELETE /api/v1/admin/polls/:id` | `site:manage` | 原子删除投票及其选项与选票，设置 `setCacheScope("plugin:polls|embed:poll:<slug>")`。 |

### MCP 工具

| 工具名称 | 是否写入 | 说明 |
| --- | --- | --- |
| `list_polls` | 否 | 分页列出投票与统计摘要。 |
| `create_poll` | 是 | 创建新投票（支持多选、关联文章 Slug 与截止时间）。 |
| `get_poll_results` | 否 | 查询单个投票的详细选项票数与占比。 |
| `close_poll` | 是 | 将指定投票标记为 `closed`。 |

### 数据表结构

- `polls`：`id`、`slug`（唯一）、`question`、`entry_slug`、`allow_multiple`、`status`（`active` / `closed` / `draft`）、`expires_at`、`total_votes`、`created_at`、`updated_at`。
- `poll_options`：`id`、`poll_id`、`label`、`sort_order`、`vote_count`。
- `poll_votes`：`id`、`poll_id`、`option_id`、`voter_hash`、`created_at`，并建立 `UNIQUE(poll_id, option_id, voter_hash)` 唯一约束。

</details>
