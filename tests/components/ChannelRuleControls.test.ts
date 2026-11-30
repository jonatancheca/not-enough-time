// @vitest-environment happy-dom

import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ChannelRuleControls from '../../app/components/ChannelRuleControls.vue'
import { createChannelContentRule } from '../../app/lib/contentRules'

describe('channel rule controls', () => {
  it('emits channel and category changes independently', async () => {
    const wrapper = mount(ChannelRuleControls, {
      props: {
        channelTitle: 'Canal de prueba',
        rule: createChannelContentRule()
      }
    })

    expect(wrapper.findAll('input')[0]!.element.checked).toBe(true)
    await wrapper.get('[aria-label="Excluir canal Canal de prueba"]').trigger('click')
    await wrapper.get('[aria-label="Ver shorts de Canal de prueba"]').setValue(true)
    await wrapper.setProps({ rule: { excluded: false, selectedCategories: { short: true, long: false, live: false } } })
    await wrapper.get('[aria-label="Ver todos los formatos de Canal de prueba"]').setValue(true)
    expect(wrapper.emitted('ruleChange')).toEqual([['excluded', true], ['short', true], ['all', true]])
  })

  it('disables category controls while whole channel is excluded', () => {
    const wrapper = mount(ChannelRuleControls, {
      props: {
        channelTitle: 'Canal de prueba',
        rule: {
          ...createChannelContentRule(),
          excluded: true
        }
      }
    })

    for (const category of ['todos los formatos', 'shorts', 'vídeos', 'emisiones en directo']) {
      expect(wrapper.get(`[aria-label="Ver ${category} de Canal de prueba"]`).attributes('disabled')).toBeDefined()
    }
  })
})
