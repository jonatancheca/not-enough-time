export interface YouTubePlayer {
  getCurrentTime(): number
  getVideoUrl(): string
  loadVideoById(options: { videoId: string, startSeconds: number }): void
  cueVideoById(options: { videoId: string, startSeconds: number }): void
  destroy(): void
}

interface PlayerApi {
  Player: new (frame: HTMLIFrameElement, options: {
    events: {
      onReady(): void
      onAutoplayBlocked(): void
      onStateChange(event: { data: number }): void
      onError(): void
    }
  }) => YouTubePlayer
}

interface PlayerWindow extends Window {
  YT?: PlayerApi
  onYouTubeIframeAPIReady?: () => void
}

let loading: Promise<PlayerApi> | null = null

export function loadYouTubePlayer(): Promise<PlayerApi> {
  const browser = window as PlayerWindow
  if (browser.YT?.Player) return Promise.resolve(browser.YT)
  if (loading) return loading
  loading = new Promise<PlayerApi>((resolve, reject) => {
    const script = document.createElement('script')
    const previousReady = browser.onYouTubeIframeAPIReady
    const timer = window.setTimeout(fail, 15000)

    function fail() {
      window.clearTimeout(timer)
      browser.onYouTubeIframeAPIReady = previousReady
      script.remove()
      loading = null
      reject(new Error('No se ha podido conectar con el reproductor de YouTube.'))
    }

    browser.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timer)
      browser.onYouTubeIframeAPIReady = previousReady
      previousReady?.()
      if (browser.YT?.Player) resolve(browser.YT)
      else fail()
    }
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = fail
    document.head.append(script)
  })
  return loading
}
