import examples from './public/examples.json'
import cueDefaults from './cue-defaults.json'
import {normalizeTeamNames} from './public/teamname.js'
import { NamingService } from './naming-service.js'
import { LuckyDraws } from './lucky-service.js'
import { DurableObject } from 'cloudflare:workers'

const countdownMs = 3000
const raceMs = 12000
const freshMs = 500
const themes = new Set(['stadium', 'packet', 'winter'])
const blankTeam = () => ({ connected: false, db: -85, power: 0, distance: 0 })
const validDb = n => Number.isFinite(n) && n >= -85 && n <= 0
const invalid = error => ({ status: 400, error })
const unavailable = error => ({ status: 409, error })
const newTokens = count => Array.from({ length: count }, () => crypto.randomUUID())

function send(socket, data) {
  if (socket.readyState !== WebSocket.OPEN) return
  try { socket.send(data) } catch { socket.close(1011, 'Connection lost') }
}

function cueSlot({game,example,index:position,slot,answer}){
  const index=slot??position
  if(!Object.hasOwn(cueDefaults,game)||typeof example!=='boolean'||!Number.isInteger(index)||index<0)return
  const practice=game==='laugh'?1:2
  if(example&&index>=practice)return
  const offset=index+(example?0:practice)
  let standard=cueDefaults[game][offset]
  if(standard&&game!=='laugh'&&answer!==examples[game][offset]?.title){
    standard={eyes:'눈, 코, 입을 보고 인물의 이름을 맞혀 주세요.',music:'잘 듣고 곡명을 맞혀 주세요.',movie:'포스터를 보고 영화 제목을 맞혀 주세요.'}[game]
  }
  if(standard)return {key:game+'-'+(example?'example':'main')+'-'+index,standard}
}

function quizState(data) {
  const { game, index, total, example, revealed, answer, detail = '' } = data ?? {}
  if (!['eyes','music','movie','laugh'].includes(game)) return
  if (!Number.isInteger(total) || total < 1 || total > 999 || !Number.isInteger(index) || index < 0 || index >= total) return
  if (typeof example !== 'boolean' || typeof revealed !== 'boolean') return
  if (![answer, detail].every(value => typeof value === 'string' && Array.from(value).length <= 120)) return
  const state={game,index,total,example,revealed,answer,detail}
  if(data.slot!==undefined){
    if(!Number.isInteger(data.slot))return
    state.slot=data.slot
    if(!cueSlot(state))return
  }
  if(data.question!==undefined){
    if(typeof data.question!=='string'||data.question.length>200||!cueSlot(state))return
    state.question=data.question
    if(game==='eyes'&&data.preview&&Array.isArray(data.parts)&&data.parts.length===3){
      const boxes=data.parts.map(b=>({x:b?.x,y:b?.y,w:b?.w,h:b?.h}))
      if(boxes.every(b=>Object.values(b).every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&b.w>0&&b.h>0))state.parts=boxes
    }
  }
  return state
}

