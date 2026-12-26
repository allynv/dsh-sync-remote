# 版本历史

本文件是各已发布版本的说明，内容可直接用作 GitHub Releases 的正文。标签与提交的对应关系：

| 标签 | 提交 | `package.json` | 一句话 |
| :--- | :--- | :--- | :--- |
| `v1.0.0` | `d28320b`（首个提交） | 1.0.0 | 反向隧道 + Passkey 网关，能用 |
| `v1.1.0` | `3e9b518` | 1.1.0 | 围栏 gate、失败分类、**测试通过才允许保存**、配置指纹 |
| `v1.2.0` | `dfd34d2` | 1.2.0 | 测试必须证明**公网真的回到本机** |
| `v1.2.1` | `aaf36a3` | 1.2.1 | 修复：全新安装时第一份配置存不进去 |
| `v1.2.2` | `1a9408d` | 1.2.2 | 公网往返：点名"谁把这个域名接走了" |
| `v1.2.3` | `bdb30db` | 1.2.3 | 公网登录页不再提注册入口 |
| `v1.2.4` | `2d6ced7` | 1.2.4 | 设置页并入自带「远程连接」，二维码区分说明 |
| `v1.2.5` | （本次提交） | 1.2.5 | 构建产物随包发布：GitHub 安装与 DSH 升级都不再需要构建 |
| `v1.2.6` | （本次提交） | 1.2.6 | 鸿蒙 ArkWeb 文件预览：补回 `dsh-resource://` 的 URL authority |
| `v1.2.7` | （本次提交） | 1.2.7 | 修复：公网启动时也打印带 token 的本机链接 |
| `v1.2.8` | （本次提交） | 1.2.8 | 本机链接前缀改为 `local web：` |

> `v1.1.0` 汇总了自 `v1.0.0` 起的全部改动（README 重写、围栏 gate、回环页可编辑、失败分类、中文文案、listener 只在认证成功后绑定）——这些提交在版本号上一直挂着 1.0.0，实际行为属于 1.1.0。

**发布方式**：GitHub Releases 的创建需要 API 令牌（`gh` CLI 或网页）。标签已经推送，网页上「Draft a new release」→ 选择对应 tag → 粘贴下面同名小节即可。

---

## v1.2.8 — 本机链接前缀改为 `local web：`

**变更**：启动时的本机链接行由 `dsh-sync-remote: http://…` 改为 `local web：http://…`，与公网地址的 `dsh web:` 行更易区分。

### 修改

- `localEntryLine()` 的输出前缀改为 `local web：`。
- selfcheck 的断言与 CONTRIBUTING 的说明同步更新。
- `lib/` 随源码重新构建。

### 升级

- 重新安装/更新 `@allynv/dsh-sync-remote` 到 `1.2.8`，重启 `dsh web`。

## v1.2.7 — 公网启动时恢复本机登录链接

**症状**：用 `dsh web --public-url https://… --trusted-host …` 启动时，控制台只出现公网地址的 `dsh web: https://…/?token=…` 一行，没有插件承诺的本机链接 `dsh-sync-remote: http://127.0.0.1:3080/?token=…`，导致无法直接打开本机设置页（公网页面是只读的）。

### 根因

- 插件在 `connection` 服务注入时立刻通过 `webserver/entry-url` 事件取启动令牌；当前 DSH（0.4.0-alpha.2）的令牌贡献监听器随 Loader 插件树一起挂载。这个时点事件返回空列表，`localEntryLine()` 得到 `null`，本机链接被静默跳过。
- DSH 自己的 `dsh web:` 行和插件的围栏探测都要等 Loader 结算，所以它们能拿到令牌；只有本机链接问得太早。

### 修改

- 本机链接改到 `onceLoaded()` 之后生成并打印，与 `dsh web:` 同一时机；旧版 DSH 的 `connection.authenticatedUrl()` 路径保持不变。
- selfcheck 新增时序回归：模拟 `connection` 先注入、令牌提供者后挂载，断言 Loader 结算前不打印、结算后打印带最新令牌的本机链接。
- `lib/` 随源码重新构建。

### 升级

