import { renderMarkdown } from '@/lib/markdown'

/**
 * Server render of a Markdown body. `renderMarkdown` escapes all user text and only emits
 * its own whitelisted tags, so passing its output to `dangerouslySetInnerHTML` does not
 * hand the browser a stored-XSS primitive.
 */
export function MarkdownBody({ source }: { source: string }) {
  return <div className="hc-markdown" dangerouslySetInnerHTML={{ __html: renderMarkdown(source) }} />
}
