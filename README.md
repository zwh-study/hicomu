# HiComu

社区 + 个人双层的迷你社区站（Next.js App Router，零额外运行时依赖，数据落 `data/` 目录的 JSON/JSONL）。

## Run

```bash
npm install
cp .env.example .env.local   # 填一个长随机的 SESSION_SECRET
npm run dev                  # http://localhost:3000
```

生产方式：`npm run build && npm start`（同样需要 `.env.local`）。

环境变量：

| 变量 | 作用 |
|---|---|
| `SESSION_SECRET` | 会话签名密钥；生产环境必填，缺失会拒绝启动 |
| `HICOMU_DATA_DIR` | 数据目录（默认仓库下的 `data/`），服务器与脚本必须指向同一份 |
| `HICOMU_INSECURE_COOKIES=1` | 纯 HTTP 内网部署时去掉 Cookie 的 `Secure` 标记；HTTPS 部署不要设 |

## 注册与邀请

注册需要站点邀请码，用 CLI 现铸一个（写入 `data/site-invites.json`，单次有效）：

```bash
npm run invite
```

把打印出的码填进 `/register`。

## Test

```bash
npm test
```

## Acceptance

M1 验收脚本对**运行中的服务器**做端到端检查（设计文档 §10.3 的八项）。两个终端：

```bash
# 终端 1
npm run dev            # 或 npm run build && npm start

# 终端 2
npm run accept         # 即 node scripts/acceptance.mjs
```

脚本自己用 `scripts/mint-invite.mjs` 现铸站点邀请码，所以**服务器和脚本必须共享同一个 `data/` 目录**（默认就是；用 `HICOMU_DATA_DIR` 时两边要设成一样的值）。脚本会注册一次性用户、建一个验收社区，并把其中一个用户直接写成站点管理员（`data/users.json` 里 `siteRole: 'admin'`）——别对着有真实数据的目录跑；需要隔离时：

```bash
HICOMU_DATA_DIR=/tmp/hicomu-accept npm run dev
HICOMU_DATA_DIR=/tmp/hicomu-accept npm run accept
```

可通过 `HICOMU_BASE` 指向别的地址（默认 `http://localhost:3000`）。

通过的输出形如（每项一行 `PASS`，最后一行汇总）：

```
PASS  1. owner creates a private community and mints an invite code — community accept-xxx is private; code ABCD1234
PASS  2. invitee joins via the code and sees group chat + feed — joined; membership visible; chat and feed readable
PASS  3. anonymous post hides its author from other members — owner view: authorUsername null, username absent from the whole payload
PASS  4. DM survives leaving the community — relation persisted; both DMs delivered and readable by A after B left
PASS  5. disabling the feed plugin 404s its API; re-enabling restores the data — disabled → 404; re-enabled → the anonymous post is still there
PASS  6. non-member sees the private community as non-existent — both community GET and content GET return 404
PASS  7. site admin unmasks an anonymous author, audited; non-site-admins rejected — unmasked → bob_xxx; site audit entry recorded (community-admin rejection is covered by unit tests: tests/routes.test.ts)
SKIP (manual)  8. theme switch changes tokens
      1) Open two communities whose theme.primary values differ.
      ...

7/8 checks passed, 1 skipped (manual)
```

任何一项 FAIL 都会让脚本以非零码退出。第 8 项（主题切换改 design token）是纯 UI 检查，脚本只打印 SKIP 和手动步骤：开两个 `theme.primary` 不同的社区 → 顶部切换器来回切 → 顶栏/背景/按钮跟随社区色，切到「消息」恢复个人主题。

## 会话（私聊 / 群聊）的实现说明

改动话功能前先看 [`docs/chat.md`](docs/chat.md)：数据模型、已读标记为什么用时间戳而不是计数器、"别人发消息不拽底 / 自己发消息回底"这组相反的规则、HC 里可借鉴的做法，以及**已知未修的 5 个位置问题**。

## 单进程假设

并发控制用进程内互斥（`lib/store.ts` 的 `withLock`，同一把锁的写操作在内存里排队），**只在单进程内有效**。跑多个实例（多容器 / PM2 cluster）共享同一份 `data/` 会出现并发写丢更新——扩展到多进程需要把锁挪到文件锁或外部协调器，M1 不做。

## 登录失败限流

同一 IP + 同一用户名，10 分钟内失败 5 次即返回 `429` 并带 `Retry-After`；成功登录会清零。
计数落盘在 `data/login-attempts.jsonl`，重启不清零。

默认**不信任** `x-forwarded-for`（攻击者可以伪造它绕过限流）。部署在反向代理后面时设：

```
HICOMU_TRUST_PROXY=1
```

只有在代理**确实会覆盖**该头的情况下才打开它——直连暴露时打开，等于把限流键交给攻击者。
