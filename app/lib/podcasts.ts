import type { PublishedVideo } from './youtubeTypes'

export interface PodcastEntry {
  id: string
  videoId: string | null
  title: string
  video: PublishedVideo | null
  likedByMe?: boolean
}

export interface PodcastPlaylist {
  id: string
  entries: PodcastEntry[]
}

export type PodcastDestination = 'first' | { before: string | null }

export function podcastMovePositions(entries: readonly { id: string }[], id: string, destination: PodcastDestination) {
  const from = entries.findIndex((entry) => entry.id === id)
  const before = destination === 'first'
    ? 0
    : destination.before === null ? entries.length : entries.findIndex((entry) => entry.id === destination.before)
  if (from < 0 || before < 0) throw new Error('La lista «Podcasts» ha cambiado en YouTube. Actualízala y vuelve a intentarlo.')
  return { from, to: before > from ? before - 1 : before }
}
