import type { Metadata } from 'next'
import Link from 'next/link'
import { BackLink } from '@/components/BackLink'

export const metadata: Metadata = {
  title: '隐私政策 · HiComu',
}

export default function PrivacyPage() {
  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me" label="返回" />
      </div>

      <article className="hc-card" style={{ padding: '20px 22px', display: 'grid', gap: 16 }}>
        <header style={{ display: 'grid', gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 22 }}>HiComu 隐私政策</h1>
          <p className="hc-hint" style={{ margin: 0 }}>
            更新日期：2026 年 12 月 · 我们重视你的隐私，并尽量以克制、透明的方式处理数据。
          </p>
        </header>

        <div style={{ display: 'grid', gap: 14, fontSize: 14, lineHeight: 1.75, color: 'var(--hc-ink-2)' }}>
          <section>
            <h2 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--hc-text)' }}>1. 我们收集哪些信息</h2>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              <li>账号信息：注册或修改资料时填写的 HC 号（用户名）、昵称、头像颜色/图片与密码摘要（经单向哈希存储，不保存明文密码）。</li>
              <li>用户生成内容：你在个人家与社区中发布的文章、问答、评论、聊天消息、私信、上传的媒体文件，以及创建的自定义插件与布局配置。</li>
              <li>必要状态数据：用于维持登录态的 `HttpOnly` 会话 Cookie、界面主题偏好，以及（若你启用 Android 客户端通知）设备推送令牌。</li>
            </ul>
          </section>

          <section>
            <h2 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--hc-text)' }}>2. 信息如何使用与可见性控制</h2>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              <li>你可以通过个人家与社区的可见性设置（仅自己 / 好友可见 / 仅成员 / 公开）自主控制内容的访问范围。</li>
              <li>我们不会出售、出租你的个人信息，也不会将你的私人消息或仅自己可见的数据用于第三方广告投放。</li>
            </ul>
          </section>

          <section>
            <h2 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--hc-text)' }}>3. 插件沙盒与权限隔离</h2>
            <p style={{ margin: 0 }}>
              社区与个人插件运行在隔离的无同源权限沙盒（`iframe`）中，无法直接读取你的登录 Cookie 或越权访问站内接口；涉及读取成员列表、发布内容或代表你发送消息等敏感能力时，均需声明相应权限或经过明确确认。
            </p>
          </section>

          <section>
            <h2 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--hc-text)' }}>4. 数据保存与你的权利</h2>
            <p style={{ margin: 0 }}>
              你可以随时在个人资料、空间设置或插件管理中修改、删除自己发布的内容与配置。如需进一步导出、更正或删除账号数据，请通过{' '}
              <Link className="hc-link" href="/contact">
                联系我们
              </Link>{' '}
              页面提交申请。
            </p>
          </section>
        </div>

        <footer
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 14,
            paddingTop: 12,
            borderTop: '1px solid var(--hc-border)',
            fontSize: 13,
          }}
        >
          <Link className="hc-link" href="/terms">
            用户协议
          </Link>
          <Link className="hc-link" href="/contact">
            联系我们
          </Link>
        </footer>
      </article>
    </section>
  )
}
