import { canModerate, createContent, listContentView, loadContent } from './content'
import type { Content, ContentView, Membership, PluginManifest, Space, User } from './types'

/**
 * Q&A is a kernel Content plugin:
 *   - a question is a top-level item with a title;
 *   - an answer is a Content row whose `parentId` points at the question.
 *
 * Counts and visibility are derived at read time. Hiding an answer hides only that
 * answer; hiding a question makes the whole thread unreachable to non-moderators.
 */

export interface QaQuestionView extends ContentView {
  answerCount: number
}

export async function listQaQuestions(input: {
  community: Space
  viewer: User
  membership: Membership | null
  limit?: number
  before?: number
  users?: Map<string, User>
  excludeHidden?: boolean
}): Promise<QaQuestionView[]> {
  const questions = await listContentView({
    community: input.community,
    pluginId: 'qa',
    viewer: input.viewer,
    membership: input.membership,
    limit: input.limit,
    before: input.before,
    parentId: null,
    users: input.users,
    excludeHidden: input.excludeHidden,
  })
  const moderator = canModerate(input.community, input.membership)
  const all = await loadContent(input.community.id, 'qa')
  const counts = new Map<string, number>()
  for (const item of all) {
    if (!item.parentId) continue
    if (item.hiddenAt && (input.excludeHidden === true || !moderator)) continue
    counts.set(item.parentId, (counts.get(item.parentId) ?? 0) + 1)
  }
  return questions.map((question) => ({
    ...question,
    answerCount: counts.get(question.id) ?? 0,
  }))
}

export async function getQaQuestion(spaceId: string, questionId: string): Promise<Content | null> {
  return (
    (await loadContent(spaceId, 'qa')).find((item) => item.id === questionId && !item.parentId) ?? null
  )
}

export async function listQaAnswers(input: {
  community: Space
  viewer: User
  membership: Membership
  questionId: string
}): Promise<ContentView[]> {
  return listContentView({
    community: input.community,
    pluginId: 'qa',
    viewer: input.viewer,
    membership: input.membership,
    parentId: input.questionId,
    order: 'asc',
    limit: 200,
  })
}

export async function createQaQuestion(input: {
  community: Space
  plugin: PluginManifest
  author: User
  title: string
  body: string
  anonymous: boolean
  visibility: 'members' | 'public'
}): Promise<Content> {
  if (!input.title.trim()) throw new Error('empty_title')
  return createContent({
    community: input.community,
    plugin: input.plugin,
    author: input.author,
    title: input.title,
    body: input.body,
    media: [],
    anonymous: input.anonymous,
    visibility: input.visibility,
  })
}

export async function createQaAnswer(input: {
  community: Space
  plugin: PluginManifest
  author: User
  questionId: string
  body: string
  anonymous: boolean
}): Promise<Content> {
  const question = await getQaQuestion(input.community.id, input.questionId)
  if (!question || question.hiddenAt) throw new Error('question_not_found')
  return createContent({
    community: input.community,
    plugin: input.plugin,
    author: input.author,
    body: input.body,
    media: [],
    anonymous: input.anonymous,
    // An answer inherits the question's audience; the kernel still clamps to the
    // community ceiling and never lets anonymous content go public.
    visibility: question.visibility,
    parentId: question.id,
  })
}
