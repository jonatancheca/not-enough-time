import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import {
  clearAllAppLocalData,
  clearContentPreferences,
  contentPreferencesStorageKey,
  loadContentPreferences,
  saveContentPreferences
} from '~/lib/contentPreferences'
import {
  createChannelContentRule,
  createContentPreferences,
  getChannelContentRule,
  updateContentRule,
  undoNewChannelExclusion,
  type AccountContentPreferences,
  type ChannelContentRule,
  type ChannelRuleField
} from '~/lib/contentRules'
import { hiddenReason, hiddenVideoPrefix, readHiddenVideos, restoreDiscard, storeHiddenVideo } from '~/lib/hiddenVideos'
import type { HiddenReason } from '~/lib/videoCatalog'
import { rankingOrderKey, readRankingByName, writeRankingByName } from '~/lib/rankingOrder'
import { createYouTubeApiClient } from '~/lib/youtubeApi'
import { createIndexedDbYouTubeCache } from '~/lib/youtubeCache'
import { createYouTubeSnapshotLoader, loadYouTubeAccountId } from '~/lib/youtubeLoader'
import { createMockYouTubeClient, setMockVideoLike } from '~/lib/youtubeMock'
import {
  createYouTubeSyncManager,
  normalizeYouTubeSyncError,
  type YouTubeSyncError,
  type YouTubeSyncManager,
  type YouTubeSyncState
} from '~/lib/youtubeSync'
import { clearVerticalProgress, readVerticalProgress, verticalProgressKey, writeVerticalProgress } from '~/lib/verticalProgress'
import { watchloadData } from '~/lib/watchloadData'
import { clearPositions, readPositions, writePosition } from '~/lib/playbackPositions'
import type { PersonalSettings, ShortPublication } from '../../shared/personal'
import { resetToLikedShort, type VerticalProgress } from '~/lib/verticalQueue'
import { clearDailyCapacityMinutes, dailyCapacityStorageKey, loadDailyCapacityMinutes, saveDailyCapacityMinutes } from '~/lib/viewingCapacity'

export const MOCK_YOUTUBE_ACCOUNT_ID = 'mock-youtube-account'

export type YouTubeWatchloadData = NonNullable<ReturnType<typeof watchloadData>>

