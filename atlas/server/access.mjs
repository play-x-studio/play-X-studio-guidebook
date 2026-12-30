import { checkGuideToken, fail, isAuthEnabled, issueGuideToken, membershipSession, masterSlot } from './auth.mjs'

const publicFiles = new Set([
  '/', '/index.html', '/privacy','/privacy.html','/terms','/terms.html','/robots.txt',
  '/landing.css','/landing.js','/fonts/ui.woff2','/favicon.ico','/favicon.svg',
  '/site.webmanifest','/icon-192.png','/icon-512.png',
  '/apple-touch-icon.png','/favicon-16x16.png','/favicon-32x32.png','/og-image.png'
])
const landingImage = /^\/landing\/(?:[0-5]|silk|night|tall|tall-night)\.webp$/
const signIn = /^\/api\/auth\/(?:google|callback|me|logout|register|login)$/
const enrollment = /^\/api\/(?:membership\/(?:apply|cancel|continue)|onboarding\/(?:level|schools|nickname|profile))$/
const guide = new Set(['/guide','/guide/','/guide/index','/guide/index.html'])
const landingPolicy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'"
const guidePolicy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'"

function secure(response, isPublic=false, body=response.body) {
  const h = new Headers(response.headers)
  if (!isPublic) {
    h.set('Cache-Control','private, no-store')
    h.delete('ETag')
    h.delete('Last-Modified')
  }
  if (h.get('Content-Type')?.includes('text/html')) {
    h.set('Content-Security-Policy',isPublic ? landingPolicy : guidePolicy)
    h.set('Referrer-Policy','no-referrer')
    h.set('Permissions-Policy','camera=(), microphone=(), geolocation=()')
    h.set('Cache-Control',isPublic ? 'no-cache' : 'private, no-store')
  }
  if (body !== response.body) {
    h.delete('ETag')
    h.delete('Last-Modified')
    h.delete('Content-Length')
    h.delete('Content-Encoding')
  }
  h.set('X-Content-Type-Options','nosniff')
  return new Response(body,{headers:h,status:response.status,statusText:response.statusText})
}

export async function guard(context, now=Date.now()) {
  const { request, env } = context
  const url = new URL(request.url)
  const path = url.pathname
  const document = guide.has(path)
  const api = path.startsWith('/api/')
  const read = request.method==='GET' || request.method==='HEAD'
  const unavailable = () => fail(503,'unavailable','이용 상태를 확인할 수 없습니다. 다시 시도해 주십시오.')
  try {
    if (read && (publicFiles.has(path) || landingImage.test(path))) {
      const response = await context.next()
      if (request.method==='GET' && response.status===200 && /^\/(privacy|terms)(\.html)?$/.test(path)) {
        const contact = (env.PUBLIC_CONTACT_EMAIL || '').trim().toLowerCase()
        const reserved = (env.MASTER_EMAILS || '').split(',').map(s=>s.trim().toLowerCase())
        if (/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(contact) && !reserved.includes(contact) &&
            isAuthEnabled(env) && !await masterSlot(env,contact)) {
          const html = await response.text()
          return secure(response,true,html.replace(/<!--public-contact-->.*?<!--\/public-contact-->/,
            '<a href="mailto:'+contact+'">'+contact+'</a>'))
        }
      }
      const result = secure(response,true)
      if (path==='/' || path==='/index.html') {
        const endpoints=['/api/auth/me','/api/auth/logout','/api/membership/','/api/onboarding/']
        result.headers.set('Content-Security-Policy',landingPolicy.replace("connect-src 'self'",
          'connect-src '+endpoints.map(p=>url.origin+p).join(' ')).replace("style-src 'self' 'unsafe-inline'","style-src 'self'"))
      }
      return result
    }
    if (signIn.test(path) || enrollment.test(path)) return await context.next()
    if (!isAuthEnabled(env)) return unavailable()
    const session = await membershipSession(request,env,now,!path.startsWith('/api/admin/'))
    if (!session?.ready) {
      if (document && request.method === 'GET') {
        return new Response(null,{status:302,headers:{Location:url.origin+'/', 'Cache-Control':'private, no-store'}})
      }
      return fail(session?403:401,'membership','로그인과 가입 승인 및 첫 설정이 필요합니다.')
    }
    if (api) {
      if (path.startsWith('/api/admin/') && !session.canAdmin) return fail(403,'forbidden','운영자만 이용할 수 있습니다.')
      if (/^\/api\/(?:ask|find)\/?$/.test(path) &&
          !(await checkGuideToken(env,session,request.headers.get('X-PX-Guide'),now))) {
        return fail(403,'guide_required','가이드북을 다시 열어 주십시오.')
      }
      if (context.data && /^\/api\/(?:ask|find)$/.test(path)) context.data.guideVerified = true
      return secure(await context.next())
    }
    if (!read) return fail(405,'method','허용되지 않은 요청입니다.')
    if (document && request.method==='HEAD' && request.headers.has('X-PX-Guide')) {
      // 긴 수업에서도 회원 화면의 기존 서명과 같은 세션인 경우에만 증표를 갱신합니다.
      const proof = request.headers.get('X-PX-Guide')
      if (!await checkGuideToken(env,session,proof,now-86400000)) return fail(403,'expired','가이드북을 다시 열어 주십시오.')
      return new Response(null,{status:204,headers:{'X-PX-Guide':await issueGuideToken(env,session,now),
        'Cache-Control':'private, no-store'}})
    }
    if (!document || request.method==='HEAD') return secure(await context.next())
    const headers = new Headers(request.headers)
    for (const name of ['Range','If-Range','If-Modified-Since','If-None-Match']) headers.delete(name)
    const response = await context.next(new Request(request,{headers}))
    if (response.status !== 200) return secure(response)
    const html = await response.text()
    if (!html.includes('__PX_GUIDE_TOKEN__')) return unavailable()
    return secure(response,false,html.replace('__PX_GUIDE_TOKEN__',await issueGuideToken(env,session,now)))
  } catch {
    return unavailable()
  }
}
