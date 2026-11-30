import {
  classifyVideoContent,
  CONTENT_CATEGORIES,
  getChannelContentRule,
  includesCategory,
  matchesChannelRule,
  type AccountContentPreferences,
  type VideoContentCategory
} from './contentRules'
import { isWithinWindow, sumSeconds, WATCHLOAD_WINDOWS } from './watchload'
import type { PublishedVideo, SubscribedChannel } from './youtubeTypes'

interface CategoryEstimate {
  category: VideoContentCategory
  label: string
  reference?: PublishedVideo
  seconds: number | null
  ratingsUnavailable: boolean
}

export interface ChannelPendingEstimate {
  categories: CategoryEstimate[]
  seconds: number | null
  partial: boolean
  watchedPercent: number | null
}

export function buildPendingEstimates(
  channels: SubscribedChannel[],
  eligibleVideos: PublishedVideo[],
  preferences: AccountContentPreferences,
  now: Date
): Map<string, ChannelPendingEstimate> {
  const videosByChannel = new Map<string, PublishedVideo[]>()
  for (const video of eligibleVideos) {
    if (isWithinWindow(video.publishedAt, now, WATCHLOAD_WINDOWS.month)) {
      const group = videosByChannel.get(video.channelId)
      if (group) group.push(video)
      else videosByChannel.set(video.channelId, [video])
    }
  }

  const estimates = new Map<string, ChannelPendingEstimate>()
  for (const channel of channels) {
    const rule = getChannelContentRule(preferences, channel.id)
    const enabled = CONTENT_CATEGORIES.filter(({ key }) => includesCategory(rule, key))
    if (!enabled.length) continue

    const videos = (videosByChannel.get(channel.id) ?? [])
      .filter((video) => matchesChannelRule(video, rule))
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.id.localeCompare(b.id))
    const publishedSeconds = sumSeconds(videos)
    let coveredSeconds = 0
    const categories = enabled.map(({ key, label }) => {
      const matching = videos.filter((video) => classifyVideoContent(video) === key)
      const reference = matching.find((video) => video.likedByMe === true)
      const referenceTime = reference ? Date.parse(reference.publishedAt) : -Infinity
      const later = matching.filter((video) => Date.parse(video.publishedAt) > referenceTime)
      const ratingsUnavailable = later.some((video) => video.likedByMe === undefined)
      const seconds = reference && !ratingsUnavailable
        ? sumSeconds(later)
        : null
      if (seconds !== null) coveredSeconds += sumSeconds(matching)
      return { category: key, label, reference: ratingsUnavailable ? undefined : reference, seconds, ratingsUnavailable }
    })

    const known = categories.flatMap(({ seconds }) => seconds === null ? [] : [seconds])
    const seconds = known.length ? known.reduce((sum, value) => sum + value, 0) : null
    estimates.set(channel.id, {
      categories,
      seconds,
      watchedPercent: seconds !== null && publishedSeconds > 0 && coveredSeconds === publishedSeconds
        ? Math.round((publishedSeconds - seconds) * 100 / publishedSeconds)
        : null,
      partial: known.length > 0 && known.length < categories.length
    })
  }
  return estimates
}
