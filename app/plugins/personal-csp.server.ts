export default defineNuxtPlugin((app) => {
  const context = app.ssrContext
  const nonce = context?.event.context.scriptNonce
  if (!context || !nonce) return
  context.head.use({
    key: 'personal-script-nonce',
    hooks: {
      'tags:resolve': ({ tags }) => {
        for (const tag of tags) {
          if (tag.tag === 'script' && !tag.props.src) tag.props.nonce = nonce
        }
      }
    }
  })
})
