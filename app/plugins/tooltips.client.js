import { defineNuxtPlugin } from '#app'

export default defineNuxtPlugin({
  hooks: {
    async 'app:mounted'() {
      if (!('popover' in HTMLElement.prototype)) await import('@oddbird/popover-polyfill')
      if (!('interestForElement' in HTMLButtonElement.prototype)) await import('interestfor')
    }
  }
})
