import type { DMMessage } from './types'

/**
 * Render a message body with @usernames replaced by display names.
 *
 * The STORED form stays `@username`: that is what the server matches to decide who gets
 * notified, and usernames are stable while display names change and can collide. Only
 * the pixels change — which is exactly the rule the user set ("用户名只做微信号一样的东西").
 *
 * Unknown names fall back to the username, so a message keeps its meaning even after
 * someone leaves or renames.
 */
export function displayBody(message: DMMessage, nameOf: (username: string) => string): string {
  if (!message.mentions || message.mentions.length === 0) return message.body
  let out = message.body
  for (const username of message.mentions) {
    const name = nameOf(username)
    if (name === username) continue
    // Whole-token replacement only: `@bob` must not rewrite `@bobby`.
    out = out.replace(new RegExp(`@${username}(?![a-z0-9_])`, 'gi'), `@${name}`)
  }
  return out
}