- 重新安装/更新 `@allynv/dsh-sync-remote` 到 `1.2.7`，重启 `dsh web`。

## v1.2.6 — 鸿蒙 ArkWeb 上恢复文件预览

**症状**：在鸿蒙华为浏览器里 DSH 能正常聊天、浏览文件树，但打开 `AGENTS.md` 等文件时文档预览显示「文件资源服务不可用」；电脑浏览器正常。

### 根因

- ArkWeb 把未注册的自定义协议 `dsh-resource://` 当作 opaque URL 解析，`new URL('dsh-resource://file/...').hostname` 为空，地址文本落进 `pathname`。
- DSH 的客户端资源注册表（`@deepseek-ai/dsh-client-resources`）用 `URL.hostname` 作为协议键，于是 `file` 提供方永远查不到；`workspaceFiles` 的 HTTP 请求因此一次都不会发出。
- 这是浏览器引擎解析差异，不是网络、缓存、账号或文件权限问题。

### 修改

- 插件通过 DSH Host 公开的 `webServer.tapIndex` 在页面 `<head>` 最前面注入一段 URL authority 兼容脚本，位于 `__DSH_BOOT__` 和所有客户端模块之前。
- 脚本先探测 `new URL('dsh-resource://file/x').hostname`；只有结果为空时才修复 `URL.prototype.hostname` / `host` 对 `dsh-resource:` 地址的读取。标准浏览器直接返回，不改任何行为。
- 不修改 DSH 源码；Host 没有 `tapIndex` 时插件保持原样。
- selfcheck 新增了 ArkWeb URL 模拟、标准浏览器无副作用、脚本注入位置和 `tapIndex` 注册四类断言。

### 升级

- 重新安装/更新 `@allynv/dsh-sync-remote` 到 `1.2.6`，让 Host 加载新的 `lib/index.js`，随后刷新手机页面。
- 不需要重新生成 Passkey 或修改隧道配置。

## v1.2.5 — 构建产物随包发布：GitHub 安装不再依赖 Node 的类型擦除

**症状**：从 GitHub 安装后每次启动 `dsh` 都打印
`dsh: warning: 1 entry did not activate` 与
`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING ... @allynv/dsh-sync-remote/src/index.ts`，插件整行不激活（设置页没有「远程访问」区块，隧道与网关都不启动）。

### 根因

- `package.json` 的 `exports["."]` 指向 `./src/index.ts`，而 `lib/` 不入库（`.gitignore`）。
- 从 GitHub 安装时，包被复制进 profile 的 `node_modules`，**不是**指向源码目录的符号链接；Node 的类型擦除对 `node_modules` 下的 `.ts` 一律拒绝（这是 Node 的安全设计，与 DSH 版本无关）。
- 以前从本地目录安装（pnpm 的 `link:` / `file:`）时，Node 解析到 `node_modules` 之外的源码，类型擦除可用，所以“改完即生效”成立；换成 GitHub 来源后这个前提消失，于是每次（重新）安装、每次启动都报同一个错。

### 修改

- 新增 `tsconfig.host.json`：把宿主半边（除两个浏览器脚本）编译到 `lib/`，`rewriteRelativeImportExtensions` 把 `./x.ts` 重写成 `./x.js`；`npm run build` 一次生成宿主产物 + `lib/app.js` + `lib/client.js`。
- `exports["."]` 改为 `./lib/index.js`；`lib/` 随源码提交（`.gitignore` 不再忽略），GitHub 安装**零构建**、无需批准构建脚本。
- 新增 `engines.dsh: ">=0.2.3-alpha.4"`：更老的 DSH 明确拒绝（`incompatible-version`），新版本仍尝试加载。
- selfcheck 新增断言：入口必须是 `lib/*.js`、`lib/` 必须随包发布、`engines.dsh` 必须是 SemVer 范围、产物里不许留 `.ts` 说明符、产物必须能被 Node 直接加载并导出 `apply` / `Config`。
- 新增 CI（`.github/workflows/verify.yml`）：构建后用 `git diff --exit-code lib` 防止提交的产物与源码漂移。

### 升级

