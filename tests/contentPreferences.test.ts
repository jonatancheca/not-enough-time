import { describe, expect, it } from 'vitest'
import {
  classifyVideoContent,
  createContentPreferences,
  filterEligibleVideos,
  getChannelContentRule,
  matchesChannelRule,
  updateContentRule
} from '../app/lib/contentRules'
import {
  APP_STORAGE_PREFIX,
  clearAllAppLocalData,
  clearContentPreferences,
  contentPreferencesStorageKey,
  loadContentPreferences,
  saveContentPreferences,
  type LocalStorageLike
} from '../app/lib/contentPreferences'
import type { PublishedVideo, YouTubeLiveStatus } from '../app/lib/youtubeTypes'

describe('content rules', () => {
  it('classifies by shape regardless of duration and keeps live broadcasts exclusive', () => {
    expect(classifyVideoContent(video('short', 'alpha', 3600, 'none', 'vertical'))).toBe('short')
    expect(classifyVideoContent(video('long', 'alpha', 10))).toBe('long')
    expect(classifyVideoContent(video('square', 'alpha', 10, 'none', 'square'))).toBeNull()
    expect(classifyVideoContent(video('unknown', 'alpha', 3600, 'none', 'unknown'))).toBeNull()
    expect(classifyVideoContent(video('live-short', 'alpha', 10, 'live'))).toBe('live')
    expect(classifyVideoContent(video('live-long', 'alpha', 7200, 'completed'))).toBe('live')
    expect(classifyVideoContent(video('upcoming', 'alpha', 0, 'upcoming'))).toBe('live')
  })

  it('filters whole channels and categories without changing source videos', () => {
    const source = [
      video('alpha-short', 'alpha', 299, 'none', 'vertical'),
      video('alpha-long', 'alpha', 300),
      video('alpha-live', 'alpha', 120, 'completed'),
      video('beta-long', 'beta', 600)
    ]
    const initial = createContentPreferences('account-a')
    const alphaShorts = updateContentRule(initial, 'alpha', 'short', true)
    const preferences = updateContentRule(alphaShorts, 'beta', 'excluded', true)

    expect(filterEligibleVideos(source, preferences).map(({ id }) => id)).toEqual([
      'alpha-short'
    ])
    expect(source).toHaveLength(4)
    expect(initial.channelRules).toEqual({})
  })

  it('shows recent broadcasts by orientation only when the channel allows both formats', () => {
    const horizontal = video('stream', 'alpha', 60, 'completed', 'horizontal')
    const vertical = video('stream-short', 'alpha', 60, 'live', 'vertical')
    const prefs = createContentPreferences('account')
    const liveOnly = updateContentRule(prefs, 'alpha', 'live', true)
    const rule = liveOnly.channelRules.alpha
    expect(matchesChannelRule(horizontal, rule)).toBe(true)
    expect(matchesChannelRule(vertical, rule)).toBe(true)
    expect(matchesChannelRule(horizontal, rule, 'horizontal')).toBe(false)
    expect(matchesChannelRule(vertical, rule, 'vertical')).toBe(false)
    expect(matchesChannelRule(horizontal, undefined, 'horizontal')).toBe(true)
    expect(matchesChannelRule(horizontal, undefined, 'vertical')).toBe(false)
    expect(matchesChannelRule(vertical, undefined, 'vertical')).toBe(true)

    const withoutLive = updateContentRule(prefs, 'alpha', 'short', true).channelRules.alpha
    expect(matchesChannelRule(horizontal, withoutLive, 'horizontal')).toBe(false)
    expect(matchesChannelRule(vertical, withoutLive, 'vertical')).toBe(false)
  })

  it('includes unclassified uploads in Todos only when the channel allows every type', () => {
    const uploads = [
      video('square', 'alpha', 60, 'none', 'square'),
      video('unknown', 'alpha', 60, 'none', 'unknown'),
      video('other', 'beta', 60, 'none', 'unknown')
    ]
    const prefs = createContentPreferences('account')
    const restricted = updateContentRule(prefs, 'alpha', 'short', true)
    expect(filterEligibleVideos(uploads, restricted)).toEqual([uploads[2]])
    expect(filterEligibleVideos(uploads, updateContentRule(restricted, 'alpha', 'short', false))).toEqual(uploads)
  })

  it('retains category rules while excluding and including a channel', () => {
    const initial = updateContentRule(
      createContentPreferences('account-a'),
      'temporarily-missing-channel',
      'live',
      true
    )
    const excluded = updateContentRule(initial, 'temporarily-missing-channel', 'excluded', true)
    const included = updateContentRule(excluded, 'temporarily-missing-channel', 'excluded', false)

    expect(getChannelContentRule(included, 'temporarily-missing-channel')).toEqual({
      excluded: false,
      selectedCategories: {
        short: false,
        long: false,
        live: true
      }
    })
  })

  it('includes the three named formats when all three are selected', () => {
    const categories = ['short', 'long', 'live'] as const
    const preferences = categories.reduce(
      (current, category) => updateContentRule(current, 'alpha', category, true),
      createContentPreferences('account-a')
    )

    expect(filterEligibleVideos([
      video('short', 'alpha', 299, 'none', 'vertical'),
      video('long', 'alpha', 300),
      video('live', 'alpha', 60, 'live')
    ], preferences)).toHaveLength(3)
    expect(preferences.channelRules.alpha).toBeDefined()
  })
})

