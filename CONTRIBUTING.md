# 开发与内部说明

面向要改这个插件、或要深挖技术细节的人。安装与使用请看 [README.md](README.md)。

## 开发

```powershell
npm install          # 或 pnpm install
npm run build        # 清空 lib/，再生成宿主产物和两个浏览器 bundle
npm run check        # 两套 tsc --noEmit，必须 0 报错
npm test             # 构建 + selfcheck + 客户端检查 + 文档检查
npm run accept       # 对着正在运行的部署做验收（见下）
```

不装 bundle 直接开发时，可以用 `dsh --profile web --patch <仓库目录>\cordis.yml` 覆盖挂载。

## 构建与产物

- `lib/` 随源码提交，入口指向 `lib/*.js`。从 GitHub 安装时包会被复制进 profile 的 `node_modules`，而 Node 的类型擦除拒绝那里的 `.ts`；所以改 `src/` 后必须 `npm run build` 并提交 `lib/`。[verify.yml](.github/workflows/verify.yml) 会构建、跑测试，并核对 `git diff --exit-code -- lib`。
- 源码按 Node 可擦除 TypeScript 写：相对导入带 `.ts` 扩展名；不用 `enum`、`namespace`、构造函数参数属性。类型检查要单独跑 `npm run check`。
- 浏览器脚本必须构建。`src/client.ts` 是经典脚本，不能有顶层 `export`/`import`（类型导入除外）；`src/app.ts` 是模块脚本，可以有 `export`。构建后刷新页面，仍看到旧页面就重启 `dsh`。
- 四份 tsconfig：根配置检查宿主（故意无 DOM）；`tsconfig.client.json` 检查浏览器与客户端测试；`tsconfig.build.json`/`tsconfig.host.json` 分别输出浏览器与宿主产物。
- `lib/` 加载若缺产物会直接报错并提示构建命令，不会变成空白页。

## 代码地图

| 文件 | 职责 |
| :--- | :--- |
| [src/index.ts](src/index.ts) | 插件入口、启动探测、生命周期、本机链接打印 |
| [src/config.ts](src/config.ts) | `Config`、`resolveConfig`、地址检查、配置指纹 |
| [src/types.ts](src/types.ts) | 共享类型 |
| [src/state.ts](src/state.ts) | 状态文件、签名密钥、Passkey、已验证指纹环、原子写 |
| [src/session-cookie.ts](src/session-cookie.ts) | HMAC 签名 Cookie 的签发与校验、用途区分 |
| [src/webauthn.ts](src/webauthn.ts) | 注册/登录 ceremony、challenge |
| [src/gateway.ts](src/gateway.ts) | HTTP/WebSocket 反代、鉴权、一次性注册令牌、自动登录重定向、限流 |
| [src/tunnel.ts](src/tunnel.ts) | `ssh2` 反向隧道、重连与失败分类、主机密钥、未验证闸门 |
| [src/probe.ts](src/probe.ts) | “测试连接”六步检查 |
| [src/remote-release.ts](src/remote-release.ts) | 释放 VPS 端口的固定命令与判定 |
| [src/pages.ts](src/pages.ts) / [src/app.ts](src/app.ts) | 登录/注册页的 HTML/CSP 与页面脚本 |
| [src/status.ts](src/status.ts) / [src/routes.ts](src/routes.ts) / [src/qr.ts](src/qr.ts) | 设置页数据、Host 侧 `/api` 路由、二维码 |
| [src/client.ts](src/client.ts) | 设置页本体 |
| [test/selfcheck.mts](test/selfcheck.mts) / [test/client.spec.mts](test/client.spec.mts) / [test/acceptance.mts](test/acceptance.mts) / [test/docs.mts](test/docs.mts) | 自检 / 客户端检查 / 部署验收 / 文档检查 |

## 配置契约

日常请用设置页；手改 YAML 时写法如下。字段含义与必填/可选以 [README.md](README.md) 的配置表为准；`Config` 的字段就是全部可配项，插件不读任何环境变量，表单输入的值也不会被暗中补默认。

