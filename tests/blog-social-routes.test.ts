import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { addMember, createCommunity, getCommunityById, updateSpace } from '../lib/communities'
import { signSession } from '../lib/auth'
import { installPlugin } from '../lib/plugins/host'
import {
  createBlogPost,
  listBlogComments,
  listPublicBlogComments,
  publicBlogReadable,
} from '../lib/blog'
import { getPlugin } from '../lib/plugins/registry'
import { POST as likeRoute } from '../app/api/communities/[id]/blog/likes/route'
import { POST as followRoute } from '../app/api/communities/[id]/blog/follows/route'
import { POST as commentRoute } from '../app/api/communities/[id]/blog/comments/route'
import type { Space, User } from '../lib/types'

let dir: string
let community: Space
let alice: User
let postId: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-blog-social-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
  alice = (await findUser('alice'))!
  community = await createCommunity({ owner: 'alice', name: 'Social', slug: 'blog-social-test' })
  await addMember(community.id, 'bob')
  await installPlugin(community.id, 'blog')
  const post = await createBlogPost({
    community,
    plugin: getPlugin('blog'),
    author: alice,
    title: 'Post',
    body: 'Body',
    media: [],
    visibility: 'members',
  })
  postId = post.id
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

function req(url: string, body: unknown, who: string): Request {
  return new Request(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: `hicomu_session=${encodeURIComponent(signSession(who))}` },
    body: JSON.stringify(body),
  })
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

describe('blog social routes', () => {
  it('likes, follows and comments only for members who can read the post', async () => {
    const like = await likeRoute(
      req(`/api/communities/${community.id}/blog/likes`, { contentId: postId, action: 'like' }, 'bob'),
      ctx(community.id),
    )
    expect(like.status).toBe(200)
    expect(await like.json()).toEqual({ count: 1, liked: true })

    const follow = await followRoute(
      req(`/api/communities/${community.id}/blog/follows`, { contentId: postId, action: 'follow' }, 'bob'),
      ctx(community.id),
    )
    expect(follow.status).toBe(200)
    expect(await follow.json()).toEqual({ following: true })

    const comment = await commentRoute(
      req(`/api/communities/${community.id}/blog/comments`, { postId, body: 'nice' }, 'bob'),
      ctx(community.id),
    )
    expect(comment.status).toBe(201)
    expect(await listBlogComments({ community, viewer: alice, membership: null, postId })).toHaveLength(1)

    const outsider = await likeRoute(
      req(`/api/communities/${community.id}/blog/likes`, { contentId: postId, action: 'like' }, 'carol'),
      ctx(community.id),
    )
    expect(outsider.status).toBe(404)
  })

  it('lets a non-member read, like and comment on a public post in a public community', async () => {
    await updateSpace(community.id, (space) => {
      space.visibility = 'public'
    })
    const publicCommunity = (await getCommunityById(community.id))!
    const publicPost = await createBlogPost({
      community: publicCommunity,
      plugin: getPlugin('blog'),
      author: alice,
      title: '公开文章',
      body: '谁都能读',
      media: [],
      visibility: 'public',
    })
    expect(publicBlogReadable(publicCommunity, null, publicPost)).toBe(true)

    const like = await likeRoute(
      req(`/api/communities/${community.id}/blog/likes`, { contentId: publicPost.id, action: 'like' }, 'carol'),
      ctx(community.id),
    )
    expect(like.status).toBe(200)
    expect(await like.json()).toEqual({ count: 1, liked: true })

    const comment = await commentRoute(
      req(`/api/communities/${community.id}/blog/comments`, { postId: publicPost.id, body: '路过留个言' }, 'carol'),
      ctx(community.id),
    )
    expect(comment.status).toBe(201)

    const publicComments = await listPublicBlogComments(publicCommunity, publicPost.id)
    expect(publicComments.map((entry) => [entry.body, entry.authorName])).toEqual([
      ['路过留个言', 'Carol'],
    ])

    // The same outsider still cannot touch a members-only post in that public community.
    const membersPost = await createBlogPost({
      community: publicCommunity,
      plugin: getPlugin('blog'),
      author: alice,
      title: '成员文章',
      body: '只给成员',
      media: [],
      visibility: 'members',
    })
    const deniedLike = await likeRoute(
      req(`/api/communities/${community.id}/blog/likes`, { contentId: membersPost.id, action: 'like' }, 'carol'),
      ctx(community.id),
    )
    expect(deniedLike.status).toBe(404)
    const deniedComment = await commentRoute(
      req(`/api/communities/${community.id}/blog/comments`, { postId: membersPost.id, body: '混进来' }, 'carol'),
      ctx(community.id),
    )
    expect(deniedComment.status).toBe(404)
  })
})
