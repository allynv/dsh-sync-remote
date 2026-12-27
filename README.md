# dsh-sync-remote

用一条 SSH 反向隧道，把本机 DSH Web GUI 发布到 VPS；公网入口前再加一道 Passkey 门。本机 DSH 只监听回环，VPS 只跑自带的 sshd 和 Nginx。

```text
手机/外部浏览器
  │ https://dsh.example.com
  ▼
VPS: Nginx ──► 127.0.0.1:3090 (sshd 转发)
                         │ SSH 反向隧道
                         ▼
本机: 网关 127.0.0.1:3090 ──► DSH Web GUI 127.0.0.1:3080
```

未通过 Passkey 的请求到不了 DSH。DSH 自己的启动令牌和登录 Cookie 仍然有效。

## 需要什么

- 一台有公网 IP 的 VPS：装好 Nginx 和证书，SSH 能登录。
- 一个解析到这台 VPS 的域名，例如 `dsh.example.com`。
- 本机能运行 `dsh web`（默认 `http://127.0.0.1:3080`）。
- 一把 SSH 私钥，建议专门为这个隧道生成。
- Node.js 26+（插件跟随 DSH 进程运行）。

## 安装

让 agent 调用 `plugin_manager install_bundle`，`target` 传 `github:allynv/dsh-sync-remote`。包内自带 `lib/`，不需要在本机 clone、安装依赖或构建；之后升级 DSH 也不需要重装插件。

装好后插件默认空闲，本机 `http://127.0.0.1:3080` 照常可用；填好配置才启用。源码开发或改代码见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 配置

打开本机设置页 `http://127.0.0.1:3080` → **设置 → 远程连接**，在页面下方本插件的 **远程访问** 区块填写。设置页只能在本机用回环地址编辑；用公网域名打开时是只读的。

| 字段（配置键） | 填什么 | 必填 |
| :--- | :--- | :--- |
| 公网地址 `publicOrigin` | 浏览器访问的 origin，如 `https://dsh.example.com`，不带路径 | 必填 |
| 服务端端口 `serverPort` | VPS 上隧道监听的端口，必须等于 Nginx 的 `proxy_pass` 端口，如 `3090` | 必填 |
| 客户端端口 `clientPort` | 本机 `dsh web` 的端口，如 `3080` | 必填 |
| 会话有效期 `sessionTtlHours` | 登录保持多少小时，如 `720`（30 天） | 必填 |
| VPS 地址 `tunnel.host` | SSH 目标，如 `203.0.113.10` | 必填 |
| VPS 的 SSH 端口 `tunnel.port` | 登录 VPS 的 SSH 端口，通常是 `22`；不是服务端端口 | 必填 |
| SSH 用户 `tunnel.user` | 如 `root` | 必填 |
| 私钥绝对路径 `tunnel.privateKeyFile` | 如 `C:\Users\me\.ssh\dsh_tunnel_ed25519` | 必填 |
| 私钥口令 `tunnel.passphrase` | 私钥有口令时填 | 可选 |
| 启用隧道 `tunnel.enabled` | 「自动」表示 VPS 地址、用户、私钥齐备就开启 | 可选 |
| 释放 VPS 端口 `tunnel.releaseStaleForward` | 默认关闭；开启后仅在确认占用者是 sshd 时结束它 | 可选 |

三个端口别填混：**服务端端口**是 Nginx `proxy_pass` 指向的 VPS 端口；**客户端端口**是本机 `dsh web` 的端口；**VPS 的 SSH 端口**通常就是 `22`。

首次配置，或改动公网地址、服务端端口、客户端端口、VPS 地址、VPS 的 SSH 端口、SSH 用户、私钥路径或口令时，保存前会先测试连接：地址语法 → 本机 DSH → 私钥 → SSH 认证 → VPS 端口能否绑定 → 公网往返。全部通过才写入这些改动；失败时页面点名卡在哪一步，配置不会写入。测试只临时占用端口，结束时释放。

- 全新安装也可以填完后直接「保存并应用」；插件会用表单里的值测试，通过才写入。
- 测试通过的值会生成“配置指纹”。之后若手工改配置导致指纹不符，插件显示 `untested`，不拨号、不监听；先测试通过再保存。
- 改「服务端端口」时，先改 Nginx 的 `proxy_pass`，再测试。

## 启动 DSH

```powershell
dsh --profile web --public-url https://dsh.example.com/ --trusted-host dsh.example.com
```

两个参数**必须加**：

- `--trusted-host`：让 DSH 接受公网域名。少了它，插件什么都不开——VPS 上没有监听，本机网关也不监听。
- `--public-url`：让 DSH 用公网地址生成一次性登录链接。

改完参数重启 `dsh` 即生效。

## VPS 配置（一次）

**sshd** 保持默认的 `GatewayPorts no`；不需要开放 3090，也不需要额外开关。

**Nginx** 把域名反代到 `127.0.0.1:3090`：

```nginx
# 放在 http {} 里，WebSocket 需要：
map $http_upgrade $connection_upgrade { default upgrade; '' close; }

server {
    server_name dsh.example.com;

    location / {
        proxy_pass http://127.0.0.1:3090;
        proxy_set_header Host $host;          # 必须保留：DSH 按它判断是否信任
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_buffering off;                  # SSE
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_cookie_flags ~ secure httponly;
    }
}
```

证书按平时的方式配置。确认只监听回环：

