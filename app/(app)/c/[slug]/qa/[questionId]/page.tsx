import { notFound } from 'next/navigation'
import { optionalUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { QaQuestionDetail } from '@/components/QaQuestionDetail'

export default async function QaQuestionPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; questionId: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  // Public questions in a public community are readable by guests and non-members.
  // QaQuestionDetail enforces the access gate.
  const user = await optionalUser()
  const { slug, questionId } = await params
  const { from: rawFrom } = await searchParams
  const fromHome = (Array.isArray(rawFrom) ? rawFrom[0] : rawFrom) === 'home'
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = user ? await getMembership(community.id, user.username) : null

  return (
    <QaQuestionDetail
      community={community}
      viewer={user}
      membership={membership}
      questionId={questionId}
      fromHome={fromHome}
    />
  )
}
