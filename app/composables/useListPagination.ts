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

  async function goToPage(number: number) {
    page.value = Math.max(1, Math.min(number, pageCount.value))
    await nextTick()
    const first = items.value[0]
    if (first !== undefined) document.getElementById(rowId(first))?.focus()
  }

  return reactive({ page, pageCount, offset, items, goToPage })
}