```sh
sudo ss -ltnp | grep 3090    # 期望 127.0.0.1:3090；若是 0.0.0.0，检查 sshd 的 GatewayPorts
```

### 一台 VPS 跑多个部署

每套部署一个 `server` 块；三处必须一致：`server_name`、`proxy_pass` 端口、那台机器启动 DSH 时的 `--trusted-host`。复制配置后自查：

```sh
sudo nginx -t | grep -i conflict
curl -sS -o /dev/null -w '%{http_code}\n' -H 'Host: xyb.example.com' http://127.0.0.1/
```

出现 `conflicting server name` 表示这个域名被忽略、会落到默认站点。新域名在隧道还没起来时应返回 **502**；返回 403/404/200 说明它被交给了别的站点。

## 注册与使用

1. 打开本机设置页 → 「注册设备二维码」→ 手机扫码 → 指纹/面容/PIN → 确认后自动进入 DSH。公网入口启用且还没有 Passkey 时，启动已自动生成一条注册链接，打印在 `dsh` 控制台，并写入 `~/.dsh/dsh-sync-remote/enroll-url.txt`。
2. 注册链接只出现在三处：`dsh` 控制台、上面的文件、本机设置页。公网登录页不显示注册二维码或链接、不透露注册路径；未注册设备时只提示要在运行 DSH 的机器上配置二维码或链接。每个链接或二维码只能用一次，**10 分钟**内有效；重启后旧链接失效。
3. 之后访问 `https://dsh.example.com`：先过 Passkey，再进入 GUI；会话保持时间取「会话有效期」（例如 `720` 小时 = 30 天）。
4. 加设备：在设置页再生成二维码。删设备：在「已注册设备」里删除；**最后一个 Passkey 也可以删除**（同时作废待用注册链接并删除 `enroll-url.txt`，之后点「注册设备二维码」重新注册）。

## 安全要点

- 隧道私钥尽量只允许这个转发。在 VPS 的 `~/.ssh/authorized_keys` 里加：
  ```
  restrict,port-forwarding,permitlisten="127.0.0.1:3090" ssh-ed25519 AAAA…your-key… dsh-sync-remote
  ```
  这样这把钥匙不能开 shell、不能执行命令、不能开别的端口。
- DSH 打印的 `?token=…` 链接本身就是登录凭据，别公开。
- `~/.dsh/dsh-sync-remote/state.json` 保存签名密钥和 Passkey，等同于身份凭据；按私钥保管，备份它等于备份身份。
- 登录/注册接口按来源限流（5 分钟 30 次）；超限会延迟响应，不会锁死你自己。

## 常见问题

| 现象 | 处理 |
| :--- | :--- |
| 公网打不开；设置页隧道 `blocked`、网关「未启动」 | 启动少了 `--trusted-host`，或其中的域名写错。按正确域名补上并重启。此时 VPS 和本机应都没有 3090 监听，这是保护，不是故障。 |
| 公网 502，插件日志却显示隧道正常 | 「服务端端口」与 Nginx `proxy_pass` 不一致。先改 Nginx，再测试并保存。 |
| 启动参数已带对，隧道仍显示 `untested`、网关「未启动」 | 启动参数只解决信任和公网地址，不代替连接测试。手工改配置或升级后没有匹配的测试指纹时，插件不拨号、不绑端口。点「测试连接」，通过后会自动重拨；需要保存时再保存。 |
| 测试连接报「本机客户端端口上没有 DSH」 | 「客户端端口」不是 `dsh web` 的实际端口。 |
| 测试连接报 `key` | 私钥读不到、口令不对或格式不支持。支持 OpenSSH、PKCS#1、SEC1、PuTTY PPK；PKCS#8 会被拒绝。 |
| 测试连接报 `auth` | SSH 用户写错、公钥未加入目标用户的 `authorized_keys`，或被 sshd 策略挡住。 |
| 测试连接报 `host-key` | 主机密钥与已固定的不符。确认是自己的 VPS 后点「重新信任」；否则核对 VPS 地址。 |
| 测试连接报公网域名没有回到本机 | 可能是 `proxy_pass` 端口不对、域名落到了别的站点，或这台机器访问不到公网地址。页面会给出具体原因。 |
| 测试连接报 VPS 拒绝监听服务端端口 | 端口被占或 sshd 禁止转发。查看占用者；可用「释放 VPS 端口」（默认关闭）。 |
| 状态为 `reconnecting` | 配置已通过测试，问题在网络或 VPS；插件会自动重连，期间公网 502。 |
| 手机扫码提示链接无效 | 链接只能用一次、10 分钟有效。回设置页重新生成。 |

## 已知限制

- 一个插件行只支持一台 VPS、一条端口映射。
- 测试的公网往返要求运行 DSH 的**本机必须能访问**自己的公网地址；没有跳过公网校验的开关。
- 测试只在测试连接和保存前执行，**运行期不做巡检**。之后 Nginx 被改坏，插件不会发现：设置页仍显示隧道正常，公网却可能 502。
- 不支持子路径，如 `https://example.com/dsh/`；本插件按 origin 根路径设计。
- 升级自更早版本时，如果显示 `untested`，点一次「测试连接」即可。

## 更多

开发、测试与内部约束见 [CONTRIBUTING.md](CONTRIBUTING.md)；版本变化与升级动作见 [CHANGELOG.md](CHANGELOG.md)。许可证 [MIT](LICENSE)。
