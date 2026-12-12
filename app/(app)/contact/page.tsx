import type { Metadata } from 'next'
import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { listFeedbackByUser } from '@/lib/feedback'
import { BackLink } from '@/components/BackLink'
import { ContactFeedbackForm } from '@/components/ContactFeedbackForm'

export const metadata: Metadata = {
  title: '联系我们 · HiComu',
}

export default async function ContactPage() {
  const user = await optionalUser()
  const myFeedback = user ? await listFeedbackByUser(user.username) : []

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me" label="返回" />
      </div>

      <article className="hc-card" style={{ padding: '20px 22px', display: 'grid', gap: 18 }}>
        <header style={{ display: 'grid', gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 22 }}>联系我们与站内反馈</h1>
          <p className="hc-hint" style={{ margin: 0 }}>
            无需添加外部联系方式，在这里提交的反馈会直接送达站点管理后台，管理员可直接站内回复。
          </p>
        </header>

        <ContactFeedbackForm signedIn={Boolean(user)} initialMine={myFeedback} />

        <div style={{ display: 'grid', gap: 8, fontSize: 13.5, lineHeight: 1.7, paddingTop: 6 }}>
          <section>
            <strong style={{ color: 'var(--hc-text)' }}>开源仓库与 Issue 反馈：</strong>
            <a
              className="hc-link"
              href="https://github.com/zwh-study/hicomu/issues"
              target="_blank"
              rel="noreferrer"
            >
              github.com/zwh-study/hicomu/issues
            </a>
          </section>
          <p className="hc-hint" style={{ margin: 0 }}>
            涉及账号数据查阅、更正或删除申请，请在上方反馈内容中附上你的 HC 号与具体说明。
          </p>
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
          <Link className="hc-link" href="/terms">
            用户协议
          </Link>
        </footer>
      </article>
    </section>
  )
}
