import { onScopeDispose, shallowReactive } from 'vue'

export function useTimedUndo<T>() {
  const entries = shallowReactive(new Map<string, T>())
  const timers = new Map<string, ReturnType<typeof setTimeout>>()

  function dismiss(id: string) {
    clearTimeout(timers.get(id))
    timers.delete(id)
    entries.delete(id)
  }

  function add(id: string, entry: T) {
    dismiss(id)
    entries.set(id, entry)
    timers.set(id, setTimeout(() => dismiss(id), 10_000))
  }

  function clear() {
    for (const id of timers.keys()) dismiss(id)
  }

  onScopeDispose(clear)
  return { entries, add, dismiss, clear }
}