- 已安装（尤其是 `github:` 来源）的用户需**重新安装一次**该插件，让含 `lib/` 的新版本进入 profile；之后更新 DSH 或插件都不再需要本机构建。
- 若你从源码开发：`npm run build` 之后记得把 `lib/` 一起提交。

## v1.2.4 — 设置页并入自带「远程连接」

**起因**：设置里同时存在“远程访问”（本插件）与“远程连接”（DSH 自带）两个名字相近的入口，用户会点错；而两者本就互补——自带页负责发登录凭据，本插件负责把 GUI 送到公网并加 Passkey 门。

### 修改

- 插件的设置页不再注册独立的设置导航项，改为渲染在自带「远程连接」页面下方（官方扩展点 `settings.remoteConnection.extensions`）。该页上方自带的访问地址、二维码登录、配对申请保持原样。
- 注册设备卡新增一句说明：这个二维码用于**注册设备 Passkey**，不是 DSH 登录凭据——同一页上还有自带的登录二维码，两者含义不同。
- 页面宽度随设置面板自适应（合并后不再固定 760px 上限，与自带卡片同宽）。
- 去除与自带页面的感知重复：区块标题改为「公网入口（隧道 + Passkey）」，intro 精简为一句定位；注册按钮改为「注册设备二维码」、设备卡标题改为「Passkey 设备（公网入口）」；「公网地址」字段提示必须与上方「访问地址」的域名一致；「固定值」卡默认折叠。
- 客户端测试新增断言：注册到扩展点、`id` / `order` / `label` 正确。
- 兼容回退：`src/client.ts` 的 `MERGE_INTO_REMOTE_CONNECTION = false` 可恢复独立导航项（用于没有 `remote-connection` 的 profile）。
- 兼容当前 DSH（0.2.3-alpha.4）：`connection.authenticatedUrl` 已不存在，改为通过 `webserver/entry-url` 事件读取启动令牌；获取失败时不再抛错（此前会连带让设置接口返回 404，页面顶部报错）。
- 隧道状态行只显示状态与重试次数，不再显示 VPS 地址/端口与本机目标（完整目标仍在隧道配置与折叠的「等价命令」里），减少截图或共享屏幕时的信息暴露。

### 升级注意

- 设置里的入口位置变了：**设置 → 远程连接 → 页面下方「远程访问」区块**。Host 端的配置、隧道、Passkey 行为完全不变。
- 只改客户端展示；已保存的配置与状态文件不受影响。

## v1.2.3 — 公网登录页不再提注册入口

**起因**：新装、还没注册任何设备时，```https://<域名>/``` 的登录页会写：

```
这台网关还没有注册任何 Passkey，登录按钮暂时不可用。请先打开注册链接：
https://<域名>/auth?token=…（token 在 dsh 日志的 "one-time enrollment link" 一行，
或在 DSH 的「设置 → 远程访问」里点"生成注册二维码"；链接只能用一次，10 分钟内有效）
```

**先说清楚**：**令牌本身从来不在页面里**（`?token=…` 是字面省略号，从第一版起就是故意的）。但这句话仍然把两样东西印在了任何人都能打开的页面上：

1. 注册入口的**路径**（`/auth?token=`）——一个持票即用的端点；
2. **去哪里拿这张票**（控制台那一行的名字、设置页的按钮）。

在一把设备都没注册时，那条链接就是**接管这个网关的唯一凭据**。告诉陌生人"凭据在哪、怎么拿"，是泄露的第一步；而这些话对陌生人毫无用处，对运营者却有三处更合适的地方。

### 修改

- 登录页（`src/app.ts`）在"还没有注册任何设备"时只说明这一事实：**不出现链接形状、不出现注册路径、不出现"去哪生成"**。注册链接只出现在三处 operator 侧：`dsh` 控制台、`enroll-url.txt`（0600）、本机设置页（回环可编辑）。
- selfcheck 的「the login page and its script are served with a policy」现在逐条断言这五个字符串在**文档与脚本**里都不出现：`?token=`、`/auth?token`、`one-time enrollment link`、`注册链接`、`生成注册二维码`；同时断言那句真话（"还没有注册任何设备"）还在。
- README「开始使用」与 CONTRIBUTING「已知取舍」写清这条规则和理由。

