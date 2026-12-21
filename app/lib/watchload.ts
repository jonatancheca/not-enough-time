import type { ChannelBreakdown, PublishedVideo, SubscribedChannel, WatchloadSummary } from './youtubeTypes'
import { filterEligibleVideos, matchesChannelRule, type AccountContentPreferences } from './contentRules'

const SECOND = 1000
const DAY_SECONDS = 24 * 60 * 60
const channelNames = new Intl.Collator('es', { sensitivity: 'base' })

export const WATCHLOAD_WINDOWS = {
  day: DAY_SECONDS,
  week: 7 * DAY_SECONDS,
  month: 30 * DAY_SECONDS
} as const

export type WatchloadWindow = keyof typeof WATCHLOAD_WINDOWS

export interface EligibleWatchload {
  videos: PublishedVideo[]
  summary: WatchloadSummary
}

export function parseYouTubeDurationToSeconds(durationIso: string): number {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(durationIso)

  if (!match) {
    throw new Error(`Invalid YouTube duration: ${durationIso}`)
  }

  const [, days = '0', hours = '0', minutes = '0', seconds = '0'] = match
  const hasAnyComponent = [days, hours, minutes, seconds].some((value) => Number(value) > 0)

  if (!hasAnyComponent) {
    return 0
  }

  return (
    Number(days) * DAY_SECONDS +
    Number(hours) * 60 * 60 +
    Number(minutes) * 60 +
    Number(seconds)
  )
}

export function isWithinWindow(publishedAt: string, now: Date, windowSeconds: number): boolean {
  const publishedTime = new Date(publishedAt).getTime()
  const nowTime = now.getTime()
  const oldestAllowed = nowTime - windowSeconds * SECOND

  return publishedTime <= nowTime && publishedTime >= oldestAllowed
}

export function getVideoWindow(publishedAt: string, now: Date): WatchloadWindow | 'older' {
  if (isWithinWindow(publishedAt, now, WATCHLOAD_WINDOWS.day)) {
    return 'day'
  }

  if (isWithinWindow(publishedAt, now, WATCHLOAD_WINDOWS.week)) {
    return 'week'
  }

  if (isWithinWindow(publishedAt, now, WATCHLOAD_WINDOWS.month)) {
    return 'month'
  }

  return 'older'
}

export function buildWatchloadSummary(
  channels: SubscribedChannel[],
  videos: PublishedVideo[],
  now: Date = new Date()
): WatchloadSummary {
  return buildEligibleWatchload(channels, videos, undefined, now).summary
}

export function buildEligibleWatchload(
  channels: SubscribedChannel[],
  videos: PublishedVideo[],
  preferences?: AccountContentPreferences,
  now: Date = new Date(),
  discardedVideoIds: ReadonlySet<string> = new Set()
): EligibleWatchload {
  const eligibleVideos = preferences ? filterEligibleVideos(videos, preferences) : videos
  const { monthVideos, latestByChannel } = collectMonthlyPublications(videos, now, preferences)
  const monthSeconds = sumSeconds(monthVideos)
  const requiredVideos = monthVideos.filter((video) => !discardedVideoIds.has(video.id))
  const requiredByWindow = {
    day: summarizeVideos(filterWindow(requiredVideos, now, WATCHLOAD_WINDOWS.day)),
    week: summarizeVideos(filterWindow(requiredVideos, now, WATCHLOAD_WINDOWS.week)),
    month: summarizeVideos(requiredVideos)
  }
  const channelRanking = buildChannelRanking(channels, monthVideos, now, monthSeconds, latestByChannel)

  return {
    videos: eligibleVideos,
    summary: {
      monthSeconds,
      requiredByWindow,
      requiredDailySeconds: requiredByWindow.month.seconds / 30,
      videoCount: monthVideos.length,
      channelRanking,
      channelBreakdown: channelRanking.filter((entry) => entry.videoCount > 0)
    }
  }
}

