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
import { comparePublication, getVerticalVideos, laterPublication, latestLikedShort } from './verticalQueue'
import type { ShortPublication } from '../../shared/personal'
import type { PublishedVideo, SubscribedChannel } from './youtubeTypes'

interface CategoryEstimate {
  category: VideoContentCategory
  label: string
  reference?: PublishedVideo
  shortCutoff?: ShortPublication
  seconds: number | null
  ratingsUnavailable: boolean
}

export interface ChannelPendingEstimate {
  categories: CategoryEstimate[]
  seconds: number | null
  partial: boolean
  watchedPercent: number | null
  watchedSeconds: number | null
}

export function buildPendingEstimates(
  channels: SubscribedChannel[],
  eligibleVideos: PublishedVideo[],
  preferences: AccountContentPreferences,
  now: Date,
  watchedThrough: ShortPublication | null = null,
  hiddenVideoIds: ReadonlySet<string> = new Set(),
  discardedVideoIds: ReadonlySet<string> = new Set()
): Map<string, ChannelPendingEstimate> {
  const videosByChannel = new Map<string, PublishedVideo[]>()
  for (const video of eligibleVideos) {
    if (isWithinWindow(video.publishedAt, now, WATCHLOAD_WINDOWS.month)) {
      const group = videosByChannel.get(video.channelId)
      if (group) group.push(video)
      else videosByChannel.set(video.channelId, [video])
    }
  }

  const subscribed = new Set(channels.map((channel) => channel.id))
  const shorts = getVerticalVideos(eligibleVideos, now).filter((video) => subscribed.has(video.channelId)
    && !hiddenVideoIds.has(video.id) && includesCategory(preferences.channelRules[video.channelId], 'short'))
  const shortCutoff = laterPublication(watchedThrough, latestLikedShort(shorts))
  const estimates = new Map<string, ChannelPendingEstimate>()
  for (const channel of channels) {
    const rule = getChannelContentRule(preferences, channel.id)
    const enabled = CONTENT_CATEGORIES.filter(({ key }) => includesCategory(rule, key))
    if (!enabled.length) continue

    const videos = (videosByChannel.get(channel.id) ?? [])
      .filter((video) => matchesChannelRule(video, rule))
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.id.localeCompare(b.id))
    const viewingVideos = videos.filter((video) => !discardedVideoIds.has(video.id))
    const viewingSeconds = sumSeconds(viewingVideos)
    let coveredSeconds = 0
    const categories = enabled.map<CategoryEstimate>(({ key, label }) => {
      const matching = viewingVideos.filter((video) => classifyVideoContent(video) === key)
      if (!matching.length && videos.some((video) => classifyVideoContent(video) === key)) {
        return { category: key, label, seconds: 0, ratingsUnavailable: false }
      }
      if (key === 'short' && matching.length && shortCutoff) {
        const later = matching.filter((video) => comparePublication(video, shortCutoff) > 0)
        const ratingsUnavailable = !watchedThrough && later.some((video) => video.likedByMe === undefined && video.verticalLikedAt === undefined)
        const seconds = ratingsUnavailable ? null : sumSeconds(later)
        if (seconds !== null) coveredSeconds += sumSeconds(matching)
        return { category: key, label, shortCutoff, seconds, ratingsUnavailable }
      }
      const reference = key === 'short' ? undefined : matching.find((video) => video.likedByMe === true)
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
    const hasWatchReference = categories.some((type) => type.seconds !== null && (type.reference || type.shortCutoff))
    estimates.set(channel.id, {
      categories,
      seconds,
      watchedSeconds: seconds !== null && hasWatchReference ? coveredSeconds - seconds : null,
      watchedPercent: seconds !== null && viewingSeconds > 0 && coveredSeconds === viewingSeconds
        ? Math.round((viewingSeconds - seconds) * 100 / viewingSeconds)
        : null,
      partial: known.length > 0 && known.length < categories.length
    })
  }
  return estimates
}
