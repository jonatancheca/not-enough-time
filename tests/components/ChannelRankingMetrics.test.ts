// @vitest-environment happy-dom

import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import ChannelRankingMetrics from '../../app/components/ChannelRankingMetrics.vue'

it('offers details for a known zero or a ratings error and always shows the published hours', async () => {
  const category = { category: 'short' as const, label: 'Shorts', seconds: null, ratingsUnavailable: false }
  const estimate = { categories: [category], seconds: null, partial: false, watchedPercent: null, watchedSeconds: null }
  const wrapper = mount(ChannelRankingMetrics, { props: { publishedHours: '2,5 h', monthShare: '8 %' } })

  expect(wrapper.text()).toContain('2,5 h')
  expect(wrapper.text()).toContain('8 % del tiempo publicado entre tus canales')
  expect(wrapper.text()).toContain('Sin estimación')
  expect(wrapper.text()).not.toContain('visto estimado del canal')
  expect(wrapper.find('button').exists()).toBe(false)
  await wrapper.setProps({ estimate })
  expect(wrapper.find('button').exists()).toBe(false)

  await wrapper.setProps({ estimate: { ...estimate, seconds: 0, watchedPercent: 100 } })
  expect(wrapper.text()).toContain('100 % visto estimado del canal')
  const button = wrapper.get('button')
  expect(button.attributes('aria-expanded')).toBe('false')
  await button.trigger('click')
  const panel = wrapper.get(`[id="${button.attributes('aria-controls')}"]`)
  expect(panel.attributes('hidden')).toBeUndefined()
  expect(panel.text()).toContain('0 min')

  await wrapper.setProps({ estimate: { ...estimate, categories: [{ ...category, ratingsUnavailable: true }] } })
  expect(panel.text()).toContain('Votos no disponibles. Pulsa Actualizar para reintentar.')
  await button.trigger('click')
  expect(panel.attributes('hidden')).toBeDefined()
})
