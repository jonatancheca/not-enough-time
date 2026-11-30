import type { AccountContentPreferences } from '../app/lib/contentRules'
import type { YouTubeCacheSnapshot } from '../app/lib/youtubeCache'
import type { YouTubeSyncErrorKind, YouTubeSyncStatus } from '../app/lib/youtubeSync'

export interface VerticalProgress {
  id: string
  publishedAt: string
  seconds: number
  finished: boolean
}

export interface PersonalSession {
  status: 'connected' | 'disconnected' | 'expired' | 'missing_configuration'
  generation: string | null
  accountId: string | null
}

export interface PersonalSettings {
  preferences: AccountContentPreferences
  minutes: number
  progress: VerticalProgress | null
}

export interface PersonalDashboard {
  settings: PersonalSettings
  snapshot: YouTubeCacheSnapshot | null
  status: YouTubeSyncStatus
  error: { kind: YouTubeSyncErrorKind, message: string, recoverable: boolean } | null
}