### 未改

`/bootstrap`（只回 `origin`/`rpName`/`enrolled`，无令牌）、`/status`（需只读令牌）、以及 `/auth` 在令牌无效时那句"要重新生成"的提示——那句话服务于**手里正拿着链接**的人，不构成入口泄露。注册流程本身没有变化。

### 验证

- selfcheck **69/69**（含上述五条断言）；`tsc` ×2、`build` 全过。

---

## v1.2.2 — 公网往返：点名"谁把这个域名接走了"

**起因**：一台新机器首装后配置测试失败，报「公网地址回了别的东西：这个域名没有指向本部署（Nginx 指到了别的服务，或 CDN 缓存了旧内容）」。查下去发现是 VPS 上的 Nginx 笔误：新域名的 `server` 块是从旧部署复制来的，**`server_name` 忘了改**（仍是旧域名），于是

- `nginx -t` 报 `conflicting server name "…" ignored`，那个块（`proxy_pass 127.0.0.1:3091`）被 Nginx **整个忽略**；
- 新域名没有匹配的 `server_name`，落到 443 的**默认站点**（同一台 VPS 上的另一个服务），由它回了 403；
- 插件的判定**是对的**，但措辞太笼统——"回了别的东西"没法让人一眼看出是"域名被别的站点接走了"。

### 改进

- **临时转发路径的判定更硬**：nonce 服务对**任何路径、任何方法**都回 200 + nonce，所以在这个分支里回来的任何别的回应都**不可能**是本插件——
  - 502/504 ⇒ `public-port-mismatch`（Nginx 到了 VPS，但该端口上没有隧道）；
  - **任何其他状态码，或 200 但没有 nonce ⇒ 新码 `public-other-upstream`**：「Nginx 把这个域名交给了别的上游，本部署的端口根本没收到请求」，并指出最常见原因是该域名**没有 `server_name`**、落到了默认站点。
- **活链路径**（隧道正在运行时）非 200 ⇒ **新码 `public-live-refused`**：这类回应必然来自本部署自己的网关或它后面的 DSH GUI；**403 = DSH 的浏览器信任围栏**，也就是那台机器启动 `dsh web` 时没加 `--trusted-host <该域名>`。
- **证据带上"谁答的"**：`原始原因` 一行现在附 `Server` 头与响应体前 ~120 字符（单行化、剔控制字符、**不含任何 Cookie**），例如
  `HTTP 403; Server: nginx; body: <html>…forbidden host…`。
- **文档**：README 新增「一台 VPS 上跑多个部署」——`server_name` / `proxy_pass` 端口 / `--trusted-host` 三者必须一一对应；自查用 `nginx -t | grep -i conflict` 与 `curl -H 'Host: <域名>' http://127.0.0.1/`；判据是**新域名应当返回 502**（端口指对了但隧道还没起），若回 403/404/200 就说明被交给了别的站点。CONTRIBUTING 补上这张状态分类表及其推理依据。

### 未改

判定逻辑本身、指纹构成、`public-port-mismatch` 的语义。插件**不读** Nginx 配置、**不在 VPS 上执行 curl**（唯一允许的远端动作仍只是可选的 stale-sshd 释放）。

### 验证

- selfcheck **69/69**：新增「伪 Nginx 回 403 + `Server: nginx` + 面板正文 ⇒ `public-other-upstream`，且证据里能读出状态码、`Server` 头与正文」，并把"回一个 200 固定页面"的期望从 `public-wrong-service` 改为 `public-other-upstream`（同一推理）；活链 403 ⇒ `public-live-refused` 且点名 `--trusted-host`。
- 客户端 **20 项**：两个新码的中文文案 + 原始证据行渲染。
- 现网：VPS 上那一行改回 `server_name xyb.skg.us.ci` 后，`nginx -t` 不再有冲突告警；`xyb.skg.us.ci` 由 **403 → 502**（Nginx 已指对端口，等新机器隧道起来），`dsh.skg.us.ci` 仍 401 不变。

---

## v1.2.1 — 修复：全新安装时第一份配置存不进去

**症状**（新电脑、新装插件，填好所有必填项后点「保存并应用」）：

