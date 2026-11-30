import { computed, nextTick, reactive, ref, watch } from 'vue'

const pageSize = 10

export function useListPagination<T>(getItems: () => T[], rowId: (item: T) => string) {
  const page = ref(1)
  const pageCount = computed(() => Math.ceil(getItems().length / pageSize))
  const offset = computed(() => (page.value - 1) * pageSize)
  const items = computed(() => getItems().slice(offset.value, offset.value + pageSize))

  watch(pageCount, (count) => {
    page.value = Math.max(1, Math.min(page.value, count))
  })

  async function goToPage(number: number, target?: T) {
    page.value = Math.max(1, Math.min(number, pageCount.value))
    await nextTick()
    const item = target ?? items.value[0]
    if (item !== undefined) document.getElementById(rowId(item))?.focus()
  }

  function goToItem(item: T) {
    const index = getItems().indexOf(item)
    if (index >= 0) return goToPage(Math.floor(index / pageSize) + 1, item)
  }

  return reactive({ page, pageCount, offset, items, goToPage, goToItem })
}
