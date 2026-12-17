// @vitest-environment happy-dom

import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import YoutubeConnectionPanel from '../../app/components/YoutubeConnectionPanel.vue'

const baseProps = {
  accountId: null,
  authError: null,
  authStatus: 'disconnected' as const,
  disconnecting: false,
  showHelp: false
}
const global = {
  stubs: {
    NuxtLink: {
      props: ['to'],
      template: '<a :href="to"><slot /></a>'
    }
  }
}

describe('YouTube connection panel', () => {
  it('offers Cloudflare logout only for a personal channel ownership conflict', async () => {
    const wrapper = mount(YoutubeConnectionPanel, { global, props: { ...baseProps, personal: true } })
    const logout = 'a[href="/cdn-cgi/access/logout"]'
    expect(wrapper.find(logout).exists()).toBe(false)

    await wrapper.setProps({ linkConflict: true })
    const alert = wrapper.get('[role="alert"]')
    expect(alert.text()).toContain('ya está vinculado a otro perfil')
    expect(alert.get(logout).text()).toBe('Cambiar cuenta de Cloudflare')
    expect(alert.text()).not.toContain('@')

    await wrapper.setProps({ personal: false })
    expect(wrapper.find(logout).exists()).toBe(false)
    await wrapper.setProps({ personal: true, linkConflict: false, authError: 'Google no concedió el acceso.' })
    expect(wrapper.find(logout).exists()).toBe(false)
  })

  it('requires explicit terms acceptance before connecting', async () => {
    const wrapper = mount(YoutubeConnectionPanel, { global, props: baseProps })

    expect(wrapper.get('button').attributes('disabled')).toBeDefined()

    await wrapper.get('input[type="checkbox"]').setValue(true)

    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('a[href="/privacy/"]').text()).toBe('aviso de privacidad')
    expect(wrapper.get('a[href="/terms/"]').text()).toBe('términos de uso')
  })

  it('explains optional voting and the storage used by each edition', async () => {
    const wrapper = mount(YoutubeConnectionPanel, { global, props: { ...baseProps, personal: true } })

    expect(wrapper.get('h2').text()).toBe('Conexión con YouTube')
    expect(wrapper.text()).toContain('registrar tu voto en YouTube')
    expect(wrapper.text()).toContain('La app guarda tu autorización para mantener la cuenta conectada.')
    expect(wrapper.text()).not.toContain('SQLite')

    await wrapper.setProps({ personal: false })
    expect(wrapper.text()).toContain('token de lectura caduca')
    expect(wrapper.text()).not.toContain('SQLite')
  })

  it('keeps missing public OAuth configuration safe and actionable', () => {
    const wrapper = mount(YoutubeConnectionPanel, {
      global,
      props: {
        ...baseProps,
        authStatus: 'missing_configuration'
      }
    })

    expect(wrapper.text()).toContain('Configuración ausente')
    expect(wrapper.text()).toContain('Falta configurar el Google OAuth Client ID')
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
  })

  it('renders requesting, expired and denied OAuth states', async () => {
    const wrapper = mount(YoutubeConnectionPanel, {
      global,
      props: {
        ...baseProps,
        authStatus: 'requesting'
      }
    })

    expect(wrapper.get('section').attributes('aria-busy')).toBe('true')
    expect(wrapper.get('button').text()).toContain('Solicitando permiso')

    await wrapper.setProps({ authStatus: 'expired' })
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('reauthorize')).toHaveLength(1)

    await wrapper.setProps({ authError: 'El usuario denegó el permiso.', authStatus: 'denied' })
    expect(wrapper.get('[role="alert"]').text()).toBe('El usuario denegó el permiso.')
  })

  it('shows connected identity and emits connection controls', async () => {
    const wrapper = mount(YoutubeConnectionPanel, {
      global,
      props: {
        ...baseProps,
        accountId: 'ci-test-account',
        authStatus: 'connected'
      }
    })

    expect(wrapper.text()).toContain('Cuenta de YouTube conectada')
    expect(wrapper.text()).toContain('ci-test-account')

    const buttons = wrapper.findAll('button')
    await buttons[0]!.trigger('click')
    await buttons[1]!.trigger('click')

    expect(wrapper.emitted('showHelp')).toHaveLength(1)
    expect(wrapper.emitted('disconnect')).toHaveLength(1)
  })
})
