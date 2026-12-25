import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { unstable_dev } from 'wrangler'

test('행운상 추첨과 저장', { timeout: 25000 }, async t => {
  const password = crypto.randomUUID()
  const local = file => fileURLToPath(new URL(file, import.meta.url))
  const worker = await unstable_dev(local('worker.js'), {
    config: local('wrangler.jsonc'),
    local: true, persist: false, port: 0, inspect: false, logLevel: 'error',
    vars: { ADMIN_PASSWORD: password },
    experimental: { watch: false, disableDevRegistry: true, disableExperimentalWarning: true }
  })
  t.after(() => worker.stop())
  const origin = 'http://' + worker.address + ':' + worker.port
  const post = (path, data, cookie = '') => fetch(origin + '/api/' + path, {
    method: 'POST', headers: { Origin: origin, cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })
  async function login() {
    const response = await post('login', { password })
    assert.equal(response.status, 200)
    return response.headers.get('set-cookie').split(';')[0]
  }
  const first = await login()
  const second = await login()
  async function cmd(type, args = {}, cookie = first, expected = 200) {
    const response = await post('command', { type, ...args }, cookie)
    const data = await response.json()
    assert.equal(response.status, expected, [type, response.status, data.error].join(' '))
    assert.match(response.headers.get('cache-control'), /no-store/)
    return data
  }
  const board = async () => (await fetch(origin + '/api/board')).json()
  const status = cookie => cmd('awardStatus', {}, cookie)
  const request = ({ event, board, last }) => ({ event, scores: board.scores, previousDraw: last?.id ?? 0 })
  const teams = [['가','나','다'], ['라','마','바'], ['사','아','자']]
  const localTeams = [['1','2','3'], ['4','5','6'], ['7','8','9']]
  const open = await cmd('startNaming', { count: 3, members: teams })
  await cmd('publishNaming', { round: open.round })
  for (const index of [0,2]) await cmd('score', { index, delta: 5 })
  await cmd('publish')
  const before = await status()
  assert.equal(before.last, null)
  assert.deepEqual(before.board, await board())
  assert.deepEqual(before.board.scores, [5,0,5])
  const args = request(before)
  await cmd('awardStatus', {}, '', 401)
  await cmd('drawLucky', args, '', 401)
  await cmd('luckyHistory', {}, '', 401)
  await cmd('drawLucky', { ...args, previousDraw: -1 }, first, 400)
  await cmd('luckyHistory', { before: 0 }, first, 400)
  assert.deepEqual((await cmd('luckyHistory')).draws, [])

  // 아직 공개하지 않은 점수와 브라우저의 다른 명단은 당첨 자격에 영향을 주지 않습니다.
  await cmd('score', { index: 1, delta: 10 })
  const results = await Promise.all([first,second].map(cookie =>
    cmd('drawLucky', { ...args, members: localTeams }, cookie)))
  assert.equal(results.filter(r => r.created === true).length, 1)
  assert.equal(results.filter(r => r.created === false).length, 1)
  const { draw } = results[0]
  assert.deepEqual(results[1].draw, draw)
  assert.ok(Number.isSafeInteger(draw.id) && Number.isSafeInteger(draw.drawnAt) && draw.drawnAt > 0)
  assert.equal(draw.event, before.event)
  assert.equal(draw.revision, 1)
  assert.deepEqual(draw.winners.toSorted(), teams[1].toSorted())
  assert.deepEqual(await board(), { count: 3, scores: [5,0,5], teamNames: ['','',''], live: false })
  assert.equal((await post('logout', {}, second)).status, 200)
  await cmd('awardStatus', {}, second, 401)
  await cmd('luckyHistory', {}, second, 401)
  const third = await login()
  assert.deepEqual((await status(third)).last, draw)

  const again = { ...args, previousDraw: draw.id }
  const redraw = await cmd('drawLucky', again, third)
  assert.equal(redraw.created, true)
  assert.notEqual(redraw.draw.id, draw.id)
  assert.equal(redraw.draw.revision, 2)
  const retry = await cmd('drawLucky', again)
  assert.equal(retry.created, false)
  assert.deepEqual(retry.draw, redraw.draw)
  const latest = await status()
  assert.deepEqual(latest.last, redraw.draw)
  assert.deepEqual((await cmd('luckyHistory')).draws, [redraw.draw, draw])
  await cmd('publish')
  await cmd('drawLucky', request(latest), first, 409)

  const original = await status()
  await cmd('resetScores')
  assert.equal((await status()).last, null)
  for (const [index,delta] of [5,10,5].entries()) await cmd('score', { index, delta })
  await cmd('publish')
  const next = await status()
  assert.notEqual(next.event, original.event)
  assert.deepEqual(next.board.scores, original.board.scores)
  await cmd('drawLucky', request(original), first, 409)
  assert.equal((await status()).last, null)
  const inNext = await cmd('drawLucky', request(next))
  assert.equal(inNext.created, true)
  assert.equal(inNext.draw.revision, 1)
  assert.deepEqual((await cmd('luckyHistory')).draws, [inNext.draw, redraw.draw, draw])

  await cmd('count', { count: 2 })
  const idle = await status()
  assert.equal(idle.last, null)
  assert.notEqual(idle.event, next.event)
  assert.deepEqual(idle.board.scores, [5,10])
  for (const members of [undefined, [['가','나'],['다','라']], [['가','나','다'],['다','라','마']]]) {
    const response = await post('command', { type: 'drawLucky', ...request(idle), members }, first)
    assert.ok([400,409].includes(response.status), '명단 미확인, 후보 부족, 중복 배정 시 추첨을 보류해야 합니다.')
    assert.equal((await status()).last, null)
  }
  const localDraw = await cmd('drawLucky', { ...request(idle), members: teams.slice(0,2) })
  assert.deepEqual(localDraw.draw.winners.toSorted(), teams[0].toSorted())
  assert.deepEqual((await status(third)).last, localDraw.draw)
  const naming = await cmd('startNaming', { count: 2, members: localTeams.slice(0,2) })
  await cmd('drawLucky', { ...request(await status()), members: teams.slice(0,2) }, first, 409)
  await cmd('publishNaming', { round: naming.round })
  const fresh = await status()
  assert.equal(fresh.last, null)
  assert.notEqual(fresh.event, idle.event)
  const saved = [localDraw.draw, inNext.draw, redraw.draw, draw]
  assert.deepEqual((await cmd('luckyHistory', {}, third)).draws, saved)

  // 첫 페이지 경계에서 중복 또는 누락된 기록이 있는지 확인합니다.
  const more = request(fresh)
  for (let i = 1; i <= 17; i++) {
    const entry = await cmd('drawLucky', more)
    assert.equal(entry.draw.revision, i)
    saved.unshift(entry.draw)
    more.previousDraw = entry.draw.id
  }
  const page = await cmd('luckyHistory')
  assert.equal(page.event, fresh.event)
  assert.equal(page.more, true)
  assert.deepEqual(page.draws, saved.slice(0,20))
  const older = await cmd('luckyHistory', { before: page.draws.at(-1).id })
  assert.equal(older.more, false)
  assert.deepEqual(older.draws, saved.slice(20))

  await cmd('count', { count: 4 })
  await cmd('resetScores')
  for (const index of [0,1,2,3]) await cmd('score', { index, delta: 1 })
  await cmd('publish')
  await cmd('drawLucky', { ...request(await status()), members: [['가'],['나'],['다'],['라']] }, first, 409)
  assert.equal((await status()).last, null)
})
