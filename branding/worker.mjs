import home from './home.html'
import privacy from './privacy.html'
import terms from './terms.html'
import icon from './icon.png'

const documents = new Map([['/', home], ['/privacy/', privacy], ['/terms/', terms]])

export default {
  fetch(request) {
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }
    const url = new URL(request.url)
    if (url.pathname !== '/' && documents.has(url.pathname + '/')) {
      url.pathname += '/'
      return Response.redirect(url, 308)
    }
    const isIcon = url.pathname === '/icon.png'
    const content = isIcon ? icon : documents.get(url.pathname)
    if (content === undefined) return new Response(null, { status: 404 })
    return new Response(request.method === 'HEAD' ? null : content, {
      headers: {
        'Content-Type': isIcon ? 'image/png' : 'text/html; charset=utf-8',
        'Content-Security-Policy': 'default-src \'none\'; style-src \'unsafe-inline\'; img-src \'self\'; base-uri \'none\'; frame-ancestors \'none\'',
        'X-Content-Type-Options': 'nosniff'
      }
    })
  }
}
