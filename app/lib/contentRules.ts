import type { PublishedVideo } from './youtubeTypes'

export const CONTENT_CATEGORIES = [
  { key: 'short', label: 'Shorts' },
  { key: 'long', label: 'Vídeos' },
  { key: 'live', label: 'Emisiones en directo' }
] as const

export type VideoContentCategory = typeof CONTENT_CATEGORIES[number]['key']

export type ChannelRuleField = VideoContentCategory | 'all' | 'excluded' | 'hideShorts'

export interface SelectedContentCategories {
  short: boolean
  long: boolean
  live: boolean
}

export interface ChannelContentRule {
  excluded: boolean
  selectedCategories: SelectedContentCategories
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
    selectedCategories: {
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

export function showsAllCategories(rule: ChannelContentRule): boolean {
  const { short, long, live } = rule.selectedCategories
  return !short && !long && !live
}

export function includesCategory(rule: ChannelContentRule | undefined, category: VideoContentCategory | null): boolean {
  return !rule || (!rule.excluded && (showsAllCategories(rule) || (category !== null && rule.selectedCategories[category])))
}

export function onlyShorts(rule: ChannelContentRule): boolean {
  const { short, long, live } = rule.selectedCategories
  return short && !long && !live
}

export function changeChannelRule(rule: ChannelContentRule, field: ChannelRuleField, value: boolean): ChannelContentRule {
  if (field === 'excluded') return { ...rule, excluded: value }
  if (field === 'all') return { ...rule, selectedCategories: createChannelContentRule().selectedCategories }
  if (field === 'hideShorts') {
    if (onlyShorts(rule)) return { ...rule, excluded: true }
    if (showsAllCategories(rule)) return { ...rule, selectedCategories: { short: false, long: true, live: true } }
    return { ...rule, selectedCategories: { ...rule.selectedCategories, short: false } }
  }
  return { ...rule, selectedCategories: { ...rule.selectedCategories, [field]: value } }
}

export function updateContentRule(
  preferences: AccountContentPreferences, channelId: string, field: ChannelRuleField, value: boolean
): AccountContentPreferences {
  const rule = changeChannelRule(getChannelContentRule(preferences, channelId), field, value)
  return { ...preferences, channelRules: { ...preferences.channelRules, [channelId]: rule } }
}

// Removing the rule restores a new subscription to the «Nuevos» filter.
export function undoNewChannelExclusion(rule: ChannelContentRule | undefined): ChannelContentRule | null {
  if (!rule || (rule.excluded && showsAllCategories(rule))) return null
  return { ...rule, excluded: false }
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

export function matchesChannelRule(
  video: PublishedVideo, rule: ChannelContentRule | undefined, format?: 'horizontal' | 'vertical'
): boolean {
  if (format && (videoOrientation(video) !== format || !includesCategory(rule, format === 'horizontal' ? 'long' : 'short'))) return false
  return includesCategory(rule, classifyVideoContent(video))
}

export function isVideoEligible(video: PublishedVideo, preferences: AccountContentPreferences): boolean {
  return matchesChannelRule(video, preferences.channelRules[video.channelId])
}

export function filterEligibleVideos<T extends PublishedVideo>(
  videos: readonly T[],
  preferences: AccountContentPreferences
): T[] {
  return videos.filter((video) => isVideoEligible(video, preferences))
}

function cloneRule(rule: ChannelContentRule): ChannelContentRule {
  return {
    excluded: rule.excluded,
    selectedCategories: { ...rule.selectedCategories }
  }
}

function assertIdentifier(value: string, name: string): void {
  if (value.trim().length === 0) {
    throw new TypeError(`${name} must not be empty`)
  }
}
