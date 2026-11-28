[English](./README.en.md)

# magpie-beichenapi

把 [北辰 API](https://beichenapi.com) 中转站接入 [Magpie](https://usemagpie.ai) 的 provider 插件。安装本插件后，Magpie 可以显示当前 API key 所属分组的套餐、余额、用量和完整模型目录，并按模型或站点使用四种对话协议发送请求。

插件当前内置端点，登录时不需要再填写 Base URL：

- `https://api.beichenapi.com/v1`：API 网关，同时支持 `/v1/chat/completions`、`/v1/responses`、`/v1/messages` 与 `/v1beta`

项目使用 Magpie 的 provider 插件接口，无运行时依赖、无需构建，需要 Node.js >= 20。

> 本插件**不提供 skill**。北辰 API 的 `gpt-image-*` 图片模型由 Magpie 原生「图像生成」直接展示，详见[图片模型与 skill](#图片模型与-skill)。

## 功能

- **套餐与用量**：读取 `GET /v1/usage`，显示订阅套餐名、到期时间和日/周/月额度窗口，或 `quota_limited` key 的总额度与 5 小时/24 小时/7 天限速窗口。
- **余额**：余额计费分组显示钱包余额（包括零余额）；标签展示绑定的分组显示名（通过 `GET /v1/sub2api/billing?include=group` 查询，不可用时保持「钱包余额」）。
- **完整模型目录**：读取 `GET /v1/models`，保留当前 key 返回的全部有效模型 ID，支持分页；带命名空间、非对话和不常见的模型也会列出。
- **四种协议**：按模型或站点自动选择 Chat Completions、Responses、Messages、Gemini 原生协议。
- **请求头**：支持全局、站点、账号三层请求头，大小写不敏感合并；可分别给 Codex 和 Claude 配置协议专用请求头。
- **多账号与多站点**：每个 API key 独立账号；可选配置最多 8 个命名站点 provider。
- **并发不设上限**：插件不声明 `maxConcurrency`，由北辰 API 账号自身的并发额度（兑换页显示的「并发数」）决定；如需在本地限制，在 Magpie 的供应商设置里填写。
- **自动图标**：从站点首页的 `<link rel="icon">`、`apple-touch-icon` 或 `favicon.ico` 自动发现 provider 图标，无需手动配置图片地址。
- **原生指标**：原样保留四种协议的 usage、缓存与流式事件，由 Magpie 统计耗时、首响应、token、缓存命中率、输出速度和估算费用。

## 模型能力

中转站的 `/v1/models` 只返回模型 ID，不带模态、上下文或厂商信息。Magpie 只看模型条目里写的字段，而**省略一个标志等于「厂商未表态」**——它会拿模型 ID 去 models.dev 投票猜。所以插件内置了一张按 ID 归属的**模型家族表**，只在一次请求涉及已知家族时补上这些模型自身具备的能力：

| 能力 | 覆盖的模型（按代号前缀匹配，新版本自动适用） |
|---|---|
| 接收图片 | `claude-*`（fable / opus / sonnet 全系）、`gemini-*`（4-argon / carbon / hydrogen / neon）、`gpt-*` 与 `gta*`（gpt-6 / 6.1 / 6.2、GTA6）、`o3` / `o4`、`grok-*`（4.3–4.7）、`qwen-*-vl`、`glm-*v`、豆包 vision、InternVL、LLaVA、Pixtral、Llama 4、混元 vision、Kimi vision |
| 接收 PDF | `claude-*`、`gemini-*` |
| 接收音频 | `gemini-*` |
| 输出图片 | `gpt-image-*`（2 / 2.5 / 2.6 全系）、`grok-imagine-image-*`，以及 Magpie 关键词表覆盖的其它生图模型 |
| 输出视频 | `grok-imagine-video-*`、sora、含 `video` / `t2v` / `i2v` 单词的模型，以及 Veo、可灵、Seedance、海螺、CogVideo、Pika、Luma、Runway |

`deepseek-*`、`glm-*`（无 `v`）、`kimi-*`、`minimax-*` 等纯文本对话模型不带识图标记，不会被误判成能看图。

**推理档位同样取自中转站**：Grok 分组在模型列表里返回的 `reasoningEfforts`（low / medium / high / xhigh）会直接成为 Magpie 的思考档位，插件不硬编码。

优先级是：**中转站明确给出的 `input_modalities` > 家族表 > 不表态**。两者都没有时插件不替模型下结论，交给 Magpie 自己去补；这样既不会把 Claude 误判成「不能识图」，也不会把没见过的 ID 硬塞进某个家族。规则按前缀维护，厂家出新版本（`claude-opus-6`、`gemini-5-*`、`gpt-7-*`）时无需改插件。

## 视频模型

中转站目录里名字带 `sora` 或独立单词 `video`、`t2v`、`i2v` 的模型（如 `grok-imagine-video-1.5-preview`），以及中转站自己声明了视频输出的模型（`output_modalities` 含 `video`、`type: video`），会被插件标记为视频模型（`capabilities.output.video`）。Magpie 据此把它们从 Agent 的对话模型列表移出，列入供应商编辑器的「视频模型」，请求走 OpenAI 形状的 `POST /videos` 与 `GET /videos/<id>`，由 Magpie 原生「视频生成」入口调用。

归类规则完全沿用 Magpie 自身的 `FilmsID`（sora）与 `namesVideo`（video/t2v/i2v 单词），插件不维护任何模型白名单；中转站换了上游或新增视频模型时无需改插件。名字里同时带 `video` 与 `image` 的模型按视频处理，不会被误列入生图目录。

## 图片模型与 skill

北辰 API 的图片模型随 `GET /v1/models` 返回。插件按 Magpie 的 Images API 关键词表和显式图片元数据识别它们，把模型标记为图像输出（`capabilities.output.image = true`）。登录后打开 **Magpie 设置 → 图像生成**，即可看到当前 key 可用的图片模型，例如：

- `gpt-image-2`
- `gpt-image-2.5`
- `gpt-image-2.5-flare`
- `gpt-image-2.5-sunburst`

识别规则采用 Magpie 同款 Images API 关键词表：模型 ID 含 `gpt-image`、`chatgpt-image`、`dall-e`、`imagen`、`imagine`、`qwen-image`、`wanx`、`wan2`、`seedream`、`cogview`、`flux`、`stable-diffusion`、`sdxl`、`kolors`、`hidream`、`sensenova-u1`、`hy-image`、`h3-image` 时按图像模型处理；`gemini-*-image` 和 `gpt-5-image` 在对话响应中返回图片，不进入图像生成目录。`GET /v1/models` 条目即使名称不含关键词，只要 `output_modalities` 只有 `image`（或 `type` 为 `image`、`image.batch.model`、`image_generation`）也会被识别。视频模型（名称含 `video`、`t2v`、`i2v` 或 `sora`）不会进入图像生成目录。图像模型不声明思考等级、工具调用或文本输出能力，也不会生成 `-fast` 等合成模型 ID。

### 为什么图像模型同时出现在「模型」列表里

Magpie 的「模型」（供应商列表）和「图像模型」是**同一份模型目录的两个视图**，不是两个独立的开关：

- 插件返回的每个模型都进入目录（`internal/provider/plugins.go` 的 `pluginCatalog`），过滤条件只排除「输出里既没有 text 也没有 image 也没有 video」的模型。图像模型的 `outputs` 含 `image`，因此必然进目录。
- 「图像模型」列表由 `Drawers()`（`internal/gateway/draw.go`）从同一份目录里按 `DrawsID` / `ImagesAPI` 规则筛出来。

所以插件无法让图像模型「只在图像模型里出现」：一旦从目录里移除，`Drawers()` 也就找不到它，生图功能随之失效。Magpie 内置订阅（如 `minimax-code/MiniMax-Image`）和社区插件（`sensenova` 主动把 image-only 模型加入目录）都是同样的表现，这是 Magpie 当前的设计取舍。

**推荐做法**：在模型列表里取消勾选图像模型，并把视图切到「仅所选」。取消勾选只会把模型从 Agent 的对话模型列表里移除（`Exposed()` 按勾选过滤），**不影响图像生成**——`Drawers()` 读取的是完整目录而非勾选结果。

**本插件不提供 skill，也不需要安装任何 skill。** 图像模型完全由 Magpie 的原生图像生成入口展示和调用；插件只负责把当前 key 的模型目录和图像能力交给 Magpie，不修改 Magpie 的模型选择或连接配置。

## 安装

从本仓库安装（本地目录）：

```sh
git clone https://github.com/geekMus/magpie-beichenapi.git
cd magpie-beichenapi
magpie plugin add "$PWD"
```

如果项目已经在本地，直接在项目目录运行：

```sh
magpie plugin add "$PWD"
```

Windows 下可填写实际路径，例如 `magpie plugin add "D:/path/to/magpie-beichenapi"`。

安装完成后重载或重启 Magpie。本项目未发布到 npm，按本地目录或 GitHub 克隆目录安装即可。

## 登录

```sh
magpie plugin login beichenapi
```

登录表单只需要输入 **API key**。默认端点已内置为 `https://api.beichenapi.com/v1`，不会再询问 Base URL、协议、账号名或请求头。插件会自动用该 key 查询模型目录和用量，模型在 Magpie 中显示为 `beichenapi/<模型>`。

每个 API key 保存为独立账号；多个账号可以属于同一站点或不同站点，各自的 key、地址和请求头互不混用。

### 覆盖默认地址

如果账号需要连接其他北辰 API 部署地址，可以在插件选项中设置默认地址：

```json
{"url": "https://api.beichenapi.com"}
```

`url`、`baseURL`、`baseUrl` 等价，同时存在时优先 `url`，其次 `baseURL`。该设置只作为没有保存站点地址的账号的默认值，不会覆盖已有账号保存的地址；地址可带部署路径前缀，也允许以 `/v1` 或 `/v1beta` 结尾。

### 命名站点

需要把不同分组当作独立 provider 时，可配置 `options.sites`（最多 8 个）：

```json
{
  "sites": [
    {
      "id": "backup",
      "name": "北辰备用站",
      "baseURL": "https://api.beichenapi.com",
      "protocol": "auto"
    }
  ]
}
```

然后使用 `magpie plugin login backup` 登录，模型名为 `backup/<模型>`。站点 `id` 只支持小写字母、数字、`-`、`_`，以字母或数字开头，最长 40 字符，不能重复，也不能使用保留值 `beichenapi`。省略 `id` 时由域名生成。站点地址固定属于该 provider，不会随账号变化。

## 协议支持

插件覆盖以下四类对话协议。厂商分类不等于协议，同一个模型也可以由站点通过不同协议提供。

| 模型/厂商类别 | `protocol` 值 | 默认接口 |
| --- | --- | --- |
| DeepSeek、Kimi、GLM、Qwen、MiniMax、Grok 及其他兼容模型 | `chat-completions`（别名 `openai-compatible`） | `/v1/chat/completions` |
| OpenAI GPT / Codex | `responses`（别名 `openai`） | `/v1/responses` |
| Anthropic Claude | `anthropic`（别名 `messages`） | `/v1/messages`，另支持 `/v1/messages/count_tokens` |
| Google Gemini 原生 | `gemini`（别名 `google`） | `/v1beta/models/{模型}:generateContent` / `:streamGenerateContent` |

默认 `protocol: "auto"` 会按模型名称识别 Claude、GPT 和 Gemini（包括 `anthropic/`、`openai/`、`google/` 等带前缀的名称），其余模型走 Chat Completions。自定义别名不一定能自动判断，可用 `modelProtocols` 精确指定：

```json
{
  "protocol": "auto",
  "modelProtocols": {
    "my-claude-alias": "anthropic",
    "my-gpt-alias": "responses",
    "my-gemini-alias": "gemini",
    "my-domestic-alias": "chat-completions"
  }
}
```

自定义部署路径可通过 `apiPaths` 配置。值是相对站点根地址的路径，不含最后的 `messages`、`responses` 等操作名：

```json
{
  "apiPaths": {
    "anthropic": "/antigravity/v1",
    "responses": "/openai/v1",
    "chat-completions": "/compatible/v1",
    "gemini": "/antigravity/v1beta"
  }
}
```

协议和路径按全局、站点、账号 `metadata` 逐层覆盖；未配置的协议继续使用默认路径。模型目录与用量查询仍固定访问站点根地址下的 `/v1/models` 和 `/v1/usage`。

## 配置示例

普通使用只需安装并登录，以下均为高级可选配置。可在 Magpie 的插件选项编辑器中粘贴 JSON，命令行也可使用 `magpie plugin options magpie-beichenapi '<JSON>'`。完整可加载的示例见 [examples/options.json](./examples/options.json)。

### 全局请求头

```json
{
  "url": "https://api.beichenapi.com",
  "headers": {
    "X-Client": "magpie-beichenapi",
    "X-Request-Source": "magpie"
  }
}
```

请求头对用量、模型目录和实际模型请求都生效；没有特殊要求时省略即可。

### 协议专用请求头

```json
{
  "protocolHeaders": {
    "codex": { "originator": "codex_cli_rs" },
    "claude": { "anthropic-beta": "interleaved-thinking-2025-05-14" }
  }
}
```

`codex` 是 `responses` 的别名，`claude` 是 `anthropic` 的别名。协议专用请求头只附加到实际模型请求，不发送给用量和模型目录接口。

### 模型筛选、名称与覆盖

```json
{
  "modelNames": {
    "custom-vision": "我的视觉模型"
  },
  "modelOverrides": {
    "custom-vision": {
      "limit": { "context": 128000, "output": 8192 },
      "capabilities": {
        "attachment": true,
        "toolcall": true,
        "input": { "image": true }
      }
    }
  },
  "excludeModels": ["unused-model"]
}
```

`modelNames` 只改显示名，不改发送的模型 ID；`includeModels` / `excludeModels` 使用完整模型 ID 精确匹配，并逐层替换；`modelOverrides` 深度合并，但不能修改模型身份、API 地址或账号凭据。覆盖只对当前 key 本来就能查询到的模型生效，不会凭空添加权限。

### 请求头优先级与限制

请求头按 **全局 `headers` < 站点 `sites[].headers` < 账号 `metadata.headers`** 合并；同名请求头不区分大小写，后者覆盖前者，只补充调用方没有发送的同名头。`Authorization`、`X-API-Key`、`X-Goog-API-Key`、`Host`、`Content-Length`、`Connection`、`Transfer-Encoding` 等认证与传输头不能通过额外请求头配置，插件始终使用当前账号的 API key。请求头值必须是字符串且不能包含换行或 NUL，校验错误不会回显请求头值。

### 查询缓存与诊断

```json
{
  "diagnostics": false,
  "query": {
    "timeoutMs": 15000,
    "effortsTimeoutMs": 15000,
    "modelsTtlMs": 60000,
    "usageTtlMs": 5000,
    "effortsTtlMs": 300000,
    "maxResponseBytes": 4194304
  }
}
```

`timeoutMs` 和 `effortsTimeoutMs` 可设为 1–60000 毫秒；各 TTL 可设为 0–3600000 毫秒；`maxResponseBytes` 可设为 1 字节到 64 MiB。`diagnostics: true` 会输出固定事件名、协议、耗时、数量和 HTTP 状态，不记录账号名、模型名、站点 URL、请求体、响应体或请求头值。

## 套餐、余额与用量

插件读取 `GET /v1/usage`，按北辰 API 返回的模式显示：

| 模式 | Magpie 展示 |
| --- | --- |
| 订阅分组 | 套餐名、到期时间，以及已配置的日/周/月额度窗口 |
| `quota_limited` | key 总额度、5 小时/24 小时/7 天限速窗口和 key 到期时间 |
| 余额分组 | 套餐名与钱包余额（包括零余额） |

- 只显示当前 key 绑定分组的信息，不查询可购买套餐或管理员接口。
- 重置时间优先使用服务端返回的 `daily_reset_at` / `weekly_reset_at` / `monthly_reset_at`；周窗口缺少重置时间时按开始时间 + 7 天计算，日/月不猜测。
- 余额没有时间窗口，因此只显示余额，不参与 Magpie 的用量窗口路由。
- 401 会把账号标记为需要重新登录；模型目录查询失败会直接报错，不回退到其他 key、宿主默认列表或旧列表。

## 模型目录与多账号

每次登录一个 API key，Magpie 为其保存独立账号。插件在该账号作用域内使用该 key 查询 `GET /v1/models`，默认保留全部有效模型 ID，包括带命名空间、非对话和不常见的模型，不因名称陌生而删除。

- 支持 `data` 列表、`has_more` / `last_id` 游标分页和 `next` URL 分页；分页只允许访问同一账号的 `/v1/models` 地址，失败或超出体积限制会明确报错，不返回截断列表。
- 不同 key 的模型列表彼此隔离：只有 A 列出的模型由 A 的发送函数调用，选定账号后使用该账号自己的地址、key 和请求头。
- 模型刷新失败不会回退到宿主默认列表、其他账号列表或过期目录；普通目录错误会短暂阻止该账号已有模型发送，成功刷新后恢复。

## 多账号权限自动分流

不同 API key 所属分组可能拥有不同模型。例如一个账号只有对话模型，另一个只有生图模型。插件对每个账号分别查询 `GET /v1/models` 并把结果交给 Magpie 按账号保存（`plugin-providers.json` 的 `accounts[].models`），因此：

- Magpie 只会把某个模型的请求发给**模型列表里确实包含它的账号**，不需要手动切换或指定账号；
- 对话模型自动落到对话账号，生图模型自动落到生图账号；
- 某个账号查不到某个模型时，Magpie 不会把请求派给它，避免 404 `model_not_found`。

需要注意的前提：

- 每个账号的模型列表必须**成功查询**过一次。若某个账号的 `/v1/models` 查询失败，Magpie 会把它当作「什么都能服务」，从而可能把请求错误地派给它。在 Magpie 的供应商页面点一次「重新获取模型」即可确认两个账号各自的列表。
- 若两个账号都能服务同一个模型，则由 Magpie 的路由策略（顺序、用量、权重等）决定用哪一个，插件不干预。

## 自动图标

配置站点地址后，插件在加载配置时读取站点首页的 `<link rel="icon">` / `apple-touch-icon`，失败时尝试部署路径和 origin 根目录的 `favicon.ico`。账号第一次加载模型列表时会在后台发现图标，不阻塞模型目录。

- 独立站点 provider 各用自己的图标；池化 `beichenapi` provider 使用本次插件加载后首个加载模型的账号图标，避免后续账号互相覆盖。
- 图标以 `data:image/…` 交给 Magpie，支持 PNG、JPEG、GIF、WebP、ICO、SVG，不向仓库或插件包写入下载文件。
- 首页和图标请求不携带 API key、自定义请求头或 Cookie，只访问所配置地址的相同 origin，不跟随重定向，也不访问外部 CDN。
- 每次发现共用 3 秒超时，首页最多 512 KiB，图片最多 1 MiB；成功缓存 1 小时，失败缓存 5 分钟，刷新失败保留已有图标，不影响模型、用量和推理。

## 安全边界

- 实际模型请求只允许发往当前账号站点的相同 origin 和已配置协议路径（含部署前缀），所有请求禁止跟随重定向，避免 key 或附加请求头被转发到其他地址。
- 站点地址禁止包含 URL 用户名、密码、查询串或 fragment；生产环境请使用 HTTPS。
- 额外请求头不用于环境变量展开或模板替换，值按字面发送；敏感值不要提交到代码仓库，也不要写入会记录历史的终端命令。
- 请求头解析、查询错误和诊断日志都不会回显密钥或请求头值。

## 开发与测试

无需安装依赖、编译或启动开发服务器：

```sh
npm run check       # node --check index.mjs
npm test            # Node 内置测试运行器
npm pack --dry-run  # 检查发布包内容
```

测试不需要 API key、npm 依赖或 Docker。覆盖四种协议、模型目录分页、请求头优先级与账号隔离、用量和余额解析、图片模型识别与内置端点、图标发现、错误与缓存边界；本地测试不等于真实北辰 API 联调。

仓库提交前可运行一次 `npm run hooks:install`，启用 `.githooks/pre-commit` 的自动补丁版本递增。每个提交都应递增 `package.json` 版本；提交信息使用简洁的中文。

## 发布到 GitHub（main 分支）

仓库地址为 <https://github.com/geekMus/magpie-beichenapi>，默认分支使用 `main`。首次推送：

```sh
git add -A
git commit -m "feat: 北辰 API Magpie provider"
git branch -M main
git remote add origin git@github.com:geekMus/magpie-beichenapi.git
git push -u origin main
```

发布 `0.1.0` 版本时，在 `main` 上创建 tag 和 GitHub Release：

```sh
git tag v0.1.0
git push origin v0.1.0
```

本项目未发布到 npm。GitHub 用户可以直接克隆仓库，或下载源码后在项目目录运行 `magpie plugin add "$PWD"`。

## 许可证

本项目使用 MIT 许可，见 [LICENSE](./LICENSE)。`image.png` 为项目图标资源，使用北辰官方 Logo，仅用于品牌标识。

本项目基于 [sub2api-magpie-plugin](https://github.com/FischelChern/sub2api-magpie-plugin) 开发，感谢原作者与贡献者。
