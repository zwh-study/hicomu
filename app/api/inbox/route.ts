import { apiError, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { listInbox } from '../../../lib/inbox'
import { getChatPrefs } from '../../../lib/chat-prefs'

/**
 * The unified message list: DMs and community group chats in one place.
 *
 * Both the 消息 tab and the global badge read this, so they cannot disagree.
 */
export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const [conversations, prefs] = await Promise.all([listInbox(user.username), getChatPrefs(user.username)])
    // Muted conversations still appear; they just do not contribute to the global badge.
    const unread = conversations.reduce(
      (sum, conversation) => (conversation.muted ? sum : sum + conversation.unread),
      0,
    )
    return json({ conversations, unread, prefs })
  } catch {
    return apiError('internal_error', '加载失败', 500)
  }
}