```yaml
- insert:
    - id: dsh-sync-remote
      name: '@allynv/dsh-sync-remote'
      config:
        publicOrigin: https://dsh.example.com
        serverPort: 3090
        clientPort: 3080
        sessionTtlHours: 720
        tunnel:
          host: 203.0.113.10
          port: 22
          user: root
          privateKeyFile: C:\Users\me\.ssh\id_ed25519
```

- `tunnel.enabled` 是例外开关：不填时，VPS 地址、用户、私钥齐备即自动开启；设 `false` 可只留网关、不开隧道。`tunnel.passphrase` 可选，`tunnel.releaseStaleForward` 默认关闭。
- 未填 `publicOrigin` 时插件只打一行提示后保持空闲；填了但值不合法会打 `error` 并关闭入口，**但插件行保持激活**——设置页是修配置的地方，行卸载了就没有修复界面。
- 私钥支持 OpenSSH、PKCS#1、SEC1、PuTTY PPK；**PKCS#8 会被拒绝**。`tunnel.port` 是 VPS 的 SSH 端口，不是 `serverPort`。
- 等价命令：`ssh -i <tunnel.privateKeyFile> -p <tunnel.port> -N -R <serverPort>:127.0.0.1:<serverPort> <tunnel.user>@<tunnel.host>`。`-R` 右侧是本机网关端口（等于 `serverPort`），网关再转给 `clientPort`。

## 必须保持的行为

### 启动

- 只有两处能启动隧道：围栏 gate 的接受分支，以及 `tunnel.enabled: false` 的分支。selfcheck 有源码断言盯着这个数字。
- 顺序：等 Loader 完成 → 探测 DSH 信任围栏（`Host` 用公网 authority；401 通过，403 表示公网 authority 未被 DSH 信任（常见是缺 `--trusted-host` 或域名写错）；不确定的答复重试 3 次后仍按不可用处理）→ 比对指纹（`untested` 不启动）→ **SSH 认证成功后**才 `gateway.listen()`，随后 `forwardIn`。
- 围栏拒绝、指纹不符、密钥/口令不可用时不拨号；认证或主机密钥失败止于 SSH 连接阶段。以上情况都不发 `forwardIn`、不绑本机 listener、不重试（主机密钥要先“重新信任”）。设置页由 DSH 自己的 3080 提供，不依赖网关；注册链接只在 gate 接受后生成。
- 控制台只打印本机链接和需要人处理的事；不要改回 `ctx.logger`（`dsh web` profile 里它不落控制台）。

### 测试连接与配置指纹

- 测试路由不要求已保存的行可解析：表单草稿叠到已保存行的其余字段上，走同一个 `resolveConfig()`；半填表单返回 `incomplete` 并点名缺项。全新安装测试时会按需创建状态文件，通过后写入指纹，与保存后启动核对的是同一份。
- 六步及失败含义：`syntax` 地址/端口语法；`local-gui` 本机 DSH 应答；`key` 读/解析私钥（含口令）；`ssh` 连接与认证；`forward` 在 VPS 上绑定 `serverPort`；`public` 公网往返。失败返回稳定的 `code` 与英文证据，页面按 `code` 出中文。
- `public` 有两种取证：没有活链时临时转发并用随机 nonce 证明“DNS → Nginx → 127.0.0.1:serverPort → SSH → 本进程”成立；正在运行的隧道占着端口时，改用只读令牌请求 `<publicOrigin>/status`（或 `/signin` 的 CSP）验证活链。第 5、6 步在 `finally` 中释放，host key 只比对、不写钉。
- 密码学意义上的配置指纹：`host`、`port`、`user`、`privateKeyFile`、加盐后的 `passphrase` 哈希、`serverPort`、`clientPort`、`publicOrigin`。规则是**测试证明过的值全部在内**。测试成功后，把指纹前插进状态文件的 `tunnelTests` 环（最多 8 条）；`start()` 在读取私钥前先比对，未命中即 `untested`。页面保存发现这些字段变化时，先测试草稿，成功才写入配置。
- 公网往返只在测试/保存前执行，运行期不做巡检。

