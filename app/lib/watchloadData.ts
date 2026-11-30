import type { AccountContentPreferences } from './contentRules'
import type { YouTubeCacheSnapshot } from './youtubeCache'
import { buildPendingEstimates } from './pendingEstimate'
import { buildEligibleWatchload } from './watchload'
import { manualShortMark } from './verticalQueue'
import type { VerticalProgress } from '../../shared/personal'

export function watchloadData(snapshot: YouTubeCacheSnapshot | null | undefined, currentPreferences: AccountContentPreferences | null,
  progress: VerticalProgress | null, hiddenVideoIds: ReadonlySet<string>) {
  if (!snapshot || !currentPreferences) {
    return null
  }

  const now = new Date()
  const eligible = buildEligibleWatchload(
    snapshot.subscriptions,
    snapshot.videos,
    currentPreferences,
    now
  )

  return {
    accountId: snapshot.accountId,
    generatedAt: snapshot.updatedAt,
    subscriptions: snapshot.subscriptions,
    configuredChannelIds: new Set(Object.keys(currentPreferences.channelRules)),
    videos: eligible.videos.toSorted(
      (left, right) => Date.parse(right.publishedAt) - Date.parse(left.publishedAt)
    ),
    pendingByChannel: buildPendingEstimates(snapshot.subscriptions, eligible.videos, currentPreferences, now, manualShortMark(progress), hiddenVideoIds),
    rawVideoCount: snapshot.videos.length,
    summary: eligible.summary
  }
}