export function useYoutubeWatchload(preferCache = false, catalogOnly = false) {
  const config = useRuntimeConfig()
  if (isExplicitTrue(config.public.personalServer)) return usePersonalWatchload(catalogOnly)
  const auth = useYoutubeAuth()
  const mockMode = import.meta.dev && isExplicitTrue(config.public.useYoutubeMock)
  const accountId = ref<string | null>(null)
  const syncState = ref<YouTubeSyncState | null>(null)
  const identityLoading = ref(false)
  const mounted = ref(false)
  const identityError = ref<YouTubeSyncError | null>(null)
  const rankingByName = ref(false)
  const capacityMinutes = ref<number | null>(null)
  const hiddenVideoIds = shallowRef(new Set<string>())
  const discardedVideoIds = computed(() => {
    const owner = accountId.value
    return new Set(owner ? [...hiddenVideoIds.value].filter((id) => hiddenReason(owner, id) === 'discard') : [])
  })
  const verticalProgress = shallowRef<VerticalProgress | null>(null)
  const preferences = ref<AccountContentPreferences | null>(null)
  const cache = import.meta.client ? createIndexedDbYouTubeCache() : null
  let syncManager: YouTubeSyncManager | null = null
  let unsubscribeSync: (() => void) | null = null
  let stopAuthWatch: (() => void) | null = null
  let sessionVersion = 0

  const client = () => mockMode
    ? createMockYouTubeClient(new Date())
    : createYouTubeApiClient({ getAccessToken: auth.getAccessToken })

  const data = computed(() => watchloadData(syncState.value?.snapshot, preferences.value, verticalProgress.value, hiddenVideoIds.value, discardedVideoIds.value))

  const error = computed(() => identityError.value ?? syncState.value?.error ?? null)
  const refreshing = computed(() => syncState.value?.refreshing ?? false)
  const failedChannelIds = computed(() => syncState.value?.snapshot?.failedChannelIds ?? [])

  const startupState = computed(() => {
    if (!mounted.value) return 'loading'
    if (syncState.value?.snapshot || (!mockMode && auth.status.value !== 'connected')) return 'ready'
    if (error.value && !identityLoading.value && !refreshing.value) return 'error'
    return 'loading'
  })

  function ensureSyncManager(): YouTubeSyncManager {
    if (!cache) {
      throw new Error('La sincronización de YouTube requiere un navegador.')
    }

    syncManager ??= createYouTubeSyncManager({
      store: cache,
      load: createYouTubeSnapshotLoader({ getClient: client })
    })
    return syncManager
  }

  async function openSession() {
    const version = ++sessionVersion
    identityLoading.value = true
    identityError.value = null

    try {
      const nextAccountId = mockMode
        ? MOCK_YOUTUBE_ACCOUNT_ID
        : await loadYouTubeAccountId(client())

      if (version !== sessionVersion) {
        return
      }

      accountId.value = nextAccountId
      capacityMinutes.value = loadDailyCapacityMinutes(nextAccountId)
      rankingByName.value = readRankingByName(nextAccountId)
      hiddenVideoIds.value = readHiddenVideos(nextAccountId)
      verticalProgress.value = readVerticalProgress(nextAccountId)
      preferences.value = loadContentPreferences(nextAccountId)
      unsubscribeSync?.()
      const manager = ensureSyncManager()
      unsubscribeSync = manager.subscribe(nextAccountId, handleSyncState)
      await manager.open(nextAccountId, preferCache)
    } catch (error) {
      if (version !== sessionVersion) {
        return
      }

      const normalized = normalizeYouTubeSyncError(error)
      identityError.value = normalized
      reportAuthorizationFailure(normalized)
    } finally {
      if (version === sessionVersion) {
        identityLoading.value = false
      }
    }
  }

  function handleSyncState(nextState: YouTubeSyncState) {
    syncState.value = nextState

    if (nextState.error) {
      reportAuthorizationFailure(nextState.error)
    }
  }

  function reportAuthorizationFailure(error: YouTubeSyncError) {
    const kinds = new Set([
      error.kind,
      ...error.channelErrors.map((channelError) => channelError.kind)
    ])

    if (kinds.has('token_expired')) {
      auth.reportExpired()
    } else if (kinds.has('permission_revoked')) {
      void clearApiCache(accountId.value)
      clearAccountLocalData(accountId.value)
      auth.reportRevoked()
    }
  }

  function resetSession() {
    sessionVersion += 1
    unsubscribeSync?.()
    unsubscribeSync = null
    accountId.value = null
    rankingByName.value = false
    capacityMinutes.value = null
    syncState.value = null
    identityLoading.value = false
    identityError.value = null
    hiddenVideoIds.value = new Set()
    verticalProgress.value = null
    preferences.value = null
  }

  async function refresh() {
    if (!accountId.value) {
      if (mockMode || auth.status.value === 'connected') {
        await openSession()
      }

      return
    }

    identityError.value = null
    await ensureSyncManager().refresh(accountId.value)
  }

  async function clearApiCache(targetAccountId = accountId.value) {
    if (!targetAccountId || !syncManager) {
      return
    }

    await syncManager.disconnect(targetAccountId)
  }

  function clearAccountLocalData(targetAccountId = accountId.value) {
    if (!targetAccountId) {
      return
    }

    for (const id of readHiddenVideos(targetAccountId)) storeHiddenVideo(targetAccountId, id, false)
    clearVerticalProgress(targetAccountId)
    clearPositions(targetAccountId)
    clearContentPreferences(targetAccountId)
    clearDailyCapacityMinutes(targetAccountId)
    writeRankingByName(targetAccountId, false)
  }

  async function disconnectAccount() {
    if (mockMode) {
      return
    }

    const connectedAccountId = accountId.value
    await auth.revoke()

    if (auth.status.value === 'revoked') {
      await clearApiCache(connectedAccountId)
      clearAccountLocalData(connectedAccountId)
      resetSession()
      clearNuxtData((key) => key.startsWith('youtube-api:'))
    }
  }

  async function clearAllLocalData() {
    const connectedAccountId = accountId.value
    clearAllAppLocalData()
    capacityMinutes.value = null
    preferences.value = connectedAccountId
      ? createContentPreferences(connectedAccountId)
      : null
    await clearApiCache(connectedAccountId)

    if (!mockMode) {
      await auth.revoke()

      if (auth.status.value !== 'revoked') {
        auth.disconnect()
      }
    }

    resetSession()
    clearNuxtData((key) => key.startsWith('youtube-api:'))

    if (mockMode) {
      await openSession()
    }
  }

  function channelRule(channelId: string): ChannelContentRule {
    return preferences.value
      ? getChannelContentRule(preferences.value, channelId)
      : createChannelContentRule()
  }

  function updateRule(channelId: string, field: ChannelRuleField, value: boolean) {
    let wasNew = false
    updatePreferences((current) => {
      wasNew = !current.channelRules[channelId]
      return updateContentRule(current, channelId, field, value)
    })
    return wasNew
  }

  function restoreNewChannel(channelId: string) {
    updatePreferences((current) => {
      const rule = undoNewChannelExclusion(current.channelRules[channelId])
      if (rule) current.channelRules[channelId] = rule
      else Reflect.deleteProperty(current.channelRules, channelId)
      return current
    })
  }

  function updatePreferences(update: (current: AccountContentPreferences) => AccountContentPreferences) {
    const owner = accountId.value
    if (!owner) throw new Error('Conecta la cuenta para guardar el cambio.')
    const next = update(loadContentPreferences(owner))
    if (!saveContentPreferences(next)) throw new Error('No se ha podido guardar la preferencia del canal.')
    preferences.value = next
  }

  function syncPreferences(event: StorageEvent) {
    const owner = accountId.value
    if (owner && (event.key === null || event.key === dailyCapacityStorageKey(owner))) {
      capacityMinutes.value = loadDailyCapacityMinutes(owner)
    }
    if (owner && (event.key === null || event.key === verticalProgressKey(owner))) {
      verticalProgress.value = readVerticalProgress(owner)
    }
    if (owner && (event.key === null || event.key === rankingOrderKey(owner))) {
      rankingByName.value = readRankingByName(owner)
    }
    if (owner && (event.key === null || event.key.startsWith(hiddenVideoPrefix(owner)))) {
      hiddenVideoIds.value = readHiddenVideos(owner)
    }
    if (owner && (event.key === null || event.key === contentPreferencesStorageKey(owner))) {
      preferences.value = loadContentPreferences(owner)
    }
  }

  onMounted(() => {
    mounted.value = true
    window.addEventListener('storage', syncPreferences)
    if (mockMode) {
      void openSession()
      return
    }

    stopAuthWatch = watch(
      auth.status,
      (status) => {
        if (status === 'connected') {
          void openSession()
        } else if (!['requesting', 'expired'].includes(status)) {
          resetSession()
        }
      },
      { immediate: true }
    )
  })

  onScopeDispose(() => {
    if (import.meta.client) window.removeEventListener('storage', syncPreferences)
    sessionVersion += 1
    stopAuthWatch?.()
    unsubscribeSync?.()
    cache?.close()
  })

  return {
    personal: false,
    accessEmail: computed(() => undefined),
    readPositions: async () => accountId.value ? readPositions(accountId.value) : {},
    writePosition: async (id: string, seconds: number) => {
      if (accountId.value) writePosition(accountId.value, id, seconds)
    },
    invalidateCatalogLists: undefined,
    catalogPage: undefined,
    podcastPlaylist: client().podcastPlaylist,
    startupState,
    profile: ref<PersonalSettings | null>(null),
    requestVoteToken: undefined,
    voteClientId: computed(() => String(config.public.googleClientId)),
    rankingByName,
    setRankingByName(byName: boolean) {
      const owner = accountId.value
      if (!owner) throw new Error('Conecta la cuenta para guardar el orden.')
      rankingByName.value = byName
      if (!writeRankingByName(owner, byName)) throw new Error('No se pudo guardar el orden en este navegador.')
    },
    capacityMinutes,
    saveMinutes(minutes: number | null) {
      if (!accountId.value || !saveDailyCapacityMinutes(accountId.value, minutes)) throw new Error('No se pudo guardar la capacidad diaria.')
      capacityMinutes.value = minutes
    },
    saveProgress: async (progress: VerticalProgress, _interactive = false) => {
      if (!accountId.value || !writeVerticalProgress(accountId.value, progress)) throw new Error('No se pudo guardar la posición.')
    },
    async resetProgress(reference: ShortPublication) {
      const progress = resetToLikedShort(reference)
      if (!accountId.value || !writeVerticalProgress(accountId.value, progress, 'reset')) throw new Error('No se pudo restablecer la fecha.')
      verticalProgress.value = progress
      return progress
    },
    accountId: computed(() => accountId.value),
    auth,
    channelRule,
    clearAllLocalData,
    data,
    disconnectAccount,
    error,
    failedChannelIds,
    identityLoading: computed(() => identityLoading.value),
    mockMode,
    setCachedVideoLike: async (id: string, videoId: string, likedAt: string | null, restore = false) => {
      if (mockMode) setMockVideoLike(videoId, likedAt)
      await cache?.setVideoLike(id, videoId, likedAt)
      if (likedAt && restore) {
        restoreDiscard(id, videoId, null)
        if (accountId.value === id) hiddenVideoIds.value = readHiddenVideos(id)
      }
    },
    refresh,
    refreshing,
    syncState: computed(() => syncState.value),
    restoreNewChannel, updateRule,
    hiddenVideoIds,
    async setVideoHidden(id: string, hidden: boolean, playlist = false) {
      const owner = accountId.value
      if (!owner) throw new Error('Conecta la cuenta para guardar el cambio.')
      const previous = storeHiddenVideo(owner, id, hidden, playlist)
      hiddenVideoIds.value = readHiddenVideos(owner)
      return previous
    },
    async undoVideoDiscard(id: string, previous: HiddenReason | null) {
      const owner = accountId.value
      if (!owner) throw new Error('Conecta la cuenta para guardar el cambio.')
      restoreDiscard(owner, id, previous)
      hiddenVideoIds.value = readHiddenVideos(owner)
    }
  }
}

function isExplicitTrue(value: unknown): boolean {
  return value === true || value === 'true' || value === '1'
}