```
测试失败: 原始原因（英文，插件原文）： no tunnel is configured yet, so there is nothing to test
```

配置一个字也写不进去——页面顶部还会显示「还没填公网地址。在下面填好「公网地址」并保存」，但保存永远不会成功。

### 根因（两个缺陷叠在一起）

1. **测试路由要求"已保存的行"能解析才肯测试。** 首装时行是空的，于是它直接拒绝。而「保存前必须先测试、通过才写入」的闸门**正是要先跑这个测试**——第一次保存因此永远不可能通过，等于把自己锁在门外。
2. **页面发给测试的候选值漏了 `sessionTtlHours`（会话有效期）。** 它是解析配置的必填项，所以即使修好第 1 点，候选仍会因缺字段而失败。

### 修复

- 测试路由不再要求已保存的行能解析：拿**表单里的值**（叠加已保存行的其余字段）交给同一个 `resolveConfig()` 解析并测试。这份候选值与随后写入的值由同一个解析器产生，所以不可能不是同一组。
- 半填的表单不再报"故障"，而是 `code: incomplete`：页面用中文说明「配置还没填全」，原始英文原因那一行会点名缺的是哪一项。
- **状态文件按需创建**：`apply()` 只为能解析的行建 store，首装没有 store，所以测试会按候选配置的 `stateFile` 自己建/加载一个并把指纹写进去——这份指纹正是保存后启动时要核对的那一份。
- 页面发送的候选值补齐 `sessionTtlHours`，并新增客户端检查确保候选里带齐所有必填项。

### 升级

更新插件、重载插件行（或重启 DSH）后**直接可用**；已经在运行的部署不受影响（它们的行本来就是完整的，行为没有任何变化）。

### 验证

- selfcheck **69/69**，新增「a brand-new row can be tested before anything is saved」：空行 → 测试通过 → 指纹写入且与"保存后要核对的那一份"逐字节一致；半填 → `incomplete` 且点名 `publicOrigin`。
- 客户端 **20 项**，新增候选字段完整性断言（缺任何一个必填项即失败）。

---

## v1.2.0 — 测试必须证明公网真的通

**这个版本堵的洞**：SSH 认证成功、端口也绑得上，但 Nginx 的 `proxy_pass` 指向的是另一个端口 ⇒ 公网 502，而旧的「测试连接」照样通过。**从本版本起，这种情况在保存前就会被拦住。**

### 新增

- **「测试连接」扩为六个阶段，并报出死在哪一步**：离线地址语法 → 本机 `客户端端口` 上真有 DSH 应答 → 私钥可读可解析 → SSH 连接 + 认证 → **VPS 上能绑住 `服务端端口`**（`forwardIn`，随即释放）→ **公网往返**。
- **公网往返（nonce 证明）**：测试自己起一个只回答随机 nonce 的临时 loopback 服务，把转发收到的连接桥接过去，然后 `GET <公网地址>/__dsh-sync-remote-probe/<nonce>`。**nonce 回来** ⇒ DNS → Nginx → VPS `127.0.0.1:<服务端端口>` → 这条 SSH 会话 → 本进程，整条链成立。
  - `502/504` ⇒ 明确报告「Nginx 到了 VPS，但那个端口上没有隧道」，并提示把 `proxy_pass` 改成与「服务端端口」一致；
  - `200` 但没有 nonce ⇒ 域名指向了别处（别的服务 / CDN 缓存）；
  - 连接/DNS/TLS 失败 ⇒ 从这台机器访问不到自己的公网地址。
- **活链签名分支**：端口只能绑一次，所以当**正在运行的隧道**已占着候选端口时（改的是别的字段），测试不重复绑，改为向活链索取只有本网关能给出的签名——带状态文件只读令牌请求 `<公网地址>/status`（200 + JSON 里有 `origin`），无令牌时退化为 `<公网地址>/signin` + CSP `default-src 'none'`。没有这个分支，测试一组没改过的值会把健康部署误报成故障。
- **测试结果结构化**：Host 回报 `stage` + 稳定的 `code` + 英文 `evidence`；设置页按 `code` 出中文原因，英文原文单独一行挂「原始原因（英文，插件原文）：」。

