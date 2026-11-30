// @vitest-environment happy-dom

import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import ChannelPendingTime from '../../app/components/ChannelPendingTime.vue'

it('hides a missing reference while keeping a known zero and a ratings error visible', async () => {
  const category = { category: 'short' as const, label: 'Shorts', seconds: null, ratingsUnavailable: false }
  const estimate = { categories: [category], seconds: null, partial: false }
  const wrapper = mount(ChannelPendingTime, { props: { estimate } })

  expect(wrapper.find('details').exists()).toBe(false)

  await wrapper.setProps({ estimate: { ...estimate, seconds: 0 } })
  expect(wrapper.get('summary').text()).toContain('0 min')

  await wrapper.setProps({ estimate: { ...estimate, categories: [{ ...category, ratingsUnavailable: true }] } })
  expect(wrapper.get('summary').text()).toContain('Votos no disponibles')
})