// 동일 행사의 점수 변경과 경주 판정은 한 객체에서 순차 처리합니다.
export class PartyRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.naming = new NamingService(this.sql)
    this.lucky = new LuckyDraws(this.sql)
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, until INTEGER);
      CREATE TABLE IF NOT EXISTS undo (id TEXT PRIMARY KEY, team INTEGER, delta INTEGER);
      CREATE TABLE IF NOT EXISTS attempts (client BLOB PRIMARY KEY, failures INTEGER, until INTEGER);
      CREATE TABLE IF NOT EXISTS cue_lines (slot TEXT PRIMARY KEY, line TEXT, revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS game (id INTEGER PRIMARY KEY, data TEXT NOT NULL);
    `)
    const row = this.sql.exec('SELECT data FROM game WHERE id = 1').toArray()[0]
    this.game = row ? JSON.parse(row.data) : { scores: [0,0,0], tokens: newTokens(3), result: null }
    this.game.teamNames ??= this.game.scores.map(() => '')
    this.game.awardEvent ??= 1
    if (!themes.has(this.game.theme)) this.game.theme = 'stadium'
    if (!row) this.save(this.game)
    this.mics = new Map()
    this.pending = new Map()
    this.reset()
    if (this.game.result) {
      this.race.phase = 'finished'
      this.race.winners = this.game.result.winners
      this.race.teams.forEach((team, i) => { team.distance = this.game.result.distances[i] })
    }
    // 마이크 연결 중에는 타이머가 활성화됩니다. 예외적으로 재시작하면 재접속을 유도합니다.
    for (const socket of ctx.getWebSockets('mic')) socket.close(1012, 'Reconnect')
  }

  save(game) {
    this.sql.exec('INSERT OR REPLACE INTO game VALUES (1, ?)', JSON.stringify(game))
    this.game = game
  }

  login(client, valid, seconds) {
    const now = Date.now()
    this.sql.exec('DELETE FROM attempts WHERE until <= ?', now)
    this.sql.exec('DELETE FROM sessions WHERE until <= ?', now)
    this.sql.exec('DELETE FROM undo WHERE id NOT IN (SELECT id FROM sessions)')
    const prior = this.sql.exec('SELECT failures FROM attempts WHERE client = ?', client).toArray()[0]
    if (prior?.failures >= 8) return { limited: true }
    if (!valid) {
      this.sql.exec('INSERT OR REPLACE INTO attempts VALUES (?, ?, ?)', client, (prior?.failures || 0) + 1, now + 60000)
      return {}
    }
    this.sql.exec('DELETE FROM attempts WHERE client = ?', client)
    const id = crypto.randomUUID()
    this.sql.exec('INSERT INTO sessions VALUES (?, ?)', id, now + seconds * 1000)
    return { id }
  }

  logout(id) {
    this.sql.exec('DELETE FROM sessions WHERE id = ?', id)
    this.sql.exec('DELETE FROM undo WHERE id = ?', id)
    let ended = false
    for (const socket of this.ctx.getWebSockets('live')) {
      const session = socket.deserializeAttachment()
      if (session?.id === id) {
        if (session.quiz) ended = true
        socket.serializeAttachment(null)
        socket.close(4003, 'Logged out')
      }
    }
    if (ended) {this.preview=undefined;this.notifyQuiz()}
  }

  expires(id) {
    if (!id) return 0
    return this.sql.exec('SELECT until FROM sessions WHERE id = ? AND until > ?', id, Date.now()).toArray()[0]?.until || 0
  }

  authorized(id) { return Boolean(this.expires(id)) }

  currentTheme() { return { theme: this.game.theme } }

  teamEntry(data) {
    const result = this.naming.team(data, this.game.teamNames)
    if (!result.status && (data.name !== undefined || data.photo !== undefined)) this.broadcast(true)
    return result
  }

  // 공개 시점만 알립니다. 휴대폰은 기존 팀별 API에서 자기 팀의 결과를 확인합니다.
  notifyNaming(message, round) {
    const payload = JSON.stringify(message)
    for (const socket of this.ctx.getWebSockets('naming')) {
      const subscribed = socket.deserializeAttachment()?.namingRound
      if (!subscribed || (round && subscribed !== round) || socket.readyState !== WebSocket.OPEN) continue
      send(socket, payload)
      if (message.type === 'closed') socket.close(4001, 'Expired QR')
    }
  }

  board() {
    const { scores, published, live, teamNames } = this.game
    return { count: scores.length, scores: published || scores.map(() => 0), live: live === true, teamNames }
  }

  undoFor(id) {
    const last = this.sql.exec('SELECT team, delta FROM undo WHERE id = ?', id).toArray()[0]
    return last ? { index: last.team, delta: last.delta } : null
  }

  get active() { return ['countdown','running'].includes(this.race.phase) }

  readCue(quiz) {
    const slot=cueSlot(quiz)
    if(!slot)return
    const saved=this.sql.exec('SELECT line, revision FROM cue_lines WHERE slot = ?',slot.key).toArray()[0]
    return {...slot,line:saved?.line??slot.standard,revision:saved?.revision??0}
  }

  editCue(change) {
    if(!change||typeof change!=='object')return invalid('문제를 확인해 주세요.')
    const cue=this.readCue(change)
    if(!cue)return invalid('문제를 확인해 주세요.')
    if(change.revision!==cue.revision)return unavailable('다른 운영진이 저장했습니다. 새 멘트를 확인해 주세요.')
    if(typeof change.line!=='string'||!change.line.trim()||change.line.length>300)return invalid('멘트를 1자에서 300자 사이로 작성해 주세요.')
    const line=change.line.trim()
    this.sql.exec('INSERT OR REPLACE INTO cue_lines VALUES (?, ?, ?)',cue.key,line===cue.standard?null:line,cue.revision+1)
    this.notifyQuiz()
    return {revision:cue.revision+1}
  }

  command(id, request) {
    if (!this.authorized(id)) return { status: 401 }
    const { type, index, delta, live, teamNames, theme, round, photos, members, member, claimVersion, cue } = request
    let { count } = request
    const event = this.game.awardEvent
    if (type === 'luckyHistory') return this.lucky.history(event, request.before)
    if (type === 'awardStatus') {
      const state = this.naming.status(this.game.teamNames, photos)
      const info = { phase: state.phase }
      if (state.phase === 'published') {
        info.teams = state.teams.map(team => ({ members: team.members.map(({ name }) => ({ name })) }))
        if (state.photos) info.photos = state.photos
      }
      return { event, board: this.board(), info, last: this.lucky.last(event) }
    }
    if (type === 'drawLucky') return this.lucky.draw(request, event, this.board(), this.naming.status(this.game.teamNames))
    if(type==='setCue')return this.editCue(cue)
    // 테마 변경은 공개 시점과 채점, 경주 진행 상태에 영향을 주지 않습니다.
    if (type === 'setTheme') {
      if (!themes.has(theme)) return invalid('지원하는 테마를 선택해 주세요.')
      if (theme !== this.game.theme) {
        this.save({ ...this.game, theme })
        const payload = JSON.stringify(this.currentTheme())
        for (const socket of this.ctx.getWebSockets('theme')) send(socket, payload)
      }
      return this.currentTheme()
    }
    const scores = this.game.scores.slice()
    const { scores: previous, live: wasLive } = this.board()
    let result = {}
    switch (type) {
      case 'startNaming':
        if (count !== scores.length) return unavailable('현재 팀 수를 확인해 주세요.')
        result = this.naming.start(count, members)
        if (result.status) return result
        this.notifyNaming({ type: 'closed' })
        break
      case 'releaseMember':
        return this.naming.releaseMember(round, index, member, claimVersion)
      case 'namingStatus':
        return this.naming.status(this.game.teamNames, photos)
      case 'cancelNaming':
        result = this.naming.close(round, false)
        if (result.status) return result
        this.notifyNaming({ type: 'closed' })
        break
      case 'clearNaming':
        result = this.naming.clearPublished(round)
        if (!result.status) this.notifyNaming({ type: 'closed' })
        return result
      case 'showPublished': {
        const current = this.naming.current()
        if (current?.phase !== 'published' || current.round !== round) return unavailable('현재 공개된 팀을 확인해 주세요.')
        this.notifyNaming({ type: 'published', replay: true }, round)
        return {}
      }
      case 'publishNaming':
        result = this.naming.close(round, true)
        if (result.status) return result
        this.save({ ...this.game, teamNames: result.teamNames, awardEvent: event + 1 })
        this.notifyNaming({ type: 'published' }, round)
        result = this.naming.status(this.game.teamNames, photos)
        break
      case 'teamNames':
        if (this.naming.current()?.phase === 'open') return unavailable('팀명 선정이 끝나면 직접 수정할 수 있습니다.')
        result = normalizeTeamNames(teamNames, scores.length)
        if (result.status || result.teamNames.every((name, i) => name === this.game.teamNames[i])) return result
        this.save({ ...this.game, teamNames: result.teamNames })
        break
      case 'score':
        if (!Number.isInteger(index) || index < 0 || index >= scores.length || ![-1,1,5,10].includes(delta)) {
          return invalid('팀과 점수를 확인해 주세요.')
        }
        if (scores[index] + delta < 0) return unavailable('현재 점수는 0점입니다.')
        scores[index] += delta
        this.sql.exec('INSERT OR REPLACE INTO undo VALUES (?, ?, ?)', id, index, delta)
        this.save({ ...this.game, scores, published: wasLive ? scores : previous })
        break
      case 'undo': {
        const last = this.undoFor(id)
        if (!last) return unavailable('취소할 점수가 없습니다.')
        if (scores[last.index] - last.delta < 0) return unavailable('해당 팀의 점수가 취소할 점수보다 낮습니다.')
        scores[last.index] -= last.delta
        this.sql.exec('DELETE FROM undo WHERE id = ?', id)
        this.save({ ...this.game, scores, published: wasLive ? scores : previous })
        break
      }
      case 'setLive':
        if (typeof live !== 'boolean') return invalid('공개 방식을 확인해 주세요.')
        this.save({ ...this.game, live, published: live ? scores : previous })
        result = { ...this.board(), previous }
        break
      case 'publish':
        this.save({ ...this.game, published: scores })
        result = { ...this.board(), previous }
        break
      case 'resetScores':
        this.sql.exec('DELETE FROM undo')
        this.save({ ...this.game, scores: scores.fill(0), published: scores, live: false, awardEvent: event + 1 })
        break
      case 'rotate':
      case 'count': {
        if (this.active) return unavailable('경기를 마친 후 변경해 주세요.')
        if (type === 'rotate') count = scores.length
        if (![2,3,4].includes(count)) return invalid('2팀에서 4팀까지 선택할 수 있습니다.')
        if (type === 'count' && count === scores.length) return {}
        if (type === 'count') {
          this.sql.exec('DELETE FROM undo')
          this.naming.clear()
          this.notifyNaming({ type: 'closed' })
        }
        const resize = (list, fallback = 0) => Array.from({ length: count }, (_, i) => list[i] ?? fallback)
        this.save({
          ...this.game,
          awardEvent: type === 'count' ? event + 1 : event,
          scores: resize(scores), published: resize(previous), live: wasLive,
          teamNames: resize(this.game.teamNames, ''), tokens: newTokens(count), result: null
        })
        for (const { socket } of this.mics.values()) socket.close(4001, 'QR replaced')
        this.mics.clear()
        this.reset()
        break
      }
      case 'start':
        if (this.race.phase !== 'idle') return unavailable('다시 준비 버튼을 눌러 주세요.')
        if (!scores.every((_, i) => this.fresh(i, Date.now()))) return unavailable('모든 팀의 마이크를 연결해 주세요.')
        this.startAt = Date.now() + countdownMs
        this.lastTick = this.startAt
        this.race.phase = 'countdown'
        this.race.remaining = countdownMs
        break
      case 'resetRace':
        this.save({ ...this.game, result: null })
        this.reset()
        break
      default:
        return invalid('지원하지 않는 요청입니다.')
    }
    const board = this.board()
    const changed = type === 'teamNames' || type === 'publishNaming' || previous.length !== board.count || previous.some((n, i) => n !== board.scores[i])
    if (wasLive !== board.live || (board.live && changed)) {
      const payload = JSON.stringify(board)
      for (const socket of this.ctx.getWebSockets('board')) send(socket, payload)
    }
    this.broadcast(true)
    return result
  }

  reset() {
    this.race = { phase: 'idle', remaining: 0, winners: [], teams: this.game.scores.map(blankTeam) }
    this.readLevels(Date.now())
    if (!this.mics.size) this.stopTimer()
  }

  stopTimer() {
    clearInterval(this.timer)
    this.timer = null
  }

  fresh(index, now) {
    const mic = this.mics.get(index)
    return Boolean(mic?.last && now - mic.last < freshMs)
  }

  readLevels(now) {
    this.race.teams.forEach((team, index) => {
      const mic = this.mics.get(index)
      team.connected = this.fresh(index, now)
      team.db = team.connected ? mic.db : -85
      // 주변 소음보다 3dB 이상 커진 만큼 가속합니다. 큰 소리에서도 속도 차이를 보존합니다.
      const gain = team.connected ? Math.max(0, mic.db - mic.floor - 3) : 0
      team.power = Math.log1p(gain / 8) / Math.log1p(82 / 8)
      if (mic && now - (mic.last || mic.joined) > 4000) {
        this.mics.delete(index)
        mic.socket.close(4004, 'Timed out')
      }
    })
  }

  tick() {
    const now = Date.now()
    this.readLevels(now)
    if (this.active && now < this.startAt) {
      this.race.remaining = this.startAt - now
    } else if (this.active) {
      const end = this.startAt + raceMs
      const step = Math.min(now, end) - this.lastTick
      this.lastTick = now
      this.race.phase = 'running'
      this.race.remaining = Math.max(0, end - now)
      for (const team of this.race.teams) team.distance += team.power * step * 100 / raceMs
      if (now >= end) this.finish()
    }
    this.broadcast(false)
    if (!this.mics.size && !this.active) this.stopTimer()
  }

  finish() {
    const best = Math.max(...this.race.teams.map(team => team.distance))
    const winners = []
    const distances = this.race.teams.map((team, index) => {
      team.distance = best ? Math.round(team.distance / best * 1000) / 10 : 0
      if (team.distance === 100) winners.push(index)
      return team.distance
    })
    this.save({ ...this.game, result: { winners, distances } })
    Object.assign(this.race, { phase: 'finished', winners, remaining: 0 })
  }

  // 정답은 진행 화면의 연결에만 보관합니다. 늦게 들어온 운영진도 같은 문제를 봅니다.
  currentQuiz(now) {
    for (const socket of this.ctx.getWebSockets('presenter')) {
      const session = socket.deserializeAttachment()
      if (socket.readyState === WebSocket.OPEN && session?.until > now && session.quiz) return session.quiz
    }
  }

  notifyQuiz() {
    this.broadcast(true, this.ctx.getWebSockets('judge'))
  }

  present(socket, session, data) {
    if (session.until <= Date.now()) return socket.close(4003, 'Session expired')
    const quiz = quizState(data)
    if (!quiz || JSON.stringify(quiz).length>1500 || new TextEncoder().encode(JSON.stringify(quiz)).length>1850) return socket.close(1008, 'Invalid quiz')
    if (!session.quiz) {
      for (const prior of this.ctx.getWebSockets('presenter')) {
        if (!prior.deserializeAttachment()?.quiz) continue
        prior.serializeAttachment(null)
        prior.close(4002, 'Replaced')
      }
    }
    // 운영진이 직접 교체한 사진은 현재 문제의 축소본만 메모리에 유지합니다.
    this.preview=['eyes','movie'].includes(quiz.game)&&typeof data.preview==='string'&&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(data.preview)?data.preview:undefined
    socket.serializeAttachment({ ...session, quiz })
    this.notifyQuiz()
  }

  broadcast(scoresChanged, recipients) {
    const { scores, tokens, teamNames } = this.game
    const count = scores.length
    const subscribers = recipients ?? this.ctx.getWebSockets('live')
    const now = Date.now()
    const naming = scoresChanged && this.naming.progress()
    const quiz = scoresChanged && this.currentQuiz(now)
    const cue = quiz?.question && this.readCue(quiz)
    if(cue&&this.preview)cue.preview=this.preview
    for (const socket of subscribers) {
      const session = socket.deserializeAttachment()
      if (!session || session.until <= now) {
        socket.close(4003, 'Session expired')
      } else if (session.view === '/ws/race') {
        send(socket, JSON.stringify({ count, teamNames, tokens, race: this.race }))
      } else if (scoresChanged && session.view === '/ws/live') {
        const { scores: published, live } = this.board()
        const state = { count, teamNames, scores, published, live, undo: this.undoFor(session.id) }
        if (naming) state.naming = naming
        if (quiz) state.quiz = quiz
        if (cue) state.cue = cue
        send(socket, JSON.stringify(state))
      }
    }
    if (recipients) return
    const { phase, remaining, teams, winners } = this.race
    for (const [index, { socket }] of this.mics) {
      send(socket, JSON.stringify({ type: 'mic', index, teamNames, phase, remaining, team: teams[index], winners }))
    }
  }

  fetch(request) {
    const [client, server] = Object.values(new WebSocketPair())
    const view = new URL(request.url).pathname
    if (view === '/ws/theme') {
      this.ctx.acceptWebSocket(server, ['theme'])
      send(server, JSON.stringify(this.currentTheme()))
    } else if (view === '/ws/board') {
      this.ctx.acceptWebSocket(server, ['board'])
      send(server, JSON.stringify(this.board()))
    } else if (view === '/ws/mic' || view === '/ws/naming') {
      this.ctx.acceptWebSocket(server, [view === '/ws/mic' ? 'mic' : 'naming'])
      const waiting = setTimeout(() => {
        if (!server.deserializeAttachment()) server.close(4001, 'QR required')
      }, 5000)
      this.pending.set(server, { waiting, view })
    } else {
      const tag = view === '/ws/live' ? 'judge' : view === '/ws/presenter' ? 'presenter' : 'race'
      this.ctx.acceptWebSocket(server, ['live', tag])
      const id = request.headers.get('x-party-session')
      const until = this.expires(id)
      if (until) server.serializeAttachment({ id, until, view })
      this.broadcast(true, [server])
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket, message) {
    const session = socket.deserializeAttachment()
    const presenter = session?.view === '/ws/presenter'
    if (typeof message !== 'string' || message.length > (presenter ? 80000 : 200)) return socket.close(1008, 'Invalid message')
    let data
    try { data = JSON.parse(message) } catch { return socket.close(1008, 'Invalid JSON') }
    if (presenter) return this.present(socket, session, data)
    const pending = this.pending.get(socket)
    if (pending) {
      clearTimeout(pending.waiting)
      this.pending.delete(socket)
      if (pending.view === '/ws/naming') {
        const current = this.naming.subscription(data?.token)
        if (!current) return socket.close(4001, 'Invalid QR')
        socket.serializeAttachment({ namingRound: current.round })
        if (current.phase === 'published') send(socket, JSON.stringify({ type: 'published' }))
        return
      }
      const index = this.game.tokens.indexOf(data?.token)
      if (index < 0) return socket.close(4001, 'Invalid QR')
      const prior = this.mics.get(index)
      if (prior && Date.now() - (prior.last || prior.joined) < 1800) return socket.close(4002, 'Already connected')
      if (prior) prior.socket.close(4002, 'Replaced')
      socket.serializeAttachment({ index })
      this.mics.set(index, { socket, joined: Date.now() })
      this.timer ??= setInterval(() => this.tick(), 100)
      return
    }
    const index = session?.index
    const mic = this.mics.get(index)
    if (mic?.socket !== socket || !validDb(data?.db) || !validDb(data?.floor)) return socket.close(1008, 'Invalid level')
    mic.floor ??= data.floor
    mic.db = data.db
    mic.last = Date.now()
  }

  webSocketClose(socket, code) {
    const session = socket.deserializeAttachment()
    if (code !== 1006) socket.close()
    clearTimeout(this.pending.get(socket)?.waiting)
    this.pending.delete(socket)
    if (session?.quiz) {this.preview=undefined;this.notifyQuiz()}
    const index = session?.index
    if (this.mics.get(index)?.socket === socket) this.mics.delete(index)
  }

  webSocketError(socket) { this.webSocketClose(socket, 1006) }
}