export function secondsToHours(seconds: number): number {
  return seconds / 60 / 60
}

export const formatInteger = new Intl.NumberFormat('es-ES', { useGrouping: 'always', maximumFractionDigits: 0 }).format

export function formatPosition(seconds: number) {
  return seconds < 60 ? seconds + ' s' : formatDuration(seconds)
}

export function formatDuration(seconds: number): string {
  const roundedSeconds = Math.round(seconds)
  const hours = Math.floor(roundedSeconds / 3600)
  const minutes = Math.floor((roundedSeconds % 3600) / 60)

  if (hours === 0) {
    return `${minutes} min`
  }

  if (minutes === 0) {
    return `${formatInteger(hours)} h`
  }

  return `${formatInteger(hours)} h ${minutes} min`
}

export function formatHours(seconds: number, digits = 1): string {
  return `${secondsToHours(seconds).toLocaleString('es-ES', {
    useGrouping: 'always',
    maximumFractionDigits: digits,
    minimumFractionDigits: digits
  })} h`
}

function filterWindow(videos: PublishedVideo[], now: Date, windowSeconds: number): PublishedVideo[] {
  return videos.filter((video) => isWithinWindow(video.publishedAt, now, windowSeconds))
}

function summarizeVideos(videos: PublishedVideo[]) {
  return { seconds: sumSeconds(videos), videoCount: videos.length }
}

export function sumSeconds(videos: PublishedVideo[]): number {
  return videos.reduce((total, video) => total + normalizeVideoSeconds(video.durationSeconds), 0)
}

function normalizeVideoSeconds(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0
  }

  return Math.min(value, Number.MAX_SAFE_INTEGER)
}

export function compareChannelNames(left: ChannelBreakdown, right: ChannelBreakdown) {
  return channelNames.compare(left.channel.title, right.channel.title)
}

function collectMonthlyPublications(videos: PublishedVideo[], now: Date, preferences?: AccountContentPreferences) {
  const monthVideos: PublishedVideo[] = []
  const latestByChannel = new Map<string, PublishedVideo>()
  for (const video of videos) {
    if (!isWithinWindow(video.publishedAt, now, WATCHLOAD_WINDOWS.month)) continue
    const rule = preferences?.channelRules[video.channelId]
    if (!rule?.excluded) {
      if (!matchesChannelRule(video, rule)) continue
      monthVideos.push(video)
    }

    const previous = latestByChannel.get(video.channelId)
    if (!previous || Date.parse(video.publishedAt) > Date.parse(previous.publishedAt)) {
      latestByChannel.set(video.channelId, video)
    }
  }
  return { monthVideos, latestByChannel }
}

function buildChannelRanking(
  channels: SubscribedChannel[],
  monthVideos: PublishedVideo[],
  now: Date,
  monthSeconds: number,
  latestByChannel: ReadonlyMap<string, PublishedVideo>
): ChannelBreakdown[] {
  return channels
    .map((channel) => {
      const channelVideos = monthVideos.filter((video) => video.channelId === channel.id)
      const channelMonthSeconds = sumSeconds(channelVideos)

      return {
        channel,
        daySeconds: sumSeconds(filterWindow(channelVideos, now, WATCHLOAD_WINDOWS.day)),
        weekSeconds: sumSeconds(filterWindow(channelVideos, now, WATCHLOAD_WINDOWS.week)),
        monthSeconds: channelMonthSeconds,
        videoCount: channelVideos.length,
        monthPercent: monthSeconds === 0 ? 0 : Math.round(channelMonthSeconds * 100 / monthSeconds),
        shareOfMonth: monthSeconds === 0 ? 0 : channelMonthSeconds / monthSeconds,
        latestVideo: latestByChannel.get(channel.id)
      }
    })
    .sort((left, right) =>
      right.monthPercent - left.monthPercent || compareChannelNames(left, right)
    )
}
