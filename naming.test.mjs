import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { unstable_dev } from 'wrangler'
import WebSocket from 'ws'
import { maxPlayers } from './public/limits.js'

function rosterOf(...sizes) {
  return sizes.map((size, index) =>
    Array.from({ length: size }, (_, slot) => `참가자${index + 1}번${slot + 1}`))
}

const jpeg = 'data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgj/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABykX//Z'

test('팀별 QR 등록, 동시 수정과 공개', { timeout: 25000 }, async t => {
  // 임시 계정과 저장소를 사용해 진행 중인 행사와 분리합니다.
  const password = crypto.randomUUID()
  const local = file => fileURLToPath(new URL(file, import.meta.url))
  const worker = await unstable_dev(local('worker.js'), {
    config: local('wrangler.jsonc'),
    local: true, persist: false, port: 0, inspect: false, logLevel: 'error',
    vars: { ADMIN_PASSWORD: password },
    experimental: { watch: false, disableDevRegistry: true, disableExperimentalWarning: true }
  })
  const sockets = []
  t.after(async () => {
    sockets.forEach(s => s.terminate())
    await worker.stop()
  })
  const origin = 'http://' + worker.address + ':' + worker.port
  const post = (route, data, cookie = '', from = origin) => fetch(origin + '/api/' + route, {
    method: 'POST', headers: { Origin: from, cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })
  const login = await post('login', { password })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const api = async (route, data, status = 200) => {
    const response = await post(route, data, route === 'command' ? cookie : '')
    const payload = await response.json()
    assert.equal(response.status, status, [route, data.type, payload.error].join(' '))
    assert.match(response.headers.get('cache-control'), /no-store/)
    return payload
  }
  const cmd = (type, args = {}, status) => api('command', { type, ...args }, status)
  const device = crypto.randomUUID()
  const second = crypto.randomUUID()
  const outsider = crypto.randomUUID()
  const members = rosterOf(2, 2, 2)
  const team = (token, args = {}, status) => api('team', { token, device, member: 0, ...args }, status)
  const get = async path => (await fetch(origin + '/api/' + path)).json()
  const monitor = (route, session = '') => {
    const socket = new WebSocket(origin.replace('http:', 'ws:') + '/ws/' + route, { origin, headers: { cookie: session } })
    sockets.push(socket)
    socket.events = []
    socket.on('message', data => {
      socket.value = JSON.parse(data)
      socket.events.push(socket.value)
    })
    socket.on('close', code => { socket.closed = code })
    return socket
  }
  async function waitFor(check) {
    for (let step = 0; step < 100; step++) {
      if (check()) return
      await sleep(15)
    }
    assert.fail('예상한 실시간 갱신을 받지 못했습니다.')
  }
  async function subscribe(token) {
    const socket = monitor('naming')
    await waitFor(() => socket.readyState === WebSocket.OPEN)
    if (token) socket.send(JSON.stringify({ token }))
    return socket
  }
  async function expired(socket, expected = []) {
    await waitFor(() => socket.readyState >= WebSocket.CLOSING)
    if (socket.readyState === WebSocket.CLOSING) socket.terminate()
    await waitFor(() => socket.closed)
    assert.equal(socket.closed, 4001)
    assert.deepEqual(socket.events, expected)
  }
  const opened = { type: 'published' }
  const replay = { type: 'published', replay: true }
  const closed = { type: 'closed' }

  for (const path of ['/join','/join/']) assert.equal((await fetch(origin + path)).status, 200)
  for (const type of ['startNaming','namingStatus','publishNaming','showPublished','cancelNaming','clearNaming','releaseMember']) {
    assert.equal((await post('command', { type })).status, 401)
  }
  assert.equal((await cmd('namingStatus')).phase, 'idle')
  await cmd('startNaming', { count: 2 }, 409)
  await cmd('score', { index: 1, delta: 5 })
  const judge = monitor('live', cookie)
  const board = monitor('board')
  const race = monitor('race', cookie)
  const theme = monitor('theme')
  await waitFor(() => judge.value && board.value && race.value && theme.value)
  const initial = await get('board')
  for (const roster of [undefined, [], [['A'],[],['B']], [['A'],['B'],['A']], [['<'],['B'],['C']],
    [['A'],['B'],['C','D','E']], [['A'],['B'],['12345678901']], [['A'],[null],['B']],
    rosterOf(7,7,7)]) {
    await cmd('startNaming', { count: 3, members: roster }, 400)
  }
  const first = await cmd('startNaming', { count: 3, members })
  const { round, tokens } = first
  const [one, two, three] = tokens
  assert.equal(new Set(tokens).size, 3)
  assert.ok(first.endsAt - first.now > 299000 && first.endsAt - first.now <= 300000)
  assert.equal(first.phase, 'open')
  await cmd('showPublished', { round }, 409)
  await expired(await subscribe(race.value.tokens[0]))
  await expired(await subscribe(crypto.randomUUID()))
  const phones = await Promise.all(tokens.map(subscribe))
  await waitFor(() => judge.value.naming?.round === round)
  await cmd('startNaming', { count: 3, members }, 409)
  await cmd('teamNames', { teamNames: ['A','B','C'] }, 409)
  await cmd('cancelNaming', { round: 'old' }, 409)
  await cmd('publishNaming', { round: 'old' }, 409)
  await cmd('clearNaming', { round }, 409)
  await team(crypto.randomUUID(), {}, 410)
  await team(race.value.tokens[0], {}, 410)
  assert.equal((await post('team', { token: one }, '', 'https://invalid.example')).status, 403)
  const view = await team(one)
  assert.equal(view.index, 0)
  assert.equal(view.nameVersion, 0)
  assert.equal(view.photoVersion, 0)
  assert.equal(view.endsAt, first.endsAt)
  assert.equal(view.photo, '')
  assert.equal(view.name, '')
  assert.equal(view.self, -1)
  assert.deepEqual(view.members, members[0].map(name => ({ name, claimed: false, claimVersion: 0 })))
  assert.equal(view.nameBy, '')
  assert.equal(view.photoBy, '')
  assert.equal(view.device, undefined)
  const input = { name: '선택 전', nameVersion: 0 }
  await team(one, input, 409)
  await team(one, { claim: 0, device: 'bad' }, 409)
  await team(one, { claim: 0, ...input }, 400)
  await team(one, { claim: -1 }, 409)
  await team(one, { claim: 4 }, 409)
  const initialClaim = await team(one, { claim: 0 })
  assert.equal(initialClaim.self, 0)
  assert.equal((await team(one, { claim: 0 })).members[0].claimVersion, 1)
  assert.equal((await team(one)).self, 0)
  assert.equal((await team(two)).self, -1)
  await team(one, { claim: 1 }, 409)
  await team(one, { device: outsider, claim: 0 }, 409)
  await team(one, { device: outsider, ...input }, 409)
  await team(one, { member: 1, ...input }, 409)
  await team(one, { member: undefined, ...input }, 409)
  await team(one, { device: undefined, ...input }, 409)
  await team(one, { release: 1 }, 409)
  await team(one, { release: 0, device: outsider }, 409)
  const adminRelease = { round, index: 0, member: 0, claimVersion: 1 }
  await cmd('releaseMember', { ...adminRelease, round: 'old' }, 409)
  await cmd('releaseMember', { ...adminRelease, claimVersion: 2 }, 409)
  const released = await cmd('releaseMember', adminRelease)
  assert.equal(released.teams[0].members[0].claimed, false)
  await team(one, input, 409)
  await team(one, { device: outsider, claim: 0 })
  await cmd('releaseMember', adminRelease, 409)
  assert.equal((await team(one, { device: outsider, release: 0 })).self, -1)
  assert.equal((await team(one, { claim: 0 })).members[0].claimVersion, 3)
  await team(one, { device: second, claim: 1 })
  await team(two, { claim: 0 })
  const claims = await Promise.all([second, outsider].map(device => post('team', { token: three, device, claim: 1 })))
  assert.deepEqual(claims.map(r => r.status).sort(), [200,409])
  for (const name of ['<bad>', ' ', '2팀', 1, '12345678901']) await team(one, { name, nameVersion: 0 }, 400)
  for (const photo of [null, 'data:image/png;base64,AAAA', jpeg.slice(0, -4), jpeg + '%']) {
    await team(one, { photo, photoVersion: 0, name: '미반영', nameVersion: 0 }, 400)
  }
  await team(one, { photo: 'a'.repeat(410000), photoVersion: 0 }, 413)
  assert.equal((await team(one)).nameVersion, 0)
  await Promise.all([
    team(one, { name: '   팀   TCP ', nameVersion: 0 }),
    team(one, { photo: jpeg, photoVersion: 0, device: second, member: 1 })
  ])
  await team(two, { name: '팀ＴＣＰ', nameVersion: 0 }, 400)
  await team(one, { name: '덮어쓰기', nameVersion: 1, photo: jpeg, photoVersion: 0 }, 409)
  const latest = await team(one)
  assert.equal(latest.nameBy, members[0][0])
  assert.equal(latest.photoBy, members[0][1])
  await team(one, { device: second, release: 1 })
  assert.equal((await team(one)).photoBy, members[0][1])
  assert.equal(latest.photo, jpeg)
  assert.equal(latest.name, '팀 TCP')
  assert.equal(latest.nameVersion, 1)
  assert.equal(latest.photoVersion, 1)
  assert.equal((await team(one, { knownPhotoVersion: 1 })).photo, undefined)
  assert.equal((await team(two)).photo, '')
  const proposals = ['파랑새', '무지개']
  const writes = await Promise.all(proposals.map(name => post('team', { token: two, device, member: 0, name, nameVersion: 0 })))
  assert.deepEqual(writes.map(r => r.status).sort(), [200,409])
  const winner = (await team(two)).name
  assert.ok(proposals.includes(winner))
  await waitFor(() => judge.value.naming.teams[1].hasName)
  assert.deepEqual(judge.value.naming.teams, [
    { hasName: true, hasPhoto: true }, { hasName: true, hasPhoto: false }, { hasName: false, hasPhoto: false }
  ])
  assert.deepEqual(Object.keys(judge.value.naming).sort(), ['endsAt','now','round','teams'])
  const status = await cmd('namingStatus', { photos: true })
  assert.deepEqual(status.teams[0], { hasName: true, hasPhoto: true, photoVersion: 1, members: [
    { name: members[0][0], claimed: true, claimVersion: 3 },
    { name: members[0][1], claimed: false, claimVersion: 1 }
  ] })
  for (const entry of [status, latest, released, judge.value, race.value]) {
    assert.ok(![device, second, outsider].some(id => JSON.stringify(entry).includes(id)))
  }
  for (const entry of [judge.value, race.value, board.value, await get('board'), await get('count')]) {
    assert.ok(!members.flat().some(name => JSON.stringify(entry).includes(name)))
  }
  assert.equal(status.photos, undefined)
  assert.equal(status.teamNames, undefined)
  assert.deepEqual((await get('count')).teamNames, initial.teamNames)
  assert.deepEqual(await get('board'), initial)
  assert.deepEqual(board.value, initial)
  for (const payload of [judge.value, race.value, await team(three)]) {
    const text = JSON.stringify(payload)
    assert.ok(!['팀 TCP', winner, jpeg, ...tokens, ...members[0], ...members[1]].some(value => text.includes(value)))
  }

  for (const phone of phones) assert.deepEqual(phone.events, [])
  const pending = await subscribe()
  const published = await cmd('publishNaming', { round, photos: true })
  pending.send(JSON.stringify({ token: one }))
  phones.push(pending, await subscribe(two))
  await waitFor(() => phones.every(phone => phone.value))
  for (const phone of phones) assert.deepEqual(phone.events, [opened])
  const names = ['팀 TCP', winner, '']
  assert.equal(published.phase, 'published')
  assert.equal(published.teams[0].nameBy, members[0][0])
  assert.equal(published.teams[0].photoBy, members[0][1])
  assert.equal(published.teams[2].nameBy, '')
  await team(one, { release: 0 }, 409)
  await team(two, { device: second, claim: 1 }, 409)
  await cmd('releaseMember', adminRelease, 409)
  assert.deepEqual(published.teamNames, names)
  assert.deepEqual(published.photos, [jpeg,'',''])
  assert.equal(published.tokens, undefined)
  assert.equal((await cmd('namingStatus')).photos, undefined)
  await waitFor(() => !judge.value.naming && race.value.teamNames[0] === names[0])
  assert.deepEqual(judge.value.scores, [0,5,0])
  assert.deepEqual(judge.value.teamNames, names)
  assert.deepEqual(await get('board'), { ...initial, teamNames: names })
  assert.deepEqual(board.value, initial)
  const channels = [judge, race, board, theme]
  const counts = channels.map(socket => socket.events.length)
  await cmd('showPublished', { round: 'old' }, 409)
  assert.equal((await post('command', { type: 'showPublished', round })).status, 401)
  assert.deepEqual(await cmd('showPublished', { round }), { ok: true })
  await waitFor(() => phones.every(phone => phone.value.replay))
  assert.deepEqual(channels.map(socket => socket.events.length), counts)
  for (const phone of phones) assert.deepEqual(phone.events, [opened, replay])
  await cmd('publishNaming', { round }, 409)
  await cmd('cancelNaming', { round }, 409)
  await team(one, { name: '다시', nameVersion: 1 }, 409)
  assert.equal((await team(one)).phase, 'published')
  await cmd('teamNames', { teamNames: ['수정',winner,''] })
  assert.equal((await team(one)).name, '수정')
  await cmd('clearNaming', { round: 'old' }, 409)
  assert.equal((await cmd('clearNaming', { round })).phase, 'idle')
  await Promise.all(phones.map(phone => expired(phone, [opened, replay, closed])))
  await expired(await subscribe(one))
  await cmd('showPublished', { round }, 409)
  await team(one, {}, 410)
  assert.equal((await get('count')).teamNames[0], '수정')

  await cmd('setLive', { live: true })
  const next = await cmd('startNaming', { count: 3, members })
  const replacePhone = await subscribe(next.tokens[0])
  assert.equal((await team(next.tokens[2])).self, -1)
  await team(next.tokens[2], { claim: 0 })
  await team(next.tokens[2], { photo: jpeg, photoVersion: 0, name: '새 이름', nameVersion: 0 })
  await cmd('publishNaming', { round: next.round })
  await waitFor(() => board.value.teamNames[2] === '새 이름')
  assert.deepEqual(board.value.scores, [0,5,0])
  const retry = await cmd('startNaming', { count: 3, members })
  await expired(replacePhone, [opened, closed])
  const cancelPhone = await subscribe(retry.tokens[1])
  await team(next.tokens[2], {}, 410)
  assert.equal((await team(retry.tokens[2])).photo, '')
  await cmd('cancelNaming', { round: retry.round })
  await expired(cancelPhone, [closed])
  await waitFor(() => !judge.value.naming)
  await team(retry.tokens[2], {}, 410)
  const last = await cmd('startNaming', { count: 3, members })
  const countPhone = await subscribe(last.tokens[2])
  await team(last.tokens[2])
  await cmd('count', { count: 4 })
  await expired(countPhone, [closed])
  assert.equal((await cmd('namingStatus')).phase, 'idle')
  await team(last.tokens[0], {}, 410)

  await t.test('2~4팀에서 20명은 균등 배정하고 21명과 불균형한 명단은 거절', async () => {
    assert.equal(maxPlayers, 20)
    for (const count of [1,5]) await cmd('count', { count }, 400)
    for (const [sizes, oversized, unbalanced] of [
      [[5,5,5,5], [6,5,5,5], [6,5,5,4]],
      [[7,7,6], [7,7,7], [7,7,5]],
      [[10,10], [11,10], [11,9]]
    ]) {
      const count = sizes.length
      await cmd('count', { count })
      for (const invalid of [oversized, unbalanced]) {
        await cmd('startNaming', { count, members: rosterOf(...invalid) }, 400)
        assert.equal((await cmd('namingStatus')).phase, 'idle')
      }
      const roster = rosterOf(...sizes)
      const started = await cmd('startNaming', { count, members: roster })
      assert.equal(started.tokens.length, count)
      assert.deepEqual(started.teams.map(group => group.members.map(person => person.name)), roster)
      await cmd('cancelNaming', { round: started.round })
    }
  })

  await t.test('10명씩 두 팀의 QR에서 마지막 이름까지 선택, 해제, 재선택 후 공개', async () => {
    await cmd('count', { count: 2 })
    const roster = rosterOf(10,10)
    const { round, tokens } = await cmd('startNaming', { count: 2, members: roster })
    for (const [index, token] of tokens.entries()) {
      const devices = roster[index].map(() => crypto.randomUUID())
      await Promise.all(devices.map(async (device, claim) => {
        const state = await team(token, { device, claim })
        assert.equal(state.self, claim)
        assert.deepEqual(state.members.map(person => person.name), roster[index])
      }))
      const full = await team(token, { device: outsider })
      assert.equal(full.self, -1)
      assert.ok(full.members.every(person => person.claimed))
      await team(token, { device: outsider, claim: 9 }, 409)
      await team(token, { device: outsider, claim: 10 }, 409)
      await cmd('releaseMember', { round, index, member: 9, claimVersion: 1 })
      const reclaimed = await team(token, { device: outsider, claim: 9 })
      assert.equal(reclaimed.members[9].claimVersion, 2)
      const change = { member: 9, name: ['패킷', '라우터'][index], nameVersion: 0 }
      await team(token, { ...change, device: devices[9] }, 409)
      await team(token, { ...change, device: outsider })
    }
    const published = await cmd('publishNaming', { round })
    assert.deepEqual(published.teamNames, ['패킷', '라우터'])
    assert.deepEqual(published.teams.map(group => group.nameBy), roster.map(group => group[9]))
    assert.deepEqual(published.teams.map(group => group.members.length), [10,10])
  })
})
