export interface SubscribedChannel {
  id: string
  title: string
  avatarUrl: string
  url: string
}

export interface PublishedVideo {
  id: string
  channelId: string
  title: string
  publishedAt: string
  durationIso: string
  durationSeconds: number
  thumbnailUrl: string
  url: string
  orientation?: 'vertical' | 'horizontal' | 'square' | 'unknown'
  /** Older snapshots only distinguished confirmed verticals. */
  isVertical?: boolean
  likedByMe?: boolean
  /** A null value records a confirmed absence of a vote. Older snapshots omit this field. */
  verticalLikedAt?: string | null
  liveStatus: YouTubeLiveStatus
  scheduledStartTime?: string
  actualStartTime?: string
  actualEndTime?: string
}

export type YouTubeLiveStatus = 'none' | 'upcoming' | 'live' | 'completed' | 'broadcast'

export interface YouTubeUploadReference {
  id: string
  channelId: string
  publishedAt: string
}

export interface VerticalLike {
  id: string
  likedAt: string
  /** A vote just sent from the player, awaiting YouTube's playlist timestamp. */
  provisional?: true
}

export interface YouTubeRequestOptions {
  signal?: AbortSignal
}

export interface YouTubeClient {
  getMyChannelId(options?: YouTubeRequestOptions): Promise<string>
  listMySubscriptions(options?: YouTubeRequestOptions): Promise<SubscribedChannel[]>
  listRecentUploads(
    channelIds: string[],
    publishedAfter: string,
    options?: YouTubeRequestOptions
  ): Promise<YouTubeUploadReference[]>
  getVideoLikes(videoIds: string[], options?: YouTubeRequestOptions): Promise<Map<string, boolean>>
  listVerticalLikes(videoIds: string[], options?: YouTubeRequestOptions): Promise<VerticalLike[]>
  listVideoDetails(videoIds: string[], options?: YouTubeRequestOptions): Promise<PublishedVideo[]>
}

export interface ChannelBreakdown {
  channel: SubscribedChannel
  daySeconds: number
  weekSeconds: number
  monthSeconds: number
  videoCount: number
  monthPercent: number
  shareOfMonth: number
  latestVideo?: PublishedVideo
}

export interface WatchloadSummary {
  daySeconds: number
  weekSeconds: number
  monthSeconds: number
  requiredDailySeconds: number
  videoCount: number
  channelRanking: ChannelBreakdown[]
  channelBreakdown: ChannelBreakdown[]
}