### 失败与重试

- `key`、`auth`、`host-key`（直到“重新信任”）、`local` 是终态，不自动重试。
- `dns`、`unreachable`、`handshake-timeout`、`forward-refused`、`dropped`、`unknown` 自动重连。退避上限 60 秒；`attempts ≥ 5` 且从未成功过的部署放慢到 5 分钟，这只是退避档位，不再断言“配置错误”。
- 失败日志首次完整打印，之后只在类别变化或每 10 次打印。页面“立即重试”走与启动相同的围栏和指纹闸门。

### 释放 VPS 上的残留端口

- 开关 `tunnel.releaseStaleForward` 默认关闭；连续 3 次 `forward-refused` 会自动尝试一次，也有手动按钮；Host 侧会再次检查开关，不信任页面。
- 逻辑在 [src/remote-release.ts](src/remote-release.ts)：固定命令、严格解析 `ss -ltnp`；必须同时证明本地地址是 `127.0.0.1:<serverPort>` 且进程名是 `sshd`，才 `SIGTERM` 结束该 PID。占用者不是 sshd、PID 不可见、或没有 `ss`，只报告不动手；`fuser` 仅作报告回退，不能授权结束进程。
- 根治是 VPS 的 `sshd_config` 加 `ClientAliveInterval 30`、`ClientAliveCountMax 3`，然后 reload `sshd`。

### 安全边界

- 转发未认证的请求不会到达 DSH；未认证导航 303 到 `/signin`，`/api` 和 WebSocket 升级一律 401。
- 代理原样透传 `Host`、`Origin`、`Referer`、`Sec-Fetch-*`，只丢弃逐跳头。`Host` 不能改：DSH 的 Cookie 名由它派生；403 是 Host 不受信，不是要改写 Host。
- 会话 Cookie 是 `HttpOnly` + `Secure` + `SameSite=Strict` 的 HMAC 签名 Cookie。同一密钥签 `session`/`next`/`enrollment` 三种用途，读取时必须核对受众，防止改个 Cookie 名绕过 Passkey。
- `/status` 只认状态文件里的独立只读 `statusToken`，不是 Host、也不是签名密钥；推荐用 `x-dsh-gw-status` 请求头，避免进 Nginx 访问日志。
- 隧道主机密钥首次连接 TOFU 并写入状态文件；之后不匹配必须拒绝，绝不静默重钉。状态文件损坏或版本不符时加载失败，不清空凭据。
- 注册令牌只存在内存中、一次性；链接被使用、替换或进程退出时立即删除 `enroll-url.txt`（0600）；清空最后一个 Passkey 时同步吊销待用注册链接并删除该文件。公网登录/注册页带严格 CSP，不携带注册令牌、注册路径或二维码/链接；未注册时的登录提示只说明要在运行 DSH 的机器上配置二维码或链接。登录/注册限流为 5 分钟 30 次。

### 网关路由

精确匹配这些根路径：`/auth`、`/auth/options`、`/auth/verify`、`/enroll`、`/enroll/options`、`/enroll/verify`、`/signin`、`/app.js`、`/bootstrap`、`/logout`、`/status`、`/passkeys/remove`；其余全部转发给 DSH。`/auth/extra`、`/statuses` 之类的邻近路径会转发。selfcheck 断言网关路径集合与 Host 路由表、登录页请求的 URL 对齐。

## 验收

### A 段：随时可跑的自检

```powershell
node test/selfcheck.mts
node test/client.spec.mts
npm run docs:check
```

期望三条都通过、退出码 0。自检覆盖 Cookie、状态文件、代理与真实 WebSocket 往返、隧道失败与主机密钥、测试六阶段及公网往返各结局、指纹闸门、一次性链接、自动登录、产物与路径护栏；文档检查覆盖链接、脚本、字段、版本、发布格式与长度预算。

