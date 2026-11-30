import type { PublishedVideo } from './youtubeTypes'

export const CONTENT_CATEGORIES = [
  { key: 'short', label: 'Shorts' },
  { key: 'long', label: 'Vídeos' },
  { key: 'live', label: 'Emisiones en directo' }
] as const

export type VideoContentCategory = typeof CONTENT_CATEGORIES[number]['key']

export interface ExcludedContentCategories {
  short: boolean
  long: boolean
  live: boolean
}

export interface ChannelContentRule {
  excluded: boolean
  excludedCategories: ExcludedContentCategories
}

export interface AccountContentPreferences {
  accountId: string
  channelRules: Record<string, ChannelContentRule>
}

export function createContentPreferences(accountId: string): AccountContentPreferences {
  assertIdentifier(accountId, 'accountId')

  return {
    accountId,
    channelRules: {}
  }
}

export function createChannelContentRule(): ChannelContentRule {
  return {
    excluded: false,
    excludedCategories: {
      short: false,
      long: false,
      live: false
    }
  }
}

export function getChannelContentRule(
  preferences: AccountContentPreferences,
  channelId: string
): ChannelContentRule {
  assertIdentifier(channelId, 'channelId')
  return cloneRule(preferences.channelRules[channelId] ?? createChannelContentRule())
}

export function setChannelExcluded(
  preferences: AccountContentPreferences,
  channelId: string,
  excluded: boolean
): AccountContentPreferences {
  const currentRule = getChannelContentRule(preferences, channelId)

  return withChannelRule(preferences, channelId, {
    ...currentRule,
    excluded
  })
}

export function setContentCategoryExcluded(
  preferences: AccountContentPreferences,
  channelId: string,
  category: VideoContentCategory,
  excluded: boolean
): AccountContentPreferences {
  const currentRule = getChannelContentRule(preferences, channelId)

  return withChannelRule(preferences, channelId, {
    ...currentRule,
    excludedCategories: {
      ...currentRule.excludedCategories,
      [category]: excluded
    }
  })
}

export function videoOrientation(video: Pick<PublishedVideo, 'orientation' | 'isVertical'>) {
  return video.orientation ?? (video.isVertical ? 'vertical' : 'unknown')
}

export function classifyVideoContent(video: PublishedVideo): VideoContentCategory | null {
  if (video.liveStatus !== 'none') return 'live'
  const orientation = videoOrientation(video)
  if (orientation === 'vertical') return 'short'
  if (orientation === 'horizontal') return 'long'
  return null
}

export function isVideoEligible(
  video: PublishedVideo,
  preferences: AccountContentPreferences
): boolean {
  const rule = preferences.channelRules[video.channelId]

  if (!rule) {
    return true
  }

  const category = classifyVideoContent(video)
  return !rule.excluded && (category === null || !rule.excludedCategories[category])
}

export function filterEligibleVideos<T extends PublishedVideo>(
  videos: readonly T[],
  preferences: AccountContentPreferences
): T[] {
  return videos.filter((video) => isVideoEligible(video, preferences))
}

function withChannelRule(
  preferences: AccountContentPreferences,
  channelId: string,
  rule: ChannelContentRule
): AccountContentPreferences {
  return {
    ...preferences,
    channelRules: {
      ...preferences.channelRules,
      [channelId]: cloneRule(rule)
    }
  }
}

function cloneRule(rule: ChannelContentRule): ChannelContentRule {
  return {
    excluded: rule.excluded,
    excludedCategories: { ...rule.excludedCategories }
  }
}

function assertIdentifier(value: string, name: string): void {
  if (value.trim().length === 0) {
    throw new TypeError(`${name} must not be empty`)
  }
}
