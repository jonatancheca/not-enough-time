export const themeStorageKey = 'not-enough-time:theme'
export type ThemePreference = 'system' | 'light' | 'dark'

export function applyTheme(value?: string | null): ThemePreference {
  if (value === 'light' || value === 'dark') {
    document.documentElement.dataset.theme = value
    return value
  }
  delete document.documentElement.dataset.theme
  return 'system'
}
