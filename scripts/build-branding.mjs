import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createSSRApp, h } from 'vue'
import { parse } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'

const root = new URL('../', import.meta.url)
const file = (path) => new URL(path, root)
const style = await readFile(file('branding/style.css'), 'utf8')
const storageStyle = await readFile(file('app/assets/css/privacy-storage.css'), 'utf8')
const output = file('.cache/branding/')
await mkdir(output, { recursive: true })

// Render the personal-server edition of the same legal pages shown inside the app.
async function legalPage(name) {
  const source = await readFile(file(`app/pages/${name}.vue`), 'utf8')
  const app = createSSRApp({
    template: parse(source).descriptor.template.content,
    data: () => ({ personal: true })
  })
  app.component('NuxtLink', {
    props: ['to'],
    setup: (props, { slots }) => () => h('a', { href: props.to }, slots.default())
  })
  return renderToString(app)
}

const pages = [
  ['home', 'Not Enough Time', await readFile(file('branding/home.html'), 'utf8')],
  ['privacy', 'Aviso de privacidad · Not Enough Time', await legalPage('privacy')],
  ['terms', 'Términos de uso · Not Enough Time', await legalPage('terms')]
]
for (const [name, title, body] of pages) {
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><link rel="icon" href="/icon.png"><style>${style}${name === 'privacy' ? storageStyle : ''}</style></head>
<body>${body}</body></html>`
  await writeFile(new URL(`${name}.html`, output), html)
}
await copyFile(file('branding/worker.mjs'), new URL('worker.mjs', output))
await copyFile(file('public/icon-192.png'), new URL('icon.png', output))
