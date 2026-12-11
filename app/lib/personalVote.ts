import type { GoogleTokenResponse } from './youtubeAuth'
import { personalRequest } from './personalAccess'

export async function requestPersonalVoteToken(
  generation: string, signal: AbortSignal, showConsentLink: (url: string) => void
): Promise<GoogleTokenResponse> {
  const ticket = crypto.randomUUID()
  const headers = { 'x-net-generation': generation }
  const prepared = await personalRequest<{ url: string } | { grant: GoogleTokenResponse }>('vote-prepare', {
    method: 'POST', headers, body: { ticket, reuse: true }, signal
  })
  signal.throwIfAborted()
  if ('grant' in prepared) return prepared.grant
  const { url } = prepared
  // A standalone PWA can hand only the URL to an external browser.
  showConsentLink(url)
  window.open(url, '_blank', 'noopener,noreferrer')
  while (!signal.aborted) {
    await new Promise<void>((resolve) => setTimeout(resolve, 1500))
    signal.throwIfAborted()
    const { grant } = await personalRequest<{ grant: GoogleTokenResponse | null }>('vote-grant', {
      method: 'POST', headers, body: { ticket }, signal
    })
    if (grant?.error) throw new Error(grant.error)
    if (grant) return grant
  }
  throw signal.reason
}
