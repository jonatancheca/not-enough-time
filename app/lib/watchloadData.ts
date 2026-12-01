import type { AccountContentPreferences } from './contentRules'
import type { YouTubeCacheSnapshot } from './youtubeCache'
import { buildPendingEstimates } from './pendingEstimate'
import { buildEligibleWatchload } from './watchload'
import { manualShortMark } from './verticalQueue'
import type { VerticalProgress } from '../../shared/personal'

export function watchloadData(snapshot: YouTubeCacheSnapshot | null | undefined, currentPreferences: AccountContentPreferences | null,
  progress: VerticalProgress | null, hiddenVideoIds: ReadonlySet<string>, discardedVideoIds: ReadonlySet<string>, now = new Date()) {
  if (!snapshot || !currentPreferences) {
    return null
  }

  const eligible = buildEligibleWatchload(
    snapshot.subscriptions,
    snapshot.videos,
    currentPreferences,
    now,
    discardedVideoIds
  )
  const pendingByChannel = buildPendingEstimates(snapshot.subscriptions, eligible.videos, currentPreferences, now, manualShortMark(progress), hiddenVideoIds, discardedVideoIds)
  let watchedSeconds: number | null = null
  let coveredSeconds = 0
  const failedChannels = new Set(snapshot.failedChannelIds)
  let incompleteSync = false
  for (const [channelId, estimate] of pendingByChannel) {
    if (failedChannels.has(channelId) || !snapshot.channelUpdatedAt[channelId]) incompleteSync = true
    if (!snapshot.channelUpdatedAt[channelId] || estimate.watchedSeconds === null || estimate.seconds === null) continue
    watchedSeconds = (watchedSeconds ?? 0) + estimate.watchedSeconds
    coveredSeconds += estimate.watchedSeconds + estimate.seconds
  }

  return {
    accountId: snapshot.accountId,
    generatedAt: snapshot.updatedAt,
    subscriptions: snapshot.subscriptions,
    configuredChannelIds: new Set(Object.keys(currentPreferences.channelRules)),
    videos: eligible.videos.toSorted(
      (left, right) => Date.parse(right.publishedAt) - Date.parse(left.publishedAt)
    ),
    pendingByChannel,
    dailyCapacityEstimate: watchedSeconds === null
      ? null
      : { seconds: watchedSeconds / 30, partial: incompleteSync || coveredSeconds < eligible.summary.requiredByWindow.month.seconds },
    rawVideoCount: snapshot.videos.length,
    summary: eligible.summary
  }
}
