#!/usr/bin/env bash
#
# 一键部署：拉代码 → 停服 → 构建 → 起服 → 自检
#
# 用法（在仓库根目录，或任意位置都行 —— 脚本会自己 cd 回仓库根）：
#   ./scripts/deploy.sh
#
# 可覆盖的环境变量：
#   PORT=3000                  服务端口
#   BRANCH=main                拉哪个分支
#   LOG=/tmp/hicomu-server.log 服务端日志
#   PID_FILE=/tmp/hicomu.pid   进程号写在哪（方便 stop）
#   SKIP_PULL=1                跳过 git pull（只重启时用）
#
# 为什么先停再 build：`next build` 会把 .next/ 整个换掉，而正在跑的
# `next start` 就是从 .next/ 读 chunk 的；边跑边构建期间访问的人会拿到 404。
# 代价是停机时间 = 构建时间，换的是「不会构建到一半把人踹下去」。
#
# 为什么 git pull 失败要立刻退出、且必须在停服之前：拉不下来时最不该做的
# 就是先把线上停掉 —— 那会变成「没更新成，站点还挂了」。
#
# Node：HiComu 的 engines 要求 >= 22.19。服务器上如果默认 node 太旧，脚本会
# 自动去 ~/.nvm/versions/node/*/bin 里找一个满足要求的。
set -euo pipefail

PORT="${PORT:-3000}"
BRANCH="${BRANCH:-main}"
LOG="${LOG:-/tmp/hicomu-server.log}"
PID_FILE="${PID_FILE:-/tmp/hicomu.pid}"
RESTART_WAIT="${RESTART_WAIT:-10}"

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

say()  { printf '\n\033[1m▸ %s\033[0m\n' "$1"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
die()  { printf '\n\033[31m✗ %s\033[0m\n' "$1" >&2; exit 1; }

# ── Node 版本 ─────────────────────────────────────────────────────────
node_ok() {
  command -v node >/dev/null 2>&1 &&
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)' 2>/dev/null
}

if ! node_ok; then
  for dir in "$HOME"/.nvm/versions/node/*/bin; do
    [ -x "$dir/node" ] || continue
    if PATH="$dir:$PATH" node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)' 2>/dev/null; then
      export PATH="$dir:$PATH"
      break
    fi
  done
fi
node_ok || die "找不到 Node >= 22.19（当前：$(node -v 2>/dev/null || echo 未安装)）。用 nvm 装一个，或把 node 22+ 放进 PATH。"
ok "node $(node -v) / npm $(npm -v)"

# ── 找占着端口的进程（lsof / ss / fuser 有一个就行） ─────────────────
port_pid() {
  local pid=""
  if command -v lsof >/dev/null 2>&1; then
    pid="$(lsof -nP -iTCP:"${PORT}" -sTCP:LISTEN -t 2>/dev/null | head -1 || true)"
  fi
  if [ -z "${pid}" ] && command -v ss >/dev/null 2>&1; then
    pid="$(ss -lntp "sport = :${PORT}" 2>/dev/null | sed -n 's/.*pid=\([0-9]\{1,\}\).*/\1/p' | head -1 || true)"
  fi
  if [ -z "${pid}" ] && command -v fuser >/dev/null 2>&1; then
    pid="$(fuser -n tcp "${PORT}" 2>/dev/null | tr -s ' ' '\n' | grep -E '^[0-9]+$' | head -1 || true)"
  fi
  printf '%s' "${pid}"
}

port_alive() {
  if command -v curl >/dev/null 2>&1; then
    curl -s -o /dev/null --max-time 2 "http://127.0.0.1:${PORT}/login" 2>/dev/null
    return
  fi
  (exec 3<>"/dev/tcp/127.0.0.1/${PORT}") 2>/dev/null
}

# ── 1. 拉代码 ─────────────────────────────────────────────────────────
if [ "${SKIP_PULL:-}" = "1" ]; then
  say "跳过 git pull（SKIP_PULL=1）"
else
  say "拉取 origin/${BRANCH}"
  [ -d .git ] || die "这里不是 git 仓库：$(pwd)"
  NOW_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
  [ "${NOW_BRANCH}" = "${BRANCH}" ] || die "当前在 ${NOW_BRANCH} 分支，不是 ${BRANCH}。先 git checkout ${BRANCH} 再跑。"
  git rev-parse --abbrev-ref --symbolic-full-name '@{u}' >/dev/null 2>&1 ||
    git branch --set-upstream-to="origin/${BRANCH}" "${BRANCH}" >/dev/null
  if ! git diff --quiet || ! git diff --cached --quiet; then
    warn "工作区有未提交改动，pull 可能冲突"
    git status --short | sed 's/^/    /'
  fi
  BEFORE="$(git rev-parse HEAD)"
  git pull --ff-only origin "${BRANCH}" || die "git pull 失败 —— 站点未动，仍在跑旧版"
  AFTER="$(git rev-parse HEAD)"
  if [ "${BEFORE}" = "${AFTER}" ]; then
    ok "已经是最新的（${AFTER:0:7}）"
  else
    ok "${BEFORE:0:7} → ${AFTER:0:7}"
    git --no-pager log --oneline "${BEFORE}..${AFTER}" | sed 's/^/    /'
  fi
