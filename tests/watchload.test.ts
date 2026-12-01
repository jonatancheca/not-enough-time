import { describe, expect, it } from 'vitest'
import { buildPendingEstimates } from '../app/lib/pendingEstimate'
import { watchloadData } from '../app/lib/watchloadData'
import type { YouTubeCacheSnapshot } from '../app/lib/youtubeCache'
import {
  buildEligibleWatchload,
  buildWatchloadSummary,
  formatDuration,
  formatHours,
  formatInteger,
  getVideoWindow,
  parseYouTubeDurationToSeconds
} from '../app/lib/watchload'
import {
  createContentPreferences,
  updateContentRule
} from '../app/lib/contentRules'
import type { PublishedVideo, SubscribedChannel } from '../app/lib/youtubeTypes'

const now = new Date('2026-06-14T12:00:00.000Z')

const channels: SubscribedChannel[] = [
  {
    id: 'alpha',
    title: 'Alpha',
    avatarUrl: 'https://example.com/alpha.jpg',
    url: 'https://example.com/alpha'
  },
  {
    id: 'beta',
    title: 'Beta',
    avatarUrl: 'https://example.com/beta.jpg',
    url: 'https://example.com/beta'
  }
]

describe('watchload calculations', () => {
  it('groups Spanish counts and hours from four digits and keeps decimal precision', () => {
    expect(formatInteger(999)).toBe('999')
    expect(formatInteger(1000)).toBe('1.000')
    expect(formatInteger(1234567)).toBe('1.234.567')
    expect(formatDuration(1234 * 3600 + 300)).toBe('1.234 h 5 min')
    expect(formatHours(1234.5 * 3600, 2)).toBe('1.234,50 h')
  })

  it('parses YouTube ISO 8601 durations to seconds', () => {
    expect(parseYouTubeDurationToSeconds('PT15M33S')).toBe(933)
    expect(parseYouTubeDurationToSeconds('PT1H02M03S')).toBe(3723)
    expect(parseYouTubeDurationToSeconds('P1DT2H')).toBe(93600)
    expect(parseYouTubeDurationToSeconds('PT0S')).toBe(0)
  })

  it('classifies videos into moving windows with a fixed clock', () => {
    expect(getVideoWindow(isoHoursAgo(2), now)).toBe('day')
    expect(getVideoWindow(isoDaysAgo(3), now)).toBe('week')
    expect(getVideoWindow(isoDaysAgo(12), now)).toBe('month')
    expect(getVideoWindow(isoDaysAgo(31), now)).toBe('older')
  })

  it('includes exact moving-window boundaries and excludes one millisecond beyond them', () => {
    expect(getVideoWindow(isoMillisecondsAgo(24 * 60 * 60 * 1000), now)).toBe('day')
    expect(getVideoWindow(isoMillisecondsAgo(24 * 60 * 60 * 1000 + 1), now)).toBe('week')
    expect(getVideoWindow(isoMillisecondsAgo(7 * 24 * 60 * 60 * 1000), now)).toBe('week')
    expect(getVideoWindow(isoMillisecondsAgo(7 * 24 * 60 * 60 * 1000 + 1), now)).toBe('month')
    expect(getVideoWindow(isoMillisecondsAgo(30 * 24 * 60 * 60 * 1000), now)).toBe('month')
    expect(getVideoWindow(isoMillisecondsAgo(30 * 24 * 60 * 60 * 1000 + 1), now)).toBe('older')
    expect(getVideoWindow(isoMillisecondsAgo(-1), now)).toBe('older')
  })

  it('calculates daily, weekly, monthly and required daily seconds', () => {
    const summary = buildWatchloadSummary(channels, [
      video('day', 'alpha', isoHoursAgo(2), 1800),
      video('week', 'alpha', isoDaysAgo(3), 3600),
      video('month', 'beta', isoDaysAgo(12), 7200),
      video('older', 'beta', isoDaysAgo(31), 18000),
      video('future', 'beta', isoHoursAgo(-1), 600)
    ], now)

    expect(summary.requiredByWindow.day.seconds).toBe(1800)
    expect(summary.requiredByWindow.week.seconds).toBe(5400)
    expect(summary.monthSeconds).toBe(12600)
    expect(summary.requiredDailySeconds).toBe(420)
    expect(summary.videoCount).toBe(3)
  })

  it('averages only covered eligible durations over all 30 days, including partial channels', () => {
    const uploads = [
      video('old', 'alpha', isoDaysAgo(31), 3600),
      { ...video('seen', 'alpha', isoDaysAgo(30), 15 * 3600), likedByMe: true },
      { ...video('pending', 'alpha', isoDaysAgo(1), 3600), likedByMe: false },
      video('no-live-reference', 'alpha', isoDaysAgo(3), 7200, 'completed'),
      video('no-channel-reference', 'beta', isoDaysAgo(4), 600)
    ]
    const preferences = createContentPreferences('owner')
    const snapshot: YouTubeCacheSnapshot = {
      version: 1, accountId: 'owner', subscriptions: channels, videos: uploads,
      updatedAt: now.toISOString(), channelUpdatedAt: { alpha: now.toISOString(), beta: now.toISOString() },
      failedChannelIds: [], lastCompleteSyncAt: now.toISOString()
    }
    const estimate = (source = snapshot, rules = preferences) =>
      watchloadData(source, rules, null, new Set(['seen']), new Set(), now)?.dailyCapacityEstimate
    expect(estimate()).toEqual({ seconds: 30 * 60, partial: true })
    const onlyKnown = updateContentRule(updateContentRule(preferences, 'alpha', 'long', true), 'beta', 'excluded', true)
    expect(estimate(snapshot, onlyKnown)).toEqual({ seconds: 30 * 60, partial: false })
    expect(estimate({ ...snapshot, channelUpdatedAt: {} })).toBeNull()
    expect(estimate({ ...snapshot, videos: uploads.filter(({ id }) => id !== 'seen') })).toBeNull()
    expect(estimate({ ...snapshot, videos: [], failedChannelIds: ['alpha'] })).toBeNull()
    expect(estimate({ ...snapshot, videos: [uploads[1]!], failedChannelIds: ['beta'] })).toEqual({ seconds: 1800, partial: true })
  })

  it.each([
    { category: 'long', orientation: 'horizontal', live: 'none' },
    { category: 'live', orientation: 'horizontal', live: 'completed' },
    { category: 'short', orientation: 'vertical', live: 'none' }
  ] as const)('excludes explicit discards from required, pending and watched time for $category', ({ category, orientation, live }) => {
    const upload = (id: string, days: number, seconds: number, likedByMe?: boolean) => ({
      ...video(id, 'alpha', isoDaysAgo(days), seconds, live, orientation), likedByMe
    })
    const snapshot: YouTubeCacheSnapshot = {
      version: 1, accountId: 'owner', subscriptions: channels,
      videos: [upload('old-discard', 8, 900), upload('seen', 7, 300, true), upload('saved', 5, 120, false),
        upload('discarded-like', 3, 600, true), upload('unknown-discard', 1, 180)],
      updatedAt: now.toISOString(), channelUpdatedAt: { alpha: now.toISOString(), beta: now.toISOString() },
      failedChannelIds: [], lastCompleteSyncAt: now.toISOString()
    }
    const rules = updateContentRule(createContentPreferences('owner'), 'alpha', category, true)
    const discarded = new Set(['old-discard', 'discarded-like', 'unknown-discard'])
    const calculate = () => watchloadData(snapshot, rules, null, new Set([...discarded, 'saved']), discarded, now)!
    const data = calculate()
    expect(data.summary).toMatchObject({
      monthSeconds: 2100, requiredDailySeconds: 14,
      requiredByWindow: {
        day: { seconds: 0, videoCount: 0 },
        week: { seconds: 420, videoCount: 2 },
        month: { seconds: 420, videoCount: 2 }
      }
    })
    expect(data.pendingByChannel.get('alpha')).toMatchObject({
      seconds: 120, watchedSeconds: 300, watchedPercent: 71,
      categories: [category === 'short' ? { shortCutoff: { id: 'seen' } } : { reference: { id: 'seen' } }]
    })
    expect(data.dailyCapacityEstimate).toEqual({ seconds: 10, partial: false })

    discarded.delete('unknown-discard')
    expect(calculate().summary.requiredByWindow).toEqual({
      day: { seconds: 180, videoCount: 1 },
      week: { seconds: 600, videoCount: 3 },
      month: { seconds: 600, videoCount: 3 }
    })
    expect(calculate().summary.requiredDailySeconds).toBe(20)
    expect(calculate().pendingByChannel.get('alpha')?.seconds).toBeNull()

    for (const video of snapshot.videos) discarded.add(video.id)
    const none = calculate()
    expect(none.summary.requiredDailySeconds).toBe(0)
    expect(none.pendingByChannel.get('alpha')).toMatchObject({ seconds: 0, watchedSeconds: null, watchedPercent: null })
    expect(none.dailyCapacityEstimate).toBeNull()
  })

  it('retains a known zero when the shared Short reference precedes all eligible Shorts', () => {
    const snapshot: YouTubeCacheSnapshot = {
      version: 1, accountId: 'owner', subscriptions: channels,
      videos: [video('new-short', 'beta', isoDaysAgo(1), 90, 'none', 'vertical')],
      updatedAt: now.toISOString(), channelUpdatedAt: { alpha: now.toISOString(), beta: now.toISOString() },
      failedChannelIds: [], lastCompleteSyncAt: now.toISOString()
    }
    const mark = { id: 'previous-short', publishedAt: isoDaysAgo(2) }
    const progress = { ...mark, seconds: 0, finished: true, watchedThrough: mark }
    const data = watchloadData(snapshot, createContentPreferences('owner'), progress, new Set(), new Set(), now)
    expect(data?.dailyCapacityEstimate).toEqual({ seconds: 0, partial: false })
  })

  it('aggregates month watchload by subscribed channel', () => {
    const summary = buildWatchloadSummary(channels, [
      video('alpha-1', 'alpha', isoHoursAgo(2), 1800),
      video('alpha-2', 'alpha', isoDaysAgo(3), 3600),
      video('beta-1', 'beta', isoDaysAgo(12), 7200)
    ], now)

    expect(summary.channelBreakdown).toHaveLength(2)
    expect(summary.channelBreakdown[0].channel.id).toBe('beta')
    expect(summary.channelBreakdown[0].monthSeconds).toBe(7200)
    expect(summary.channelBreakdown[0].shareOfMonth).toBeCloseTo(7200 / 12600)
    expect(summary.channelBreakdown[1].channel.id).toBe('alpha')
    expect(summary.channelBreakdown[1].daySeconds).toBe(1800)
    expect(summary.channelBreakdown[1].weekSeconds).toBe(5400)
  })

  it('orders all channels by displayed monthly percentage and then by Spanish name, including zero percent', () => {
    const subscriptions = ['Zeta', 'Ñandú', 'Álamo', 'Nube', 'Cine'].map((title) => ({
      ...channels[0]!, id: title, title
    }))
    const result = buildWatchloadSummary(subscriptions, [
      video('main', 'Cine', isoHoursAgo(2), 832),
      video('second', 'Ñandú', isoHoursAgo(2), 84),
      video('third', 'Nube', isoHoursAgo(2), 83),
      video('small', 'Zeta', isoHoursAgo(2), 1)
    ], now)
    expect(result.channelRanking.map((row) => [row.monthPercent, row.channel.title])).toEqual([
      [83, 'Cine'], [8, 'Nube'], [8, 'Ñandú'], [0, 'Álamo'], [0, 'Zeta']
    ])
    expect(result.channelBreakdown).toHaveLength(4)
  })

  it('filters channels and orientation categories before every calculation and listing', () => {
    const basePreferences = updateContentRule(
      createContentPreferences('account-a'),
      'alpha',
      'long',
      true
    )
    const preferences = updateContentRule(basePreferences, 'beta', 'excluded', true)
    const result = buildEligibleWatchload(channels, [
      video('short-299', 'alpha', isoHoursAgo(1), 299, 'none', 'vertical'),
      video('long-300', 'alpha', isoHoursAgo(1), 300),
      video('live-300', 'alpha', isoHoursAgo(1), 300, 'completed'),
      video('excluded-channel', 'beta', isoHoursAgo(1), 900)
    ], preferences, now)

    expect(result.videos.map(({ id }) => id)).toEqual(['long-300'])
    expect(result.summary.requiredByWindow.day.seconds).toBe(300)
    expect(result.summary.requiredByWindow.week.seconds).toBe(300)
    expect(result.summary.monthSeconds).toBe(300)
    expect(result.summary.videoCount).toBe(1)
    expect(result.summary.channelBreakdown.map(({ channel }) => channel.id)).toEqual(['alpha'])
  })

  it('calculates monthly shares using the formats selected independently for each channel', () => {
    const uploads = [
      video('short', 'alpha', isoHoursAgo(1), 60, 'none', 'vertical'),
      video('horizontal', 'alpha', isoHoursAgo(1), 600),
      video('live', 'alpha', isoHoursAgo(1), 1200, 'completed', 'vertical'),
      video('square', 'alpha', isoHoursAgo(1), 300, 'none', 'square'),
      video('unknown', 'alpha', isoHoursAgo(1), 900, 'none', 'unknown'),
      video('old-short', 'alpha', isoDaysAgo(31), 600, 'none', 'vertical'),
      video('other-horizontal', 'beta', isoHoursAgo(1), 180),
      video('other-short', 'beta', isoHoursAgo(1), 360, 'none', 'vertical')
    ]
    const shortsOnly = updateContentRule(createContentPreferences('account'), 'alpha', 'short', true)
    const preferences = updateContentRule(shortsOnly, 'beta', 'long', true)
    const summary = buildEligibleWatchload(channels, uploads, preferences, now).summary

    expect(summary.monthSeconds).toBe(240)
    expect(summary.channelRanking).toMatchObject([
      { channel: { id: 'beta' }, monthSeconds: 180, videoCount: 1, monthPercent: 75, shareOfMonth: 0.75 },
      { channel: { id: 'alpha' }, monthSeconds: 60, videoCount: 1, monthPercent: 25, shareOfMonth: 0.25 }
    ])

    const onlyAlpha = updateContentRule(preferences, 'beta', 'excluded', true)
    expect(buildEligibleWatchload(channels, uploads, onlyAlpha, now).summary.channelRanking)
      .toMatchObject([{ monthPercent: 100 }, { monthPercent: 0 }])
    const noSelectedUploads = updateContentRule(onlyAlpha, 'alpha', 'excluded', true)
    expect(buildEligibleWatchload(channels, uploads, noSelectedUploads, now).summary.channelRanking)
      .toMatchObject([{ monthPercent: 0, shareOfMonth: 0 }, { monthPercent: 0, shareOfMonth: 0 }])
  })

  it('shows the latest selected type, or the actual latest publication when the channel is excluded', () => {
    const uploads = [
      video('short', 'alpha', isoDaysAgo(2), 90, 'none', 'vertical'),
      video('horizontal', 'alpha', isoDaysAgo(3), 600),
      video('unknown', 'alpha', isoHoursAgo(2), 60, 'none', 'unknown'),
      video('live', 'alpha', isoHoursAgo(1), 300, 'completed', 'vertical'),
      video('older-short', 'alpha', isoDaysAgo(7), 30, 'none', 'vertical'),
      video('future', 'alpha', isoHoursAgo(-1), 60),
      video('outside-window', 'beta', isoDaysAgo(31), 60)
    ]
    const shortsOnly = updateContentRule(createContentPreferences('account'), 'alpha', 'short', true)
    const excluded = updateContentRule(shortsOnly, 'alpha', 'excluded', true)
    const row = (preferences: typeof shortsOnly) => buildEligibleWatchload(channels, uploads, preferences, now)
      .summary.channelRanking.find(({ channel }) => channel.id === 'alpha')

    expect(row(shortsOnly)?.latestVideo?.id).toBe('short')
    expect(row(excluded)).toMatchObject({ latestVideo: { id: 'live' }, videoCount: 0, monthSeconds: 0 })
    expect(row(updateContentRule(excluded, 'alpha', 'excluded', false))?.latestVideo?.id).toBe('short')
    expect(buildEligibleWatchload(channels, uploads, updateContentRule(excluded, 'beta', 'excluded', true), now)
      .summary.channelRanking.find(({ channel }) => channel.id === 'beta')?.latestVideo).toBeUndefined()
  })

  it('shares the newest liked Short across channels and keeps other formats independent', () => {
    const shorts = updateContentRule(createContentPreferences('owner'), 'beta', 'short', true)
    const preferences = updateContentRule(shorts, 'beta', 'live', true)
    const uploads = [
      { ...video('older-like', 'alpha', isoDaysAgo(20), 60, 'none', 'vertical'), likedByMe: true },
      { ...video('long-new', 'alpha', isoDaysAgo(2), 600), likedByMe: false },
      { ...video('short-ref', 'alpha', isoDaysAgo(3), 90, 'none', 'vertical'), likedByMe: true },
      { ...video('same-time', 'alpha', isoDaysAgo(3), 10, 'none', 'vertical'), likedByMe: false },
      { ...video('short-new', 'alpha', isoDaysAgo(1), 20, 'none', 'vertical'), likedByMe: false },
      { ...video('boundary', 'alpha', isoDaysAgo(30), 300), likedByMe: true },
      { ...video('live-old', 'alpha', isoDaysAgo(31), 1800, 'completed'), likedByMe: true },
      { ...video('live-without-like', 'alpha', isoDaysAgo(5), 500, 'completed'), likedByMe: false },
      { ...video('beta-ref', 'beta', isoDaysAgo(1), 100, 'none', 'vertical'), likedByMe: true },
      { ...video('beta-live', 'beta', isoDaysAgo(2), 60, 'completed'), likedByMe: true },
      { ...video('excluded', 'beta', isoDaysAgo(3), 450), likedByMe: true }
    ]
    const estimates = buildPendingEstimates(channels, uploads, preferences, now)
    expect(estimates.get('alpha')).toMatchObject({
      seconds: 620,
      partial: true,
      categories: [
        { category: 'short', seconds: 20, shortCutoff: { id: 'beta-ref' } },
        { category: 'long', seconds: 600, reference: { id: 'boundary' } },
        { category: 'live', seconds: null, ratingsUnavailable: false }
      ]
    })
    expect(estimates.get('beta')).toMatchObject({
      seconds: 0,
      partial: false,
      categories: [
        { category: 'short', seconds: 0, shortCutoff: { id: 'beta-ref' } },
        { category: 'live', seconds: 0, reference: { id: 'beta-live' } }
      ]
    })
  })

  it('uses a manual mark after its Short disappears and counts same-time Shorts in queue order', () => {
    const preferences = createContentPreferences('owner')
    const date = isoDaysAgo(3)
    const uploads = [
      video('a', 'alpha', date, 90, 'none', 'vertical'),
      video('c', 'alpha', date, 10, 'none', 'vertical'),
      video('earlier', 'beta', isoDaysAgo(5), 60, 'none', 'vertical'),
      { ...video('hidden', 'beta', isoDaysAgo(1), 30, 'none', 'vertical'), likedByMe: true }
    ]
    const estimates = buildPendingEstimates(channels, uploads, preferences, now, { id: 'b', publishedAt: date }, new Set(['hidden']))
    expect(estimates.get('alpha')).toMatchObject({ seconds: 10, watchedPercent: 90 })
    expect(estimates.get('beta')).toMatchObject({ seconds: 30, watchedPercent: 67 })
  })

  it('estimates watched time against the selected formats of the channel, independently of its publication share', () => {
    const shorts = updateContentRule(createContentPreferences('owner'), 'alpha', 'short', true)
    const selected = updateContentRule(shorts, 'alpha', 'long', true)
    const uploads = [
      { ...video('short-ref', 'alpha', isoDaysAgo(2), 60, 'none', 'vertical'), likedByMe: true },
      { ...video('short-new', 'alpha', isoDaysAgo(1), 40, 'none', 'vertical'), likedByMe: false },
      { ...video('long-older', 'alpha', isoDaysAgo(5), 300), likedByMe: false },
      { ...video('long-ref', 'alpha', isoDaysAgo(2), 400), likedByMe: true },
      { ...video('long-new', 'alpha', isoDaysAgo(1), 100), likedByMe: false },
      video('live', 'alpha', isoDaysAgo(1), 1200, 'completed'),
      video('other-channel', 'beta', isoDaysAgo(1), 9100)
    ]
    const monthlyShare = buildEligibleWatchload(channels, uploads, selected, now).summary.channelRanking
    expect(monthlyShare.find((row) => row.channel.id === 'alpha')?.monthPercent).toBe(9)
    expect(buildPendingEstimates(channels, uploads, selected, now).get('alpha'))
      .toMatchObject({ watchedPercent: 84, seconds: 140 })

    expect(buildPendingEstimates(channels, uploads, shorts, now).get('alpha')?.watchedPercent).toBe(60)
    const all = createContentPreferences('owner')
    expect(buildPendingEstimates(channels, uploads, all, now).get('alpha')?.watchedPercent).toBeNull()
    const unclassified = video('square', 'alpha', isoDaysAgo(1), 100, 'none', 'square')
    expect(buildPendingEstimates(channels, [uploads[0]!, unclassified], all, now).get('alpha')?.watchedPercent)
      .toBeNull()
    expect(buildPendingEstimates(channels, [], selected, now).get('alpha')?.watchedPercent).toBeNull()
  })

  it('keeps missing references and unread votes distinct from a known zero', () => {
    const preferences = updateContentRule(createContentPreferences('owner'), 'beta', 'excluded', true)
    const uploads = [
      { ...video('ref', 'alpha', isoDaysAgo(2), 30, 'none', 'vertical'), likedByMe: true },
      video('unknown-vote', 'alpha', isoDaysAgo(1), 60, 'none', 'vertical')
    ]
    const estimates = buildPendingEstimates(channels, uploads, preferences, now)
    expect(estimates.has('beta')).toBe(false)
    expect(estimates.get('alpha')).toMatchObject({
      watchedPercent: null,
      seconds: null,
      partial: false,
      categories: [
        { seconds: null, ratingsUnavailable: true },
        { seconds: null, ratingsUnavailable: false },
        { seconds: null, ratingsUnavailable: false }
      ]
    })
  })

  it('keeps partial numeric data finite', () => {
    const summary = buildWatchloadSummary(channels, [
      video('valid', 'alpha', isoHoursAgo(1), 60),
      video('nan', 'alpha', isoHoursAgo(1), Number.NaN),
      video('infinite', 'beta', isoHoursAgo(1), Number.POSITIVE_INFINITY),
      video('negative', 'beta', isoHoursAgo(1), -10)
    ], now)

    expect(summary.requiredByWindow.day.seconds).toBe(60)
    expect(summary.requiredByWindow.week.seconds).toBe(60)
    expect(summary.monthSeconds).toBe(60)
    expect(summary.requiredDailySeconds).toBe(2)
    expect(summary.channelBreakdown.every((entry) => Number.isFinite(entry.shareOfMonth))).toBe(true)
  })
})

function video(
  id: string,
  channelId: string,
  publishedAt: string,
  durationSeconds: number,
  liveStatus: PublishedVideo['liveStatus'] = 'none',
  orientation: PublishedVideo['orientation'] = 'horizontal'
): PublishedVideo {
  return {
    id,
    channelId,
    title: id,
    publishedAt,
    durationIso: 'PT1M',
    durationSeconds,
    orientation,
    thumbnailUrl: 'https://example.com/thumb.jpg',
    url: `https://example.com/${id}`,
    liveStatus
  }
}

function isoHoursAgo(hours: number): string {
  return new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString()
}

function isoDaysAgo(days: number): string {
  return isoHoursAgo(days * 24)
}

function isoMillisecondsAgo(milliseconds: number): string {
  return new Date(now.getTime() - milliseconds).toISOString()
}
