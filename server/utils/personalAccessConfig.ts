function httpsOrigin(value: string | undefined) {
  if (!value) return null
  const url = URL.parse(value)
  if (!url || url.protocol !== 'https:' || (value !== url.origin && value !== url.origin + '/')) return null
  return url.origin
}

export function productionAccessConfig() {
  const origin = httpsOrigin(process.env.NET_ORIGIN)
  const issuer = httpsOrigin(process.env.NET_ACCESS_ISSUER)
  const audience = process.env.NET_ACCESS_AUD?.trim()
  if (!origin || !issuer || !audience) {
    throw new Error('Production requires HTTPS origins in NET_ORIGIN and NET_ACCESS_ISSUER and a nonempty NET_ACCESS_AUD.')
  }
  return { issuer, audience }
}
