import { notFound } from 'next/navigation'
import { optionalUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { QaQuestionDetail } from '@/components/QaQuestionDetail'

export default async function ExploreQaQuestionPage({
  params,
}: {
  params: Promise<{ spaceSlug: string; questionId: string }>
}) {
  const user = await optionalUser()
  const { spaceSlug, questionId } = await params
  const community = await getCommunityBySlug(spaceSlug)
  if (!community || community.hiddenAt || community.visibility !== 'public') notFound()

  const membership = user ? await getMembership(community.id, user.username) : null

  return (
    <QaQuestionDetail
      community={community}
      viewer={user}
      membership={membership}
      questionId={questionId}
      backFallback="/explore/qa"
      backLabel="公开问答"
      sourceCommunityHref={`/c/${community.slug}/qa/${questionId}`}
    />
  )
}
