import type { GoogleTokenResponse } from './youtubeAuth'

export async function requestPersonalVoteToken(
  generation: string, signal: AbortSignal, showConsentLink: (url: string) => void
): Promise<GoogleTokenResponse> {
  const ticket = crypto.randomUUID()
  const headers = { 'x-net-generation': generation }
  const { url } = await $fetch<{ url: string }>('/api/personal/vote-prepare', {
    method: 'POST', headers, body: { ticket }, signal, retry: 0
  })
  signal.throwIfAborted()
  // A standalone PWA can hand only the URL to an external browser.
  showConsentLink(url)
  window.open(url, '_blank', 'noopener,noreferrer')
  while (!signal.aborted) {
    await new Promise<void>((resolve) => setTimeout(resolve, 1500))
    signal.throwIfAborted()
    const { grant } = await $fetch<{ grant: GoogleTokenResponse | null }>('/api/personal/vote-grant', {
      method: 'POST', headers, body: { ticket }, signal, retry: 0
    })
    if (grant?.error) throw new Error(grant.error)
    if (grant) return grant
  }
  throw signal.reason
}
