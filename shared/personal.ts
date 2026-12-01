import type { PublishedVideo } from '../app/lib/youtubeTypes'
import type { AccountContentPreferences } from '../app/lib/contentRules'
import type { YouTubeCacheSnapshot } from '../app/lib/youtubeCache'
import type { YouTubeSyncErrorKind, YouTubeSyncStatus } from '../app/lib/youtubeSync'

export type ShortPublication = Pick<PublishedVideo, 'id' | 'publishedAt'>

export interface VerticalProgress extends ShortPublication {
  seconds: number
  finished: boolean
  reference?: { id: string } | null
  watchedThrough?: ShortPublication | null
  resetId?: string
}

export interface PersonalSession {
  status: 'connected' | 'disconnected' | 'expired' | 'missing_configuration'
  generation: string | null
  accountId: string | null
}

export interface PersonalSettings {
  rankingByName: boolean
  hiddenVideoIds: string[]
  discardedVideoIds: string[]
  preferences: AccountContentPreferences
  minutes: number | null
  progress: VerticalProgress | null
}

export interface PersonalDashboard {
  settings: PersonalSettings
  snapshot: YouTubeCacheSnapshot | null
  status: YouTubeSyncStatus
  error: { kind: YouTubeSyncErrorKind, message: string, recoverable: boolean } | null
}
