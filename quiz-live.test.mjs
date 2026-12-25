import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { unstable_dev } from 'wrangler'
import WebSocket from 'ws'

// 1x1 픽셀의 테스트용 JPEG입니다.
const preview = 'data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgj/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABykX//Z'

test('진행 중인 문제는 운영진 화면에만 전달합니다', { timeout: 25000 }, async t => {
  const local = file => fileURLToPath(new URL(file, import.meta.url))
  const password = crypto.randomUUID()
  const worker = await unstable_dev(local('worker.js'), {
    config: local('wrangler.jsonc'), local: true, persist: false, port: 0, inspect: false, logLevel: 'error',
    vars: { ADMIN_PASSWORD: password },
    experimental: { watch: false, disableDevRegistry: true, disableExperimentalWarning: true }
  })
  const sockets = []
  t.after(async () => {
    for (const socket of sockets) socket.terminate()
    await worker.stop()
  })
  const origin = 'http://' + worker.address + ':' + worker.port
  async function post(path, cookie = '', body = {}) {
    const response = await fetch(origin + '/api/' + path, {
      method: 'POST', headers: { origin, cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })
    assert.equal(response.status, 200)
    return response
  }
  async function login() {
    const response = await post('login', '', { password })
    return response.headers.get('set-cookie').split(';')[0]
  }
  async function open(view, cookie = '') {
    const socket = new WebSocket(origin.replace('http:', 'ws:') + '/ws/' + view, { origin, headers: { cookie } })
    sockets.push(socket)
    socket.ended = once(socket, 'close')
    socket.messages = []
    socket.on('message', text => {
      socket.state = JSON.parse(text)
      socket.messages.push(socket.state)
    })
    await once(socket, 'open')
    return socket
  }
  async function until(check, label) {
    for (let i = 0; i < 150; i++) {
      if (check()) return
      await sleep(15)
    }
    assert.fail(label)
  }
  async function closed(socket, code) {
    await until(() => socket.readyState >= WebSocket.CLOSING, '종료 신호 ' + code)
    if (socket.readyState === WebSocket.CLOSING) socket.terminate()
    assert.equal((await socket.ended)[0], code)
  }
  const host = await login()
  const staff = await login()
  assert.equal((await fetch(origin + '/laugh.json')).status, 401)
  const answers = await fetch(origin + '/laugh.json', { headers: { cookie: staff } })
  assert.equal(answers.status, 200)
  assert.match(answers.headers.get('cache-control'), /no-store/)
  for (const path of ['live','presenter']) await closed(await open(path), 4003)

  const judge = await open('live', staff)
  const audience = await open('board')
  const race = await open('race', staff)
  const theme = await open('theme')
  const screen = await open('presenter', host)
  await until(() => judge.state && audience.state && race.state && theme.state, '초기 상태')
  const original = judge.state
  assert.ok(!('quiz' in original))
  const first = { game:'eyes', index:0, total:2, example:true, revealed:false, answer:'테스트 인물', detail:'' }
  screen.send(JSON.stringify({ ...first, extra:'제외' }))
  await until(() => judge.state.quiz, '예시 문제 전송')
  assert.deepEqual(judge.state, { ...original, quiz:first })
  const late = await open('live', host)
  await until(() => late.state, '늦게 접속한 운영진')
  assert.deepEqual(late.state.quiz, first)
  screen.send(JSON.stringify({ ...first, revealed:true }))
  await until(() => judge.state.quiz.revealed && late.state.quiz.revealed, '정답 공개 동기화')
  const eyes = { ...first, slot:1, total:1, question:'누구일까요?' }
  screen.send(JSON.stringify({ ...eyes, preview }))
  await until(() => judge.state.cue?.key === 'eyes-example-1', '사용한 예시 칸으로 큐시트 연결')
  assert.deepEqual(judge.state.quiz, eyes)
  assert.equal(judge.state.cue.preview, preview)
  const second = { game:'music', index:9, total:10, example:false, revealed:false, answer:'제'.repeat(120), detail:'곡'.repeat(120) }
  screen.send(JSON.stringify(second))
  await until(() => judge.state.quiz.game === 'music', '다음 게임')
  await post('command', staff, { type:'setLive', live:true })
  await post('command', staff, { type:'score', index:1, delta:5 })
  await until(() => judge.state.scores[1] === 5 && late.state.scores[1] === 5 && audience.state.scores[1] === 5, '채점 전파')
  assert.deepEqual(judge.state.quiz, second)
  assert.ok(!('cue' in judge.state))
  assert.deepEqual(judge.state.undo, { index:1, delta:5 })
  assert.equal(late.state.undo, null)
  assert.deepEqual(await (await fetch(origin + '/api/board')).json(), audience.state)
  for (const socket of [audience, race, theme]) {
    for (const data of socket.messages) assert.equal('quiz' in data, false)
  }

  for (const patch of [{ game:'admin' },{ answer:'가'.repeat(121) },{ detail:'a'.repeat(121) },
    { slot:-1 },{ slot:2 },{ slot:0.5 },{ slot:'1' },
    { index:-1 },{ index:2 },{ index:1.1 },{ total:0 },{ total:1000 },{ revealed:1 },{ example:'false' }]) {
    const bad = await open('presenter', host)
    bad.send(JSON.stringify({ ...first, ...patch }))
    await closed(bad, 1008)
    assert.deepEqual(judge.state.quiz, second)
  }
  const replacement = await open('presenter', host)
  const movie = { ...first, game:'movie', slot:3, example:false, total:1, question:'영화 제목은?', answer:'테스트 영화' }
  replacement.send(JSON.stringify({ ...movie, preview }))
  await closed(screen, 4002)
  await until(() => judge.state.quiz?.game === 'movie', '새 진행 화면으로 교체')
  await until(() => late.state.cue?.key === 'movie-main-3', '빈칸을 건너뛴 영화 문제')
  assert.deepEqual(judge.state.quiz, movie)
  assert.equal(judge.state.cue.preview, preview)
  assert.equal(late.state.cue.preview, preview)
  const movieCue = { game:'movie', index:0, slot:3, example:false, line:'제목을 말씀해 주세요.', revision:0 }
  await post('command', staff, { type:'setCue', cue:movieCue })
  await until(() => judge.state.cue?.line === movieCue.line, '등록한 칸에 영화 멘트 저장')
  replacement.send(JSON.stringify({ ...movie, slot:0 }))
  await until(() => judge.state.cue?.key === 'movie-main-0', '표시 순서가 같은 다른 영화 문제')
  assert.equal(judge.state.cue.revision, 0)
  assert.ok(!('preview' in judge.state.cue))
  replacement.send(JSON.stringify({ ...movie, index:1, total:2, preview }))
  await until(() => judge.state.cue?.line === movieCue.line, '표시 순서가 바뀌어도 멘트 유지')
  replacement.close()
  await until(() => !('quiz' in judge.state) && !('quiz' in late.state), '게임 종료')
  assert.equal(judge.state.scores[1], 5)
  const resumed = await open('presenter', host)
  resumed.send(JSON.stringify({ ...first, game:'laugh', answer:'Too Much Information', total:1 }))
  await until(() => judge.state.quiz?.game === 'laugh', '재접속')
  const prompt={...first,game:'laugh',answer:'Too Much Information',question:'TMI는 무엇의 약자일까요?',total:1}
  resumed.send(JSON.stringify(prompt))
  await until(()=>judge.state.cue&&late.state.cue,'진행자 큐시트')
  assert.ok(!('preview' in judge.state.cue))
  const cue={game:'laugh',index:0,example:true,line:'연습용 안내',revision:0}
  const update=async(cookie,slot)=>fetch(origin+'/api/command',{
    method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},
    body:JSON.stringify({type:'setCue',cue:slot})
  })
  assert.equal((await update('',cue)).status,401)
  assert.equal((await update(staff,{...cue,index:8})).status,400)
  assert.equal((await update(staff,cue)).status,200)
  await until(()=>judge.state.cue?.line===cue.line&&late.state.cue?.revision===1,'멘트 전파')
  assert.equal((await update(host,cue)).status,409)
  resumed.send(JSON.stringify({...prompt,total:10,example:false,answer:'탄산칼슘'}))
  await until(()=>judge.state.cue?.key==='laugh-main-0','예시와 본문 구분')
  assert.notEqual(judge.state.cue.line,cue.line)
  resumed.send(JSON.stringify(prompt))
  const reopened=await open('live',staff)
  await until(()=>reopened.state?.cue?.line===cue.line,'멘트 재접속')
  for(const socket of [audience,race,theme]){
    assert.ok(socket.messages.every(m=>!('cue' in m)&&!('quiz' in m)))
  }
  await post('logout', host)
  await closed(resumed, 4003)
  await closed(late, 4003)
  await until(() => !('quiz' in judge.state), '진행자 로그아웃 시 정답 삭제')
  assert.equal(judge.state.scores[1], 5)
  await closed(await open('presenter', host), 4003)
  assert.equal((await fetch(origin + '/laugh.json', { headers: { cookie: host } })).status, 401)
})