### B 段：对运行中的部署验收

```powershell
node test/acceptance.mts                 # 含公网检查
node test/acceptance.mts --local         # 只查本机回环
node test/acceptance.mts --port 3091     # 网关端口不是 3090
node test/acceptance.mts --state <file>  # 状态文件不在默认路径
```

脚本从状态文件取只读令牌，再发现部署；检查围栏、本机 DSH、网关监听、匿名拒绝、一次性链接、公网 HTTPS/WebSocket 升级等。期望 `PASS: N passed, 0 failed`。

### C 段：人工验收（需要手机/Passkey）

1. 注册第一台设备后自动进入 DSH；手机与电脑同时打开，发一条消息，另一边实时出现。
2. Cookie `dsh-gw-session` 在 DevTools 中为 `HttpOnly`、`Secure`、`SameSite=Strict`。
3. 去掉 `--trusted-host` 重启：设置页隧道 `blocked`、网关“未启动”；VPS 上 `ss -ltnp | grep 3090` 无输出，本机 `Test-NetConnection 127.0.0.1 -Port 3090` 失败。加回参数后恢复。
4. 手改配置里的 VPS 地址并重启：隧道 `untested`，两处都无监听；点“测试连接”后通过才启动。
5. 把“服务端端口”改成 3000 而 Nginx 仍指向 3090：测试与保存都被拦住。改 Nginx 后再测通过。反向验证：测试通过后手改 Nginx，插件不会主动发现（运行期不做巡检）。
6. 同一个注册链接再打开一次失败；重新生成后旧链接立即失效。
7. 删到只剩 1 把 Passkey 时点删除需二次确认，确认后列表清空；同时作废待用注册链接并删除 `enroll-url.txt`，旧链接打开返回 403；随后点「注册设备二维码」可生成新链接并完成注册。用公网域名打开同一设置项是只读（有说明横幅），本机回环页面可编辑。
8. 私钥路径改成不存在的文件后点“保存并应用”：先测试失败，配置没有写入，插件行没有重启。

### D 段：VPS 侧确认

```sh
sudo ss -ltnp | grep 3090     # 期望 127.0.0.1:3090，且由 sshd 持有
sudo nginx -t && sudo systemctl reload nginx
```

## 发布与升级

- 改源码后：`npm run build` → `npm run check` → `npm test` → 确认 `lib/` 与 `src/` 一起进入提交 → 升 `package.json` 版本并加 CHANGELOG 小节。
- [release.yml](.github/workflows/release.yml) 会为已存在但尚无 Release 的标签创建 Release：按 `^## (v\d+\.\d+\.\d+)\b` 切分 [CHANGELOG.md](CHANGELOG.md)，该小节正文就是 Release 正文。已存在的 Release 不会更新；不要改二级标题格式，也不要在版本小节内插入新的 `## ` 标题。
- `engines.dsh` 只设下限：更老的 DSH 明确拒绝，新版本继续尝试加载。DSH 升级后用新版本启动一次，确认没有 `1 entry did not activate`、设置页区块还在；有真实部署再跑 `npm run accept`。
- 用户侧升级插件只需重新安装来源，不需要重装 DSH；只升级 DSH 时插件入口已是 JS，也不依赖 Node 的类型擦除。

## 取舍

- `userVerification` 固定为 `required`，没有降级开关。
- `@deepseek-ai/schemastery` 和 `cosmokit` 按宿主 vendored 版本对齐；设置页依赖 `schema.toJSON()` 的信封，升 DSH 时先确认两者匹配。
- 自动登录重定向会把 DSH 启动令牌放进一次 303 的 `Location`；不想让它进浏览器历史，可以在 [src/index.ts](src/index.ts) 不传 `dshEntry`，代价是新设备注册后要手动打开 `dsh web` 打印的 `?token=` 链接。
- `@simplewebauthn/server` 导入时可能打印 Node 实验特性警告，与功能无关。