fi

# ── 1.5 会话密钥：生产缺了它，登录会 500 ──────────────────────────────
if [ ! -f .env.local ] || ! grep -q '^SESSION_SECRET=' .env.local; then
  say "生成 .env.local 里的 SESSION_SECRET"
  SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  if [ -f .env.local ]; then
    printf '\nSESSION_SECRET=%s\n' "${SECRET}" >> .env.local
  else
    printf 'SESSION_SECRET=%s\n' "${SECRET}" > .env.local
  fi
  chmod 600 .env.local
  ok "已写入 .env.local（不进 git）"
fi

# ── 2. 依赖变了才装 ───────────────────────────────────────────────────
if [ ! -d node_modules ] || { [ -n "${BEFORE:-}" ] && [ -n "${AFTER:-}" ] && ! git diff --quiet "${BEFORE}" "${AFTER}" -- package-lock.json 2>/dev/null; }; then
  say "安装依赖（npm ci）"
  npm ci --no-audit --no-fund
  ok "依赖已安装"
fi

# ── 2.5 通知在线用户 10 秒后重启 ──────────────────────────────────────
OLD_PID="$(port_pid)"
if [ -n "${OLD_PID}" ] && [ "${RESTART_WAIT}" -gt 0 ] 2>/dev/null && command -v curl >/dev/null 2>&1; then
  DEPLOY_TOKEN="$(node -e "
    const fs = require('fs'), crypto = require('crypto');
    let secret = process.env.SESSION_SECRET || '';
    if (!secret && fs.existsSync('.env.local')) {
      const m = fs.readFileSync('.env.local', 'utf8').match(/^SESSION_SECRET=(.*)$/m);
      if (m) secret = m[1].trim().replace(/^['\"]|['\"]$/g, '');
    }
    if (secret) console.log(crypto.createHmac('sha256', secret).update('deploy:restart').digest('hex'));
  " 2>/dev/null || true)"
  if [ -n "${DEPLOY_TOKEN}" ] && curl -fsS -X POST "http://127.0.0.1:${PORT}/api/announcement" \
      -H "content-type: application/json" \
      -H "x-deploy-token: ${DEPLOY_TOKEN}" \
      -d "{\"seconds\":${RESTART_WAIT}}" >/dev/null 2>&1; then
    say "已向在线用户发送默认重启公告（等待 ${RESTART_WAIT} 秒倒计时）"
    sleep "${RESTART_WAIT}"
    ok "倒计时结束"
  fi
fi

# ── 3. 停服 ───────────────────────────────────────────────────────────
say "停止端口 ${PORT} 上的旧进程"
OLD_PID="$(port_pid)"
if [ -n "${OLD_PID}" ]; then
  kill "${OLD_PID}" 2>/dev/null || true
  for _ in $(seq 1 30); do
    port_alive || break
    sleep 0.5
  done
  if port_alive; then
    die "端口 ${PORT} 仍有响应（PID ${OLD_PID} 没死透）。先手动处理再跑。"
  fi
  ok "已停止 PID ${OLD_PID}"
else
  ok "端口空着"
fi
rm -f "${PID_FILE}"

# ── 4. 构建 ───────────────────────────────────────────────────────────
say "构建（next build）"
npm run build
ok "构建完成"

# ── 5. 起服 ───────────────────────────────────────────────────────────
say "启动（端口 ${PORT}，日志 ${LOG}）"
: > "${LOG}"
nohup npm run start -- -H 0.0.0.0 -p "${PORT}" >> "${LOG}" 2>&1 &
echo $! > "${PID_FILE}"
ok "PID $(cat "${PID_FILE}")"

# ── 6. 自检 ───────────────────────────────────────────────────────────
say "自检"
for _ in $(seq 1 40); do
  if command -v curl >/dev/null 2>&1; then
    CODE="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/login" || true)"
    [ "${CODE}" = "200" ] && { ok "/login 返回 200"; break; }
  else
    port_alive && { ok "端口已监听"; break; }
  fi
  sleep 1
done
if command -v curl >/dev/null 2>&1 && [ "${CODE:-}" != "200" ]; then
  printf '\n--- 最近日志 ---\n' >&2
  tail -40 "${LOG}" >&2 || true
  die "启动后 /login 没有返回 200（最后是 ${CODE:-无响应}）"
fi

printf '\n\033[32m部署完成\033[0m  http://127.0.0.1:%s  日志：%s\n' "${PORT}" "${LOG}"
