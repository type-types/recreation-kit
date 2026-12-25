import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { unstable_dev } from 'wrangler'
import { setTimeout as sleep } from 'node:timers/promises'
import { once } from 'node:events'
import WebSocket from 'ws'

test('운영진, 진행 화면 및 세 대의 마이크', { timeout: 32000 }, async t => {
  const local = file => fileURLToPath(new URL(file, import.meta.url))
  const password = crypto.randomUUID()
  const worker = await unstable_dev(local('worker.js'), {
    config: local('wrangler.jsonc'), local: true, persist: false, port: 0, inspect: false, logLevel: 'error',
    vars: { ADMIN_PASSWORD: password },
    experimental: { watch: false, disableDevRegistry: true, disableExperimentalWarning: true }
  })
  const origin = 'http://' + worker.address + ':' + worker.port
  const devices = []
  t.after(async () => {
    for (const device of devices) {
      clearInterval(device.timer)
      device.terminate()
    }
    await worker.stop()
  })

  function get(path, cookie = '') {
    return fetch(origin + path, { headers: { cookie } })
  }
  function post(path, body, cookie = '', from = origin) {
    return fetch(origin + '/api/' + path, {
      method: 'POST', headers: { origin: from, cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  }
  async function open(path, cookie = '') {
    const socket = new WebSocket(origin.replace('http', 'ws') + '/ws/' + path, { origin, headers: { cookie } })
    socket.ended = once(socket, 'close')
    socket.updates = 0
    socket.on('message', packet => { socket.state = JSON.parse(packet); socket.updates++ })
    await once(socket, 'open')
    return socket
  }
  async function until(condition, label, ms = 2200) {
    const stopAt = Date.now() + ms
    while (!condition() && Date.now() < stopAt) await sleep(25)
    assert.ok(condition(), label)
  }
  async function expectClosed(socket, code) {
    await until(() => socket.readyState >= WebSocket.CLOSING, '서버의 종료 신호 ' + code)
    // Wrangler 로컬 프록시의 TCP 종료를 기다리지 않고 서버에서 받은 종료 코드를 확인합니다.
    if (socket.readyState === WebSocket.CLOSING) socket.terminate()
    assert.equal((await socket.ended)[0], code)
  }
  async function refused(token, code) {
    const socket = await open('mic')
    socket.send(JSON.stringify({ token }))
    await expectClosed(socket, code)
  }

  for (const path of ['/', '/admin', '/board', '/mic', '/race.js']) assert.equal((await get(path)).status, 200, path)
  const quizAssets = ['/laugh.json', '/examples.json', '/faces/01.jpg', '/faces/16.png']
  for (const path of quizAssets) assert.equal((await get(path)).status, 401, path)
  for (const path of ['/.dev.vars','/wrangler.jsonc','/private.txt','/audio.mp3','/team.jpg']) {
    assert.equal((await get(path)).status, 404, path)
  }
  assert.equal((await post('login', { password }, '', 'https://invalid.example')).status, 403)
  assert.equal((await post('login', { password: 'invalid' })).status, 401)
  assert.equal((await post('command', { type: 'resetScores' })).status, 401)
  const login = await post('login', { password })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const flags = login.headers.get('set-cookie').split(';').slice(1).join(';')
  assert.match(flags, /Secure/)
  assert.match(flags, /HttpOnly/)
  assert.match(flags, /SameSite=Strict/)
  assert.deepEqual(await (await get('/api/session', cookie)).json(), { admin: true })
  for (const path of quizAssets) {
    const asset = await get(path, cookie)
    assert.equal(asset.status, 200, path)
    assert.match(asset.headers.get('cache-control'), /no-store/)
    await asset.arrayBuffer()
  }
  const cmd = async (type, data, status = 200, sid = cookie) => {
    const r = await post('command', { type, ...data }, sid)
    const result = await r.json()
    assert.equal(r.status, status, type + ' ' + result.error)
    return result
  }
  const board = async () => (await get('/api/board')).json()
  const currentTheme = async () => (await get('/api/theme')).json()
  await cmd('setTheme', { theme: 'stadium' })
  const screen = await open('theme')
  const mobile = await open('theme', cookie)
  devices.push(screen, mobile)
  await until(() => screen.state && mobile.state, '테마 최초 수신')
  assert.deepEqual(screen.state, { theme: 'stadium' })
  assert.deepEqual(mobile.state, screen.state)
  await cmd('setTheme', { theme: 'packet' }, 401, '')
  for (const theme of [undefined, null, '', 'PACKET', 'packet ', ['winter'], {}, 1, 'invalid', 'gala', 'fireworks']) {
    await cmd('setTheme', { theme }, 400)
  }
  assert.deepEqual(await currentTheme(), { theme: 'stadium' })
  const forged = await open('theme')
  devices.push(forged)
  forged.send(JSON.stringify({ type: 'setTheme', theme: 'packet' }))
  await expectClosed(forged, 1008)
  assert.deepEqual(await currentTheme(), { theme: 'stadium' })
  for (const path of ['live', 'race']) {
    const denied = await open(path)
    await expectClosed(denied, 4003)
    assert.equal(denied.state, undefined)
  }
  await cmd('resetRace')
  await cmd('count', { count: 3 })
  await cmd('resetScores')
  await cmd('rotate')
  let teamNames = ['','','']
  await cmd('teamNames', { teamNames })
  const other = (await post('login', { password })).headers.get('set-cookie').split(';')[0]
  const host = await open('race', cookie)
  const judge = await open('live', cookie)
  const second = await open('live', other)
  devices.push(host, judge, second)
  await until(() => host.state && judge.state && second.state, '최초 연결')
  assert.deepEqual(judge.state, { count: 3, teamNames, live: false, scores: [0,0,0], published: [0,0,0], undo: null })
  assert.deepEqual(Object.keys(host.state).sort(), ['count','race','teamNames','tokens'])
  assert.equal(host.state.tokens.length, 3)
  const audience = await open('board')
  devices.push(audience)
  await until(() => audience.state, '공개 현황판 연결')
  assert.deepEqual(audience.state, { count: 3, teamNames, live: false, scores: [0,0,0] })
  await cmd('teamNames', { teamNames: ['패킷','라우터','스위치'] }, 401, '')
  for (const invalid of [
    null, 'A', ['A','B'], ['A','B','C','D'], ['A',1,''], ['A','ABCDEFGHIJK',''],
    ['같은 이름','같은이름',''], ['TCP','Ｔｃｐ',''], ['2팀','',''], ['','01 팀',''],
    ['<a>','',''], ['\u202eX','',''], ['\u200b','',''], ['X\u0000Y','','']
  ]) await cmd('teamNames', { teamNames: invalid }, 400)
  assert.deepEqual(await (await get('/api/count')).json(), { count: 3, teamNames })
  await cmd('setLive', { live: true }, 401, '')
  await cmd('setLive', { live: 'true' }, 400)
  await cmd('score', { index: 0, delta: -1 }, 409)
  await cmd('score', { index: 1, delta: -5 }, 400)
  await cmd('score', { index: 1, delta: 20 }, 400)
  await cmd('score', { index: -1, delta: 1 }, 400)
  await cmd('start', {}, 409)
  await Promise.all(Array.from({length: 12}, () => cmd('score', { index: 1, delta: 1 })))
  await until(() => judge.state.scores[1] === 12 && second.state.scores[1] === 12, '동시 점수 반영')
  teamNames = ['패킷 교환', '0123456789', '']
  assert.deepEqual(await cmd('teamNames', {
    teamNames: ['  패킷   교환 '.normalize('NFD'), '0123456789', '3팀']
  }), { ok: true, teamNames })
  await until(() => [judge, second, host].every(device => device.state.teamNames[0] === teamNames[0]), '팀명 전송')
  assert.deepEqual(await (await get('/api/count')).json(), { count: 3, teamNames })
  assert.deepEqual(host.state.teamNames, teamNames)
  const counts = () => [host, judge, second, audience].map(device => device.updates)
  const beforeTheme = counts()
  assert.deepEqual(await cmd('setTheme', { theme: 'packet' }), { ok: true, theme: 'packet' })
  await until(() => screen.state.theme === 'packet' && mobile.state.theme === 'packet', '전체 화면에 테마 전달')
  await cmd('setTheme', { theme: 'packet' })
  assert.deepEqual(await currentTheme(), { theme: 'packet' })
  assert.deepEqual(screen.state, { theme: 'packet' })
  assert.deepEqual(mobile.state, screen.state)
  assert.deepEqual(counts(), beforeTheme)
  assert.equal(audience.updates, 1, '수동 공개 중 팀명 변경으로 채점 내역을 공개하지 않음')
  assert.deepEqual(await board(), { count: 3, teamNames, live: false, scores: [0,0,0] })
  assert.deepEqual(judge.state.undo, { index: 1, delta: 1 })
  assert.equal(second.state.undo, null)
  await cmd('undo', {}, 409, other)
  await cmd('score', { index: 2, delta: 1 }, 200, other)
  await cmd('undo')
  await until(() => judge.state.scores[1] === 11 && second.state.scores[2] === 1, '본인 점수만 취소')
  assert.equal(judge.state.undo, null)
  assert.deepEqual(second.state.undo, { index: 2, delta: 1 })
  await cmd('undo', {}, 409)
  assert.deepEqual(await cmd('publish'), { ok: true, count: 3, teamNames, live: false, scores: [0,11,1], previous: [0,0,0] })
  assert.deepEqual(await board(), { count: 3, teamNames, live: false, scores: [0,11,1] })
  assert.deepEqual((await cmd('publish')).previous, [0,11,1])
  await cmd('undo', {}, 200, other)
  await cmd('score', {index:1, delta:1})
  assert.deepEqual(await board(), { count: 3, teamNames, live: false, scores: [0,11,1] })
  await cmd('count', { count: 4 })
  await until(() => judge.state.count === 4, '4팀')
  assert.deepEqual(judge.state, { count: 4, teamNames: [...teamNames, ''], live: false, scores: [0,12,0,0], published: [0,11,1,0], undo: null })
  await cmd('score', { index: 3, delta: 1 })
  await cmd('teamNames', { teamNames: [...teamNames.slice(0, 2), '삭제 예정', '네 번째'] })
  await cmd('count', { count: 2 })
  assert.deepEqual((await board()).teamNames, teamNames.slice(0, 2))
  await cmd('count', { count: 3 })
  await until(() => host.state.count === 3 && judge.state.count === 3, '3팀')
  assert.deepEqual(judge.state.scores, [0,12,0])
  assert.deepEqual(await board(), { count: 3, teamNames, live: false, scores: [0,11,0] })
  assert.deepEqual(Object.keys(host.state).sort(), ['count','race','teamNames','tokens'])
  assert.equal(audience.updates, 1, '수동 채점은 소켓으로 전송하지 않음')
  assert.deepEqual(await currentTheme(), { theme: 'packet' })
  assert.equal(screen.updates, 2, '같은 테마 재선택 및 채점과 팀 수 변경 시 추가 전송 없음')
  assert.equal(mobile.updates, 2)
  assert.deepEqual(await cmd('setLive', { live: true }), {
    ok: true, count: 3, teamNames, live: true, scores: [0,12,0], previous: [0,11,0]
  })
  await until(() => audience.state.live && judge.state.live, '실시간 전환')
  const liveUpdates = audience.updates
  await cmd('setTheme', { theme: 'winter' }, 200, other)
  await until(() => screen.state.theme === 'winter' && mobile.state.theme === 'winter', '다른 운영진 변경')
  assert.equal(audience.updates, liveUpdates)
  assert.deepEqual(audience.state, { count: 3, teamNames, live: true, scores: [0,12,0] })
  teamNames = ['패킷', '라우터', '스위치']
  await cmd('teamNames', { teamNames })
  await until(() => audience.state.teamNames[2] === '스위치', '점수 변경 없이 실시간 팀명 갱신')
  assert.deepEqual(audience.state, { count: 3, teamNames, live: true, scores: [0,12,0] })
  assert.deepEqual(await board(), audience.state)
  for (const delta of [5,10,-1,1]) {
    await cmd('score', { index: 1, delta })
    await until(() => audience.state.scores[1] === 12 + delta && judge.state.undo?.delta === delta, '실시간 채점')
    assert.deepEqual(judge.state.published, [0,12+delta,0])
    assert.deepEqual(await board(), audience.state)
    await cmd('undo')
    await until(() => audience.state.scores[1] === 12 && !judge.state.undo, '실시간 취소')
    assert.deepEqual(await board(), { count: 3, teamNames, live: true, scores: [0,12,0] })
  }
  await cmd('count', { count: 4 })
  await until(() => audience.state.count === 4, '공개 중 팀 수 변경')
  await cmd('score', { index: 3, delta: 10 })
  await until(() => audience.state.scores[3] === 10, '4팀 점수 갱신')
  await cmd('count', { count: 3 })
  await until(() => audience.state.count === 3, '공개 중 3팀 복귀')
  assert.deepEqual(await cmd('setLive', { live: false }), {
    ok: true, count: 3, teamNames, live: false, scores: [0,12,0], previous: [0,12,0]
  })
  await until(() => !audience.state.live && !judge.state.live, '수동 전환')
  const sent = audience.updates
  await cmd('score', { index: 0, delta: 10 })
  await cmd('setLive', { live: false })
  assert.deepEqual(await board(), { count: 3, teamNames, live: false, scores: [0,12,0] })
  assert.equal(audience.updates, sent)
  const later = await open('board', cookie)
  devices.push(later)
  await until(() => later.state, '로그인해도 공개본만 수신')
  assert.deepEqual(later.state, audience.state)
  await cmd('setLive', { live: true })
  await until(() => later.state.scores[0] === 10, '재공개')
  await cmd('resetScores')
  await until(() => !later.state.live && !judge.state.live, '초기화 시 수동 복귀')
  assert.deepEqual(later.state, { count: 3, teamNames, live: false, scores: [0,0,0] })
  assert.equal(judge.state.undo, null)
  assert.deepEqual(await board(), later.state)
  assert.deepEqual(await currentTheme(), { theme: 'winter' })
  const reconnected = await open('theme')
  devices.push(reconnected)
  await until(() => reconnected.state, '테마 소켓 재연결')
  assert.deepEqual(reconnected.state, { theme: 'winter' })
  later.send(JSON.stringify({ type: 'score', index: 0, delta: 10 }))
  await expectClosed(later, 1008)
  assert.deepEqual(judge.state.scores, [0,0,0])
  await refused('wrong', 4001)
  const tokens = host.state.tokens
  async function join(i, db) {
    const phone = await open('mic')
    devices.push(phone)
    phone.send(JSON.stringify({ token: tokens[i] }))
    phone.timer = setInterval(() => {
      if (phone.readyState === WebSocket.OPEN) phone.send(JSON.stringify({ db, floor: -55 }))
    }, 90)
    return phone
  }
  const phones = await Promise.all([-38, -15, -38].map((db, i) => join(i, db)))
  await until(() => host.state.race.teams.every(team => team.connected), '세 팀 연결')
  await refused(tokens[1], 4002)
  phones.forEach((phone, i) => {
    assert.equal(phone.state.index, i)
    assert.deepEqual(phone.state.teamNames, teamNames)
    assert.ok(!phone.state.tokens && !phone.state.scores)
  })
  teamNames = ['TCP', 'UDP', 'ICMP']
  await cmd('teamNames', { teamNames })
  await until(() => [...phones, host].every(device => device.state.teamNames[1] === 'UDP'), '경주 준비 중 팀명 변경')
  assert.deepEqual(host.state.tokens, tokens)
  clearInterval(phones[0].timer)
  await until(() => !host.state.race.teams[0].connected, '음량 미수신 시 끊김 표시')
  assert.equal(host.state.race.teams[0].power, 0)
  await cmd('start', {}, 409)
  phones[0].close()
  await once(phones[0], 'close', { signal: AbortSignal.timeout(2000) })
  phones[0] = await join(0, -38)
  await until(() => host.state.race.teams.every(team => team.connected), '재연결')
  await cmd('start')
  await until(() => host.state.race.phase === 'countdown', '시작 준비')
  await cmd('count', { count: 4 }, 409)
  await cmd('rotate', {}, 409)
  await cmd('start', {}, 409)
  await until(() => host.state.race.phase === 'running', '출발', 4200)
  await cmd('setTheme', { theme: 'stadium' })
  await until(() => reconnected.state.theme === 'stadium', '경주 중 테마 전환')
  assert.deepEqual(host.state.tokens, tokens)
  assert.ok(host.state.race.teams.every(team => team.connected))
  await sleep(420)
  assert.ok(host.state.race.teams[1].distance > host.state.race.teams[0].distance)
  await until(() => host.state.race.phase === 'finished' && phones[0].state.phase === 'finished', '경기 종료', 14000)
  const result = host.state.race
  assert.deepEqual(result.winners, [1])
  assert.equal(result.teams[1].distance, 100)
  assert.equal(result.teams[0].distance, result.teams[2].distance)
  assert.deepEqual(phones[1].state.winners, [1])
  console.log('완주 거리', result.teams.map(team => team.distance))
  await cmd('resetRace')
  await until(() => host.state.race.phase === 'idle' && host.state.race.teams.every(team => team.connected && !team.distance), '마이크 유지')
  await cmd('rotate')
  await until(() => phones.every(phone => phone.readyState === WebSocket.CLOSED), 'QR 재발급')
  assert.deepEqual(await currentTheme(), { theme: 'stadium' })
  await cmd('setTheme', { theme: 'winter' })
  await refused(tokens[1], 4001)
  await cmd('resetScores')
  assert.deepEqual(await board(), { count: 3, teamNames, live: false, scores: [0,0,0] })
  assert.equal((await post('logout', {}, other)).status, 200)
  assert.equal((await post('logout', {}, cookie)).status, 200)
  await expectClosed(host, 4003)
  await expectClosed(judge, 4003)
  await expectClosed(second, 4003)
  await cmd('resetScores', {}, 401)
  await cmd('setTheme', { theme: 'stadium' }, 401)
  assert.deepEqual(await currentTheme(), { theme: 'winter' })
  assert.deepEqual(mobile.state, { theme: 'winter' })
  assert.equal(screen.updates, 5, '테마 채널은 최초 및 실제 전환 시에만 갱신')
  assert.equal((await get('/laugh.json', cookie)).status, 401)
})
