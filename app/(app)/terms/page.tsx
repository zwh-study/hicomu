import type { Metadata } from 'next'
import Link from 'next/link'
import { BackLink } from '@/components/BackLink'

export const metadata: Metadata = {
  title: '用户协议 · HiComu',
}

export default function TermsPage() {
  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me" label="返回" />
      </div>

      <article className="hc-card" style={{ padding: '20px 22px', display: 'grid', gap: 16 }}>
        <header style={{ display: 'grid', gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 22 }}>HiComu 用户协议</h1>
          <p className="hc-hint" style={{ margin: 0 }}>
            更新日期：2026 年 12 月 · 注册或使用 HiComu 服务即表示你同意遵守以下条款。
          </p>
        </header>

        <div style={{ display: 'grid', gap: 14, fontSize: 14, lineHeight: 1.75, color: 'var(--hc-ink-2)' }}>
          <section>
            <h2 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--hc-text)' }}>1. 账号与使用规范</h2>
            <p style={{ margin: 0 }}>
              HiComu 当前采用邀请制注册。请妥善保管你的账号密码与个人访问令牌（PAT），不要冒用他人身份、批量注册或干扰站点正常运行。
            </p>
          </section>

          <section>
            <h2 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--hc-text)' }}>2. 内容与插件行为准则</h2>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              <li>你对自己发布的内容及编写的社区/个人插件负责，不得发布违法违规、骚扰攻击、恶意欺诈或侵犯他人知识产权的内容。</li>
              <li>不得编写或上架试图绕过沙盒隔离、诱导盗取凭据、高频刷接口或破坏他人空间体验的恶意插件；站点管理员有权下架违规插件或限制相关账号。</li>
            </ul>
          </section>

          <section>
            <h2 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--hc-text)' }}>3. 知识产权与服务说明</h2>
            <p style={{ margin: 0 }}>
              你在 HiComu 创作的原创内容与插件代码归你本人所有；上架到公共插件库或开源分享的内容，视为你授权其他社区成员在站内安装与基于其进行二次定制。我们将持续改进服务，并在页面显著位置公布协议更新。
            </p>
          </section>

          <section>
            <h2 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--hc-text)' }}>4. 联系我们</h2>
            <p style={{ margin: 0 }}>
              如对本协议有任何疑问或申诉需求，请访问{' '}
              <Link className="hc-link" href="/contact">
                联系我们
              </Link>{' '}
              页面与我们取得联系。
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
          <Link className="hc-link" href="/privacy">
            隐私政策
          </Link>
          <Link className="hc-link" href="/contact">
            联系我们
          </Link>
        </footer>
      </article>
    </section>
  )
}