describe('content preference persistence', () => {
  it('persists and isolates rules by explicit account ID', () => {
    const storage = new MemoryStorage()
    const accountA = updateContentRule(createContentPreferences('channel-account-a'), 'alpha', 'excluded', true)
    const accountB = updateContentRule(
      createContentPreferences('channel-account-b'),
      'beta',
      'long',
      true
    )

    expect(saveContentPreferences(accountA, storage)).toBe(true)
    expect(saveContentPreferences(accountB, storage)).toBe(true)

    expect(loadContentPreferences('channel-account-a', storage)).toEqual(accountA)
    expect(loadContentPreferences('channel-account-b', storage)).toEqual(accountB)
    expect(loadContentPreferences('channel-account-c', storage)).toEqual(
      createContentPreferences('channel-account-c')
    )
  })

  it('reads existing marks as selections and falls back to all when the last mark is cleared', () => {
    const storage = new MemoryStorage()
    storage.setItem(contentPreferencesStorageKey('owner'), JSON.stringify({
      version: 1, accountId: 'owner', channelRules: { alpha: {
        excluded: false, excludedCategories: { short: true, long: false, live: false }
      } }
    }))
    const prefs = loadContentPreferences('owner', storage)
    const videos = [video('short', 'alpha', 30, 'none', 'vertical'), video('wide', 'alpha', 30)]
    expect(filterEligibleVideos(videos, prefs)).toEqual([videos[0]])
    expect(filterEligibleVideos(videos, updateContentRule(prefs, 'alpha', 'short', false))).toEqual(videos)
  })

  it('merges a legacy playback exclusion into the channel Shorts rule and allows restoring it', () => {
    const storage = new MemoryStorage()
    storage.setItem(contentPreferencesStorageKey('owner'), JSON.stringify({
      version: 1, accountId: 'owner', channelRules: { alpha: {
        excluded: false, hideVerticals: true, excludedCategories: { short: false, long: false, live: true }
      } }
    }))
    const migrated = loadContentPreferences('owner', storage)
    expect(getChannelContentRule(migrated, 'alpha').selectedCategories).toEqual({ short: false, long: false, live: true })
    expect(filterEligibleVideos([video('v', 'alpha', 3600, 'none', 'vertical')], migrated)).toHaveLength(0)
    const restored = updateContentRule(migrated, 'alpha', 'short', true)
    expect(saveContentPreferences(restored, storage)).toBe(true)
    expect(loadContentPreferences('owner', storage)).toEqual(restored)
  })

  it('does not discard rules for channels missing from a later synchronization', () => {
    const storage = new MemoryStorage()
    const preferences = updateContentRule(
      createContentPreferences('account-a'),
      'channel-not-in-current-subscriptions',
      'excluded', true
    )

    saveContentPreferences(preferences, storage)

    expect(loadContentPreferences('account-a', storage).channelRules).toHaveProperty(
      'channel-not-in-current-subscriptions'
    )
  })

  it('falls back safely for corrupt, unsupported or mismatched payloads', () => {
    const storage = new MemoryStorage()
    const key = contentPreferencesStorageKey('account-a')

    storage.setItem(key, '{broken')
    expect(loadContentPreferences('account-a', storage)).toEqual(createContentPreferences('account-a'))

    storage.setItem(key, JSON.stringify({ version: 99, accountId: 'account-a', channelRules: {} }))
    expect(loadContentPreferences('account-a', storage)).toEqual(createContentPreferences('account-a'))

    storage.setItem(key, JSON.stringify({ version: 1, accountId: 'account-b', channelRules: {} }))
    expect(loadContentPreferences('account-a', storage)).toEqual(createContentPreferences('account-a'))
  })

  it('works safely when browser storage is absent or throws', () => {
    const preferences = createContentPreferences('account-a')
    const unavailableStorage = new ThrowingStorage()

    expect(loadContentPreferences('account-a', null)).toEqual(preferences)
    expect(saveContentPreferences(preferences, null)).toBe(false)
    expect(clearAllAppLocalData(null)).toBe(0)
    expect(loadContentPreferences('account-a', unavailableStorage)).toEqual(preferences)
    expect(saveContentPreferences(preferences, unavailableStorage)).toBe(false)
    expect(clearContentPreferences('account-a', null)).toBe(false)
    expect(clearContentPreferences('account-a', unavailableStorage)).toBe(false)
    expect(clearAllAppLocalData(unavailableStorage)).toBe(0)
  })

  it('deletes only preferences linked to the revoked account', () => {
    const storage = new MemoryStorage()
    storage.setItem(contentPreferencesStorageKey('account-a'), '{}')
    storage.setItem(contentPreferencesStorageKey('account-b'), '{}')

    expect(clearContentPreferences('account-a', storage)).toBe(true)
    expect(storage.getItem(contentPreferencesStorageKey('account-a'))).toBeNull()
    expect(storage.getItem(contentPreferencesStorageKey('account-b'))).toBe('{}')
  })

  it('clears only this application namespace without using a global clear', () => {
    const storage = new MemoryStorage()
    storage.setItem(contentPreferencesStorageKey('account-a'), '{}')
    storage.setItem(`${APP_STORAGE_PREFIX}future-cache-key`, 'cached')
    storage.setItem('another-app:preferences', 'keep')

    expect(clearAllAppLocalData(storage)).toBe(2)
    expect(storage.getItem(contentPreferencesStorageKey('account-a'))).toBeNull()
    expect(storage.getItem(`${APP_STORAGE_PREFIX}future-cache-key`)).toBeNull()
    expect(storage.getItem('another-app:preferences')).toBe('keep')
    expect(storage.clearCalls).toBe(0)
  })
})

function video(
  id: string,
  channelId: string,
  durationSeconds: number,
  liveStatus: YouTubeLiveStatus = 'none',
  orientation: PublishedVideo['orientation'] = 'horizontal'
): PublishedVideo {
  return {
    id,
    channelId,
    title: id,
    publishedAt: '2026-09-19T10:00:00.000Z',
    durationIso: 'PT1M',
    durationSeconds,
    orientation,
    thumbnailUrl: `https://example.com/${id}.jpg`,
    url: `https://example.com/${id}`,
    liveStatus
  }
}

class MemoryStorage implements LocalStorageLike {
  readonly values = new Map<string, string>()
  clearCalls = 0

  get length(): number {
    return this.values.size
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }

  clear(): void {
    this.clearCalls += 1
    this.values.clear()
  }
}

class ThrowingStorage implements LocalStorageLike {
  get length(): number {
    throw new Error('Storage unavailable')
  }

  getItem(): string | null {
    throw new Error('Storage unavailable')
  }

  key(): string | null {
    throw new Error('Storage unavailable')
  }

  removeItem(): void {
    throw new Error('Storage unavailable')
  }

  setItem(): void {
    throw new Error('Storage unavailable')
  }
}
