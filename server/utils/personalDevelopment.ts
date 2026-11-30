export function isPersonalDevelopment() {
  return import.meta.dev && String(useRuntimeConfig().public.personalServer) === 'true'
}

export function loopbackOrigin(host: string | undefined) {
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)) return null
  const url = URL.parse('http://' + host)
  return url?.origin ?? null
}
