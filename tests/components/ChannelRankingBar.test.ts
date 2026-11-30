// @vitest-environment happy-dom

import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import ChannelRankingBar from '../../app/components/ChannelRankingBar.vue'

it('draws the monthly share and the watched estimate against the same full width', async () => {
  const bar = mount(ChannelRankingBar, { props: { shareOfMonth: 0.2, watchedPercent: 75 } })
  const widths = () => bar.findAll('[style]').map((fill) => (fill.element as HTMLElement).style.width)
  expect(widths()).toEqual(['20%', '75%'])
  expect(bar.attributes('aria-label')).toContain('75 % visto estimado del canal')

  await bar.setProps({ watchedPercent: 0 })
  expect(widths()).toEqual(['20%', '0%'])
  expect(bar.attributes('aria-label')).toContain('0 % visto estimado del canal')

  await bar.setProps({ watchedPercent: null })
  expect(widths()).toEqual(['20%'])
  expect(bar.attributes('aria-label')).toContain('Sin estimación')
})