### 变更

- **配置指纹扩大**：`serverPort`、`clientPort`、`publicOrigin` 与原来的五个 SSH 值一起纳入。规则是"测试证明过的值全部在内"——否则手改配置文件仍能绕开校验。改这几个值现在都要重测一次（保存闸门里也加了它们）。

### 升级注意

- **升级后第一次启动会显示 `untested（配置未验证）`**：指纹的组成变了，旧记录不再匹配。这是刻意的 fail closed ——**在设置页点一次「测试连接」**即恢复（这次测试会走完六个阶段）。
- **改「服务端端口」的顺序**：先改 Nginx 的 `proxy_pass`，再点测试。否则第 6 阶段到达的是旧端口上的旧隧道，测试会失败。

### 已知限制

- 公网往返只在**测试 / 保存前**跑，**运行期不做巡检**：隧道起来之后 Nginx 被改坏，插件不会主动发现（设置页仍显示 `listening`，公网 502）。
- 往返要求运行 DSH 的机器能访问自己的公网域名（走 DNS + TLS，与手机同一条路）。内网 split DNS 或本机出网受限时会失败；**没有"跳过公网校验"的开关**——跳过就等于放行一组端口没验证过的配置。
- 测试的第 5、6 阶段会在 VPS 上临时占用 `127.0.0.1:<服务端端口>` 约 1 秒（仅回环），结束时释放，VPS 与本机都不留监听。

### 验证

- `npm run check`（宿主 + 客户端两套 `tsc --noEmit`）通过；`npm test` 通过：**selfcheck 68/68**、客户端检查全过。
- 自检**不需要真实 VPS 或域名**：ssh2 自带的 `Server` 夹具实现了 `tcpip-forward`（绑请求的 loopback 端口、每条连接用 `forwardOut` 交回客户端、会话结束连同监听一起收掉），"伪 Nginx"把请求转发到指定端口，`publicOrigin` 指向它——所以那条链在自检里是真跑的，不是 mock。新增用例覆盖：端口不一致 ⇒ `public-port-mismatch`、端口被占 ⇒ `forward-refused`、活链签名必须带令牌、指纹随三个新值变化、页面按 `code` 出中文。
- 现网验收（`node test/acceptance.mts`）：**18 passed / 0 failed**，含「公网 origin 经 Nginx 与隧道可访问」与「围栏 401 ⇒ 隧道 listening」。

---

## v1.1.0 — 围栏 gate、失败分类、测试通过才允许保存

### 新增

- **测试连接 + 配置指纹**：`保存并应用` 发现草稿动了隧道字段时，先拨一次 VPS 验证，**成功了才写入**；成功即把指纹（`host, port, user, privateKeyFile, passphrase` 的加盐哈希）记进状态文件的 `tunnelTests`（最多 8 条，最新在前）。插件行每次加载，`TunnelManager.start()` 在**读私钥之前**比对指纹；不在环里就进 `untested`：不拨号、不绑 listener、不重连。**手工改配置文件因此无效。**
  - 存"环"而不是单值：避免"测了新值但没保存/保存被回滚"把正在运行的好配置拖成未验证。
- **安全围栏 gate**：DSH 的浏览器信任围栏拒绝公网 authority 时（启动 `dsh web` 少了 `--trusted-host`，或信任的是别的域名），插件**什么都不开**——不发 `forwardIn`（VPS 上无监听），本机网关端口也不绑定。围栏探测等 Loader 装载完成后才发；`403`/`401` 一次定案，"不确定"的答复（无响应 / 404 / 5xx）重试最多 3 次后按"不暴露"处理。
- **本机 listener 只在 SSH 认证成功后绑定**：私钥、口令、认证、主机密钥任一失败 ⇒ 本机没有网关监听，而不是"隧道挂了但网关还在监听"。
- **SSH 失败分类与重试策略**：`key` / `auth` / `host-key` 是终态，**不重连**，各自给出该改的字段；`dns` / `unreachable` / `handshake-timeout` / `forward-refused` / `dropped` 指数退避重连（上限 60 秒，连续多次从未成功则判定"疑似配置错误"并放慢到 5 分钟），控制台日志节流。
- **可选释放 VPS 上的残留端口**：`tunnel.releaseStaleForward`（默认关）或连续 3 次 `forward-refused` 后自动执行；只在**证明**占用者是持有 `127.0.0.1:<服务端端口>` 的 `sshd` 时才 `SIGTERM`，`fuser` 的结果只做报告，不升级到 `SIGKILL`、不重启 VPS、不自动换端口。
- **地址语法闸门（离线）**：`185.201.227.601`、`vps:22`、`ssh://vps`、`user@vps`、`[::1]`、含空格等值在**拨号之前**就被拒，并就地说明是"地址:端口"还是"IP 无效"。

