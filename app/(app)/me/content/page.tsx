import { requireUser } from '@/lib/session'
import { loadPersonalContent } from '@/lib/personal-content'
import { BackLink } from '@/components/BackLink'
import { PersonalContentList } from '@/components/PersonalContentList'

/**
 * Personal-asset channel (v1, blog only). Moving is opt-in: this page lists the posts
 * the user wrote in spaces they can still write to, plus the spaces they can move them to.
 */
export default async function MyContentPage() {
  const user = await requireUser()
  const { posts, destinations } = await loadPersonalContent(user)

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me" label="我的" />
      </div>
      <h1 className="hc-page-title">我的内容</h1>
      <p className="hc-hint">
        博客属于你，可以搬到自己的家或你加入的社区；移动后原处不再显示。
      </p>
      <PersonalContentList posts={posts} destinations={destinations} />
    </section>
  )
}
