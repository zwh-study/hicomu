import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getSpaceBySlug } from '@/lib/communities'
import { spaceAccess } from '@/lib/visibility'
import { findUser } from '@/lib/users'
import Link from 'next/link'
import { BackLink } from '@/components/BackLink'
import { Avatar } from '@/components/Avatar'

const VISIBILITY_LABEL: Record<string, string> = {
  self: '仅自己',
  friends: '朋友可见',
  public: '公开',
}

/**
 * A home is the same Space container as a community, with `kind: 'home'` and no member
 * table. M1.5 only establishes the route and access rules; the home portal and its
 * plugins land in M2.5. Access comes from `spaceAccess`, never from the community rules.
 */
export default async function HomePage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const home = await getSpaceBySlug(slug)
  if (!home || home.kind !== 'home' || home.hiddenAt) notFound()

  const access = await spaceAccess(home, user)
  if (access === 'none') notFound()

  const owner = await findUser(home.ownerUsername)
  const ownerName = owner?.displayName ?? home.ownerUsername

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me" />
      </div>
      <header className="hc-card hc-home-head">
        <Avatar
          name={ownerName}
          color={owner?.avatarColor}
          image={owner?.avatarImage}
        />
        <span>
          <h1 className="hc-page-title hc-home-name">{home.name}</h1>
          <span className="hc-hint">
            {ownerName} 的家 · {VISIBILITY_LABEL[home.visibility] ?? home.visibility}
          </span>
        </span>
      </header>
      {home.intro ? <p className="hc-hint">{home.intro}</p> : null}
      <div className="hc-card">
        <p className="hc-home-note">
          {access === 'owner'
            ? '这是你的家。头像和名字在「编辑资料」里统一修改；门户与插件会在 M2.5 接入。'
            : `你以${access === 'friend' ? '朋友' : '访客'}身份查看这个家。家的内容默认只有主人能写。`}
        </p>
      </div>
      {access === 'owner' ? (
        <div className="hc-card">
          <Link className="hc-text-button" href="/me/profile">
            编辑头像与名字 →
          </Link>
        </div>
      ) : null}
    </section>
  )
}