### 变更

- **设置页只有回环页面可编辑**：写规则 = DSH 文档接受写入 + 本机回环页；公网页面只读并给出黄色说明（不是故障）。`ssh -L` 建立的 127.0.0.1 访问算回环。此前页面按一个 DSH 并不存在的字段（`snapshot.mode`）判断可写性，导致**任何页面都编辑不了**——本版本修掉的就是它。
- **所有失败文案改为"结构化事实 + 中文解释"**：围栏拒绝、隧道失败分类、`untested` 各有专用文案；ssh2 的原文只在真正是证据时保留，并标注「原始原因（英文，插件原文）：」。
- 旧的 `/api/sync-remote/*` 前缀命名空间移除。

### 升级注意

- 已有部署第一次启动会显示 `untested`（老配置没有验证记录），点一次「测试连接」即恢复。刻意 fail closed：宁可停一次，也不放行一组没人验证过的值。

### 验证

- selfcheck 66/66、客户端字段与文案检查全过；自检里有源码守卫断言"只有两处能启动隧道，且都在围栏 gate 之后"。

---

## v1.0.0 — 首个版本

一条 SSH 反向隧道，把本机 DSH Web GUI 通过一台 VPS 发布到公网；网关用 Passkey（指纹 / 面容 / Windows Hello / 安全密钥）挡在前面。

### 包含

- **反向隧道**：`ssh -R 127.0.0.1:<服务端端口>:127.0.0.1:<客户端端口>` 由插件在进程内维护（ssh2），断线自动重连。
- **Passkey 网关**（`@simplewebauthn/server`，`userVerification: required`，无降级开关）：`/signin` 登录页、`/auth` 一次性注册链接（默认 10 分钟、一次有效、附二维码 SVG）。
- **门禁语义**：未认证的导航 303 到登录页；未认证的 `/api` 一律 401；未认证的 WebSocket 升级（含 `/api/remote.mux`）401——请求永远不会到达上游。
- **会话 Cookie**：`dsh-gw-session`，`HttpOnly` + `Secure` + `SameSite=Strict`，HMAC 签名，密钥存在状态文件里（0600，原子写）。
- **只读状态端点** `/status`：凭状态文件里的令牌访问，**不把 Host 头当凭证**（反代保留浏览器 Host，所以它可伪造）。
- **透明代理**：Host / Origin / Cookie 原样转发，上游响应与 WebSocket 数据逐字节透传。
- **主机密钥 TOFU 固定**：首次连接记录指纹，之后不匹配即拒绝并提示「重新信任」。
- **DSH 自动登录重定向**：带上启动时的一次性令牌，成功后回到原目的地，含防循环与开放重定向防护。
- **一次性链接落盘**：`enroll-url.txt`（0600），链接被用掉、过期或进程重启即删除。

### 验证

- selfcheck 覆盖签名 Cookie、状态文件、反向代理（含真实 WebSocket 101 往返）、Passkey 仪式、限流、注册链接生命周期等。

---

## 附：把上面的内容发布成 GitHub Release

`gh` CLI 已安装并登录时：

```bash
gh release create v1.2.0 --title "v1.2.0 — 测试必须证明公网真的通" --notes-file CHANGELOG.md
```

更省事的办法：打开 <https://github.com/allynv/dsh-sync-remote/releases/new>，选择已推送的 tag，标题写版本号，正文粘贴本文件里对应小节。三个标签都已经推送到 `origin`。
