import { createError, getHeader, getRequestWebStream, type H3Event } from 'h3'

async function* readWebBody(event: H3Event) {
  const source = event.web?.request?.body ?? event._requestBody
  const stream = source ? new Response(source).body : getRequestWebStream(event)
  const reader = stream?.getReader()
  if (!reader) return
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) return
      yield chunk.value
    }
  } finally {
    await reader.cancel()
    reader.releaseLock()
  }
}

const maxBodyBytes = 64 * 1024
export const maxReferenceVideos = 500
const active = new Map<string, number>()

// Buffer only the bounded payload, then let h3 parse JSON and legacy OAuth forms normally.
export async function limitPersonalBody(event: H3Event) {
  const tooLarge = () => createError({ statusCode: 413, statusMessage: 'Request body too large' })
  if (Number(getHeader(event, 'content-length')) > maxBodyBytes) throw tooLarge()
  const request = event.node.req
  const source = event.web || event._requestBody || !request.iterator
    ? readWebBody(event)
    : request.iterator({ destroyOnReturn: false })
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of source) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > maxBodyBytes) throw tooLarge()
    chunks.push(bytes)
  }
  event._requestBody = Buffer.concat(chunks, size)
}

export async function withYoutubeCapacity<T>(profile: string, operation: () => Promise<T>) {
  const count = active.get(profile) ?? 0
  if (count >= 3) throw createError({ statusCode: 429, statusMessage: 'Too many concurrent YouTube requests' })
  active.set(profile, count + 1)
  try {
    return await operation()
  } finally {
    const remaining = active.get(profile)! - 1
    if (remaining) active.set(profile, remaining)
    else active.delete(profile)
  }
}
