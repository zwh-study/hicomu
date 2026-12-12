import { redirect } from 'next/navigation'

/** Legacy `/me/plugins` entry now redirects directly to the unified Plugin Library ("我创作的"). */
export default function LegacyMyPluginsRedirectPage() {
  redirect('/plugins?tab=mine')
}
