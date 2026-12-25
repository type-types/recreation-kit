export { PartyRoom } from './room.js'
import { maxPhotoText } from './naming-service.js'

const sessionSeconds = 18 * 3600
const authError = '운영진 비밀번호로 로그인해 주세요.'
const json = (data, status = 200, headers = {}) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store', ...headers }
})
const error = (status, message) => json({ error: message }, status)
const digest = str => crypto.subtle.digest('SHA-256', new TextEncoder().encode(str))
const cookie = (id, age) => ({
  'Set-Cookie': `__Host-party=${id}; HttpOnly; Secure; Path=/; SameSite=Strict; Max-Age=${age}`
})

async function handleApi(request, path, room, sid, password) {
  if (path === '/api/count' && request.method === 'GET') {
    const { count, teamNames } = await room.board()
    return json({ count, teamNames })
  }
  if (path === '/api/board' && request.method === 'GET') return json(await room.board())
  if (path === '/api/theme' && request.method === 'GET') return json(await room.currentTheme())
  if (path === '/api/session' && request.method === 'GET') {
    return json({ admin: Boolean(sid && await room.authorized(sid)) })
  }
  if (request.method !== 'POST') return error(405, '요청 방식을 확인해 주세요.')
  if (path === '/api/logout') {
    if (sid) await room.logout(sid)
    return json({ ok: true }, 200, cookie('', 0))
  }
  const size = Number(request.headers.get('content-length') ?? Infinity)
  if (size > 2048 + (path === '/api/team' ? maxPhotoText : 0)) return error(413, '요청이 너무 큽니다.')
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) {
    return error(415, 'JSON 형식으로 보내 주세요.')
  }
  const data = await request.json().catch(() => null)
  if (!data || typeof data !== 'object' || Array.isArray(data)) return error(400, '입력을 확인해 주세요.')

  if (path === '/api/team') {
    const result = await room.teamEntry(data)
    return result.status ? error(result.status, result.error) : json(result)
  }
  if (path === '/api/login') {
    if (!password) return error(503, '운영진 비밀번호를 설정해 주세요.')
    const client = request.headers.get('cf-connecting-ip') || 'local'
    const [expected, supplied, key] = await Promise.all([
      digest(password), digest(typeof data.password === 'string' ? data.password : ''), digest(password + ':' + client)
    ])
    const result = await room.login(new Uint8Array(key), crypto.subtle.timingSafeEqual(expected, supplied), sessionSeconds)
    if (result.limited) return error(429, '시도 횟수가 많습니다. 1분 후 다시 시도해 주세요.')
    if (!result.id) return error(401, '비밀번호를 확인해 주세요.')
    return json({ ok: true }, 200, cookie(result.id, sessionSeconds))
  }
  if (path === '/api/command') {
    if (!sid) return error(401, authError)
    const result = await room.command(sid, data)
    if (result.status === 401) return error(401, authError)
    return result.status ? error(result.status, result.error) : json({ ok: true, ...result })
  }
  return error(404, '요청을 찾을 수 없습니다.')
}

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url)
    const room = env.ROOM.getByName('recreation')
    const sid = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-party=([\da-f-]{36})(?:;|$)/)?.[1]
    const ws = request.headers.get('upgrade')?.toLowerCase() === 'websocket'
    if ((ws || request.method === 'POST') && request.headers.get('origin') !== origin) {
      return error(403, '행사 사이트에서 다시 시도해 주세요.')
    }
    if (ws) {
      if (!['/ws/live','/ws/presenter','/ws/race','/ws/mic','/ws/board','/ws/theme','/ws/naming'].includes(pathname)) return error(404, '연결 경로를 확인해 주세요.')
      const headers = new Headers(request.headers)
      headers.delete('cookie')
      headers.set('x-party-session', sid || '')
      return room.fetch(new Request(request, { headers }))
    }
    if (pathname.startsWith('/api/')) return handleApi(request, pathname, room, sid, env.ADMIN_PASSWORD)
    if (!['GET', 'HEAD'].includes(request.method)) return error(405, '요청 방식을 확인해 주세요.')

    const page = ['/', '/board', '/board/', '/admin', '/admin/', '/mic', '/mic/', '/join', '/join/', '/index.html'].includes(pathname)
    const asset = /^\/[A-Za-z0-9_.-]+\.(js|css|svg)$/.test(pathname) || ['/three-license.txt', '/qr-license.txt'].includes(pathname)
    const privateFile = ['/laugh.json', '/examples.json'].includes(pathname) || /^\/faces\/\d{2}\.(jpg|png)$/.test(pathname)
    if (!page && !asset && !privateFile) return error(404, '파일을 찾을 수 없습니다.')
    if (privateFile && !(sid && await room.authorized(sid))) return error(401, authError)
    const url = new URL(page ? '/' : pathname, origin)
    const response = await env.ASSETS.fetch(new Request(url, request))
    const copy = new Response(response.body, response)
    if (privateFile || page) copy.headers.set('Cache-Control', 'private, no-store')
    copy.headers.set('X-Content-Type-Options', 'nosniff')
    copy.headers.set('X-Frame-Options', 'DENY')
    copy.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
    copy.headers.set('X-Robots-Tag', 'noindex, nofollow')
    copy.headers.set('Permissions-Policy', 'microphone=(self), camera=()')
    return copy
  }
}
