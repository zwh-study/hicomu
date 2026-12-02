import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { getQaQuestion, listQaAnswers } from '@/lib/qa'
import { projectContent } from '@/lib/content'
import { canViewContent } from '@/lib/visibility'
import { qaCategoryLabel } from '@/lib/qa-categories'
import { isQuestionFollowed } from '@/lib/qa-social'
import { QaActions } from '@/components/QaActions'
import { QaAnswerForm } from '@/components/QaAnswerForm'
import { QaFollowButton } from '@/components/QaFollowButton'
import { BackLink } from '@/components/BackLink'
import { Avatar } from '@/components/Avatar'

function authorLabel(item: { anonymous: boolean; mine: boolean; authorName: string | null }): string {
  if (item.anonymous) return item.mine ? '我（匿名）' : '匿名'
  return item.authorName ?? '匿名'
}

export default async function QaQuestionPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; questionId: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const user = await requireUser()
  const { slug, questionId } = await params
  const { from: rawFrom } = await searchParams
  const fromHome = (Array.isArray(rawFrom) ? rawFrom[0] : rawFrom) === 'home'
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()
  const plugin = await assertPluginEnabled(community.id, 'qa').catch(() => null)
  if (!plugin) notFound()

  const question = await getQaQuestion(community.id, questionId)
  if (!question) notFound()

  const canModerate = membership.role === 'owner' || membership.role === 'admin'
  if (question.hiddenAt && !canModerate) notFound()
  if (!canViewContent(question, user)) notFound()

  const view = await projectContent(question, user, community, membership)
  const answers = await listQaAnswers({ community, viewer: user, membership, questionId: question.id })
  const following = await isQuestionFollowed(community.id, question.id, user.username)

  // Migrated HC questions store the whole text in both title (clipped to 120) and body.
  // Show the remainder once instead of repeating the first 120 characters.
  const titleText = view.title ?? ''
  const bodyText = view.body ?? ''
  const bodyRest =
    titleText && bodyText.startsWith(titleText) ? bodyText.slice(titleText.length).trim() : bodyText
  const images = (media: string[]) =>
    media.filter((url) => url.startsWith(`/api/media/${community.id}/`))

  return (
    <section className="hc-qa-thread">
      <div className="hc-page-head hc-page-head-sticky">
        <BackLink
          fallback={fromHome ? `/c/${community.slug}` : `/c/${community.slug}/qa`}
          label={fromHome ? community.name : '问答'}
        />
      </div>

      <article className={view.hiddenAt ? 'hc-qa-detail-q hc-post-hidden' : 'hc-qa-detail-q'}>
        <span className="hc-qa-chip hc-qa-chip-q" aria-hidden="true">
          问
        </span>
        <div className="hc-qa-detail-q-main">
          <p className="hc-qa-detail-q-text">{view.title ?? '（无标题）'}</p>
          {bodyRest && bodyRest !== titleText ? (
            <p className="hc-qa-detail-q-body">{bodyRest}</p>
          ) : null}
          {images(view.media).length > 0 ? (
            <div className="hc-post-media">
              {images(view.media).map((url) => (
                <img key={url} src={url} alt="" className="hc-post-image" loading="lazy" data-hc-lightbox />
              ))}
            </div>
          ) : null}
          <div className="hc-qa-card-meta">
            {!view.anonymous ? (
              <Avatar
                name={view.authorName ?? '匿名'}
                color={view.authorColor ?? '#64748b'}
                image={view.authorImage}
                size={20}
                href={view.authorUsername ? `/h/${view.authorUsername}` : undefined}
              />
            ) : null}
            <span>{authorLabel(view)}</span>
            <span>{qaCategoryLabel(view.category)}</span>
            {view.featuredAt ? <span className="hc-vis-chip hc-vis-public">精选</span> : null}
            <time dateTime={new Date(view.createdAt).toISOString()} suppressHydrationWarning>
              {new Date(view.createdAt).toLocaleString()}
            </time>
            <span>{answers.length} 个回答</span>
            {view.visibility === 'public' ? <span className="hc-vis-chip hc-vis-public">公开</span> : null}
            {view.hiddenAt ? <span className="hc-hidden-chip">已隐藏</span> : null}
            <QaActions
              spaceId={community.id}
              itemId={view.id}
              mine={view.mine}
              canModerate={canModerate}
              hidden={Boolean(view.hiddenAt)}
              featured={Boolean(view.featuredAt)}
              redirectOnDelete={fromHome ? `/c/${community.slug}` : `/c/${community.slug}/qa`}
            />
          </div>
          <div className="hc-qa-follow-row">
            <QaFollowButton spaceId={community.id} questionId={view.id} initialFollowing={following} />
          </div>
        </div>
      </article>

      <div className="hc-qa-answers">
        {answers.length === 0 ? <p className="hc-qa-no-answer">还没有回答，来写下第一条吧</p> : null}
        {answers.map((answer) => (
          <div key={answer.id} className={answer.hiddenAt ? 'hc-qa-answer hc-post-hidden' : 'hc-qa-answer'}>
            <span className="hc-qa-chip hc-qa-chip-a" aria-hidden="true">
              答
            </span>
            <div className="hc-qa-answer-main">
              <span className="hc-qa-answer-content">{answer.body}</span>
              {images(answer.media).length > 0 ? (
                <div className="hc-post-media">
                  {images(answer.media).map((url) => (
                    <img key={url} src={url} alt="" className="hc-post-image" loading="lazy" data-hc-lightbox />
                  ))}
                </div>
              ) : null}
              <span className="hc-qa-answer-time">
                {!answer.anonymous ? (
                  <Avatar
                    name={answer.authorName ?? '匿名'}
                    color={answer.authorColor ?? '#64748b'}
                    image={answer.authorImage}
                    size={18}
                    href={answer.authorUsername ? `/h/${answer.authorUsername}` : undefined}
                  />
                ) : null}
                <span>{authorLabel(answer)}</span>
                <time dateTime={new Date(answer.createdAt).toISOString()} suppressHydrationWarning>
                  {new Date(answer.createdAt).toLocaleString()}
                </time>
                {answer.hiddenAt ? <span className="hc-hidden-chip">已隐藏</span> : null}
                <QaActions
                  spaceId={community.id}
                  itemId={answer.id}
                  mine={answer.mine}
                  canModerate={canModerate}
                  hidden={Boolean(answer.hiddenAt)}
                />
              </span>
            </div>
          </div>
        ))}
      </div>

      {view.hiddenAt ? null : <QaAnswerForm spaceId={community.id} questionId={view.id} />}
    </section>
  )
}
