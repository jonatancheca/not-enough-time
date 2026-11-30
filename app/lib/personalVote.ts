import type { GoogleTokenResponse } from './youtubeAuth'

// A top-level form starts consent in its own browsing context, including on iOS.
// The player retrieves the result from the server even when the new window has no opener.
export async function requestPersonalVoteToken(generation: string, signal: AbortSignal): Promise<GoogleTokenResponse> {
  const ticket = crypto.randomUUID()
  const form = document.createElement('form')
  form.method = 'post'
  form.action = '/api/personal/vote-consent'
  form.target = '_blank'
  form.rel = 'noopener'
  for (const [name, value] of Object.entries({ generation, ticket })) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = value
    form.append(input)
  }
  document.body.append(form)
  try {
    form.submit()
  } finally {
    form.remove()
  }

  while (!signal.aborted) {
    await new Promise<void>((resolve) => setTimeout(resolve, 1500))
    signal.throwIfAborted()
    const { grant } = await $fetch<{ grant: GoogleTokenResponse | null }>('/api/personal/vote-grant', {
      method: 'POST', headers: { 'x-net-generation': generation }, body: { ticket }, signal, retry: 0
    })
    if (grant?.error) throw new Error(grant.error)
    if (grant) return grant
  }
  throw signal.reason
}
