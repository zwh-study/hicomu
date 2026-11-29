import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { listQaQuestions } from '@/lib/qa'
import { QaCompose } from '@/components/QaCompose'
import { Avatar } from '@/components/Avatar'

/** Anonymous posts have no name for anyone but their author; never fall back to an id. */
function authorLabel(item: { anonymous: boolean; mine: boolean; authorName: string | null }): string {
  if (item.anonymous) return item.mine ? '我（匿名）' : '匿名'
  return item.authorName ?? '匿名'
}

/** Q&A index, HC-style: the compose key, then 问-chip rows with answer counts. */
export default async function QaPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()
  const plugin = await assertPluginEnabled(community.id, 'qa').catch(() => null)
  if (!plugin) notFound()

  const questions = await listQaQuestions({ community, viewer: user, membership })
  const canModerate = membership.role === 'owner' || membership.role === 'admin'

  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href={`/c/${community.slug}`}>
          ← {community.name}
        </Link>
      </div>
      <h1 className="hc-page-title">问答</h1>

      <p className="hc-hint">
        成员可以匿名提问与回答；「我（匿名）」只有你自己看得到。
      </p>
      <QaCompose
        spaceId={community.id}
        slug={community.slug}
        supportsPublic={community.visibility === 'public'}
      />

      {questions.length === 0 ? (
        <p className="hc-empty-line">还没有问题。</p>
      ) : (
        <div className="hc-qa-list">
          {questions.map((question) => (
            <Link
              key={question.id}
              className={question.hiddenAt ? 'hc-qa-row hc-qa-row-hidden' : 'hc-qa-row'}
              href={`/c/${community.slug}/qa/${question.id}`}
            >
              <span className="hc-qa-chip hc-qa-chip-q" aria-hidden="true">
                问
              </span>
              <span className="hc-qa-row-main">
                <span className="hc-qa-row-text">
                  {question.title ?? '（无标题）'}
                  {question.hiddenAt && canModerate ? <span className="hc-hidden-chip">已隐藏</span> : null}
                </span>
                <span className="hc-qa-row-meta">
                  {!question.anonymous ? (
                    <Avatar
                      name={question.authorName ?? '匿名'}
                      color={question.authorColor ?? '#64748b'}
                      image={question.authorImage}
                      size={18}
                    />
                  ) : null}
                  <span>{authorLabel(question)}</span>
                  <time dateTime={new Date(question.createdAt).toISOString()} suppressHydrationWarning>
                    {new Date(question.createdAt).toLocaleString()}
                  </time>
                  <span>{question.answerCount} 个回答</span>
                  {question.visibility === 'public' ? <span className="hc-vis-chip hc-vis-public">公开</span> : null}
                </span>
              </span>
              <span className="hc-qa-row-chevron" aria-hidden="true">
                ›
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
