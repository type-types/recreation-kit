import { teamLabel } from './teamname.js'

// 같은 마스코트가 팀 배정부터 결승선까지 함께 달립니다.
function horse(i) {
  const leg = (x, front, near) => `
    <g transform="translate(${x} 89)">
      <g class="rr-thigh rr-${front ? 'front' : 'back'} ${near ? '' : 'rr-far'}" fill="${near ? 'var(--rr-coat)' : 'var(--rr-shade)'}">
        <path d="M-12 0Q-10 -11 0 -12T12 0L6 24Q0 31 -6 24Z"/>
        <g transform="translate(0 21)">
          <g class="rr-shin">
            <path d="M-6 -3Q0 -8 6 -3L6 17H-6Z"/>
            <path d="M-6 9H6L10 19H-6Z" fill="#ffefcb"/>
            <path d="M-6 17L9 15Q17 17 15 24H-6Z" fill="#504057"/>
          </g>
        </g>
      </g>
    </g>`
  return `<svg aria-hidden="true" class="rr-horse" viewBox="0 0 219 145" fill="none">
    <ellipse cx="107" cy="135" rx="84" ry="7" fill="#703a24" opacity=".23"/>
    <g stroke="#152142" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">
      <g class="rr-gallop">
        <path class="rr-tail" fill="var(--rr-mane)" d="M78 81C58 59 45 84 27 66L32 77Q17 79 4 69Q8 87 23 92L11 94Q43 106 61 87L77 91Z"/>
        ${leg(81, false, false)}${leg(131, true, false)}
        <use href="/mascots.svg#team${i + 1}" class="rr-rider" x="45" y="4" width="83" height="71" stroke="none"/>
        <path fill="var(--rr-coat)" d="M55 89C55 72 69 62 87 65L126 68 146 39 169 63Q157 70 154 90C146 119 54 121 55 89Z"/>
        <path fill="var(--rr-shade)" stroke="none" d="M60 92C74 109 137 97 151 86C147 114 65 117 60 92"/>
        ${leg(71, false, true)}${leg(139, true, true)}
        <path fill="var(--rr-coat)" stroke="none" d="M60 89Q64 65 85 74L141 71Q151 81 149 91C105 102 71 103 60 89Z"/>
        <path fill="var(--rr-color)" d="M82 65L123 67 120 92Q99 107 84 92Z"/>
        <path fill="#ffda59" d="M80 63L124 65 126 73 80 71Z"/>
        <text x="102" y="93" text-anchor="middle" font-family="system-ui,sans-serif" font-size="23" stroke-width="2" paint-order="stroke" fill="white">${i + 1}</text>
        <g class="rr-head">
          <path fill="var(--rr-mane)" d="M169 37Q159 20 139 25L145 31Q131 32 122 27 122 39 134 42L114 47Q122 57 134 55L120 64Q144 69 157 51Z"/>
          <path fill="var(--rr-coat)" d="M140 65L151 39Q143 21 151 11L167 25Q177 13 184 19L181 31Q187 33 195 50C218 49 224 84 195 84Q182 86 166 75L157 74"/>
          <path fill="#ffe2bb" stroke="none" d="M196 53Q207 52 211 65C212 89 177 82 176 70Q179 58 196 53Z"/>
          <path fill="var(--rr-mane)" d="M159 29Q171 16 195 32L189 34 199 44Q181 44 170 33L165 40Z"/>
          <path fill="var(--rr-color)" d="M143 51L148 41Q163 69 193 49L199 53Q177 81 143 51Z"/>
          <circle cx="155" cy="58" r="6" fill="#ffdd48"/>
          <ellipse cx="172" cy="49" rx="5" ry="8" fill="#152142" stroke="none"/>
          <circle cx="173" cy="46" r="2" fill="#fff" stroke="none"/>
          <path d="M201 61L203 63M187 71Q191 77 198 73" stroke-width="3.5"/>
        </g>
      </g>
    </g>
  </svg>`
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const dbText = db => Math.round(db) + ' dBFS'
const seconds = ms => Math.max(0, ms / 1000).toFixed(1) + '초'
const meters = team => team.distance.toFixed(1) + ' m'
const meter = '<div class="rr-meter" aria-hidden="true"><i></i></div>'

function headline(panel, text) {
  const title = panel.querySelector('h1')
  if (title.textContent === text) return
  title.textContent = text
  title.classList.toggle('rr-long', text.length > 10)
}

function updateMeter(node, power) {
  node.querySelector('.rr-meter i').style.transform = 'scaleX(' + clamp(power, 0, 1) + ')'
}

// 재생 속도만 조절해 음량이 바뀔 때도 달리기 동작이 이어집니다.
function gallop(node, active, team) {
  const running = active && team.connected && team.power > 0
  node.classList.toggle('rr-moving', running)
  if (running) {
    const art = node.querySelector('.rr-horse')
    for (const anim of art.getAnimations({ subtree: true })) {
      anim.updatePlaybackRate(0.85 + 1.45 * team.power)
    }
  }
}

function lobby(ctx, state) {
  const blocks = state.tokens.slice(0, state.count).map((key, i) => `
    <article class="rr-ticket rr-team-${i}">
      <header>${horse(i)}<h3>${i + 1}팀</h3></header>
      <p class="rr-label"></p>
      <img class="rr-qr" src="${ctx.qr(location.origin + '/mic#' + key)}" alt="${i + 1}팀 마이크 연결 QR 코드">
      <div class="rr-status"></div>${meter}
    </article>`).join('')
  return `<h1>달려라, 우리 팀!</h1>
    <p class="rr-hint">팀장 한 분씩 QR을 찍고 마이크를 켜 주세요. 보정하는 2초 동안은 조용히!</p>
    <div class="rr-tickets">${blocks}</div>
    <div class="rr-tools">
      <button type="button" data-race="rotate" title="현재 휴대폰 연결을 모두 해제하고 새 코드 발급">QR 다시 발급</button>
      <button type="button" data-race="start" class="rr-main" disabled>경기 시작</button>
    </div>
    <p class="rr-note">휴대폰을 팀 가운데에 놓아 주세요. 12초 동안 응원 소리로 가장 멀리 달리면 승리!</p>`
}

function track(count) {
  return `<div class="rr-top"><h1></h1><div class="rr-time"></div></div>
    <div class="rr-track">
      ${Array.from({ length: count }, (_, i) => `
        <article class="rr-lane rr-team-${i}">
          <div class="rr-stats">
            <div><h3>${i + 1}팀</h3><strong></strong></div>
            <p class="rr-label"></p>${meter}
            <div><span></span><span></span></div>
          </div>
          <div class="rr-path">
            <div class="rr-sprint"><div class="rr-runner">${horse(i)}</div></div>
          </div>
        </article>`).join('')}
      <div class="rr-count" aria-live="polite"></div>
    </div>
    <div class="rr-tools">
      <button type="button" data-race="resetRace">다시 준비</button>
      <p class="rr-legend"></p>
    </div>`
}

function raceHeadline(race, names) {
  if (race.phase === 'countdown') return '출발 준비!'
  if (race.phase === 'running') return '달려라, 우리 팀!'
  if (!race.winners.length) return '응원 기록이 없어요!'
  const teams = race.winners.map(i => teamLabel(names, i)).join(', ')
  return teams + (race.winners.length > 1 ? ' 공동 우승!' : ' 우승!')
}

function updateTrack(panel, race, names) {
  const live = race.phase === 'running'
  const finished = race.phase === 'finished'
  const countdown = panel.querySelector('.rr-count')
  countdown.hidden = race.phase !== 'countdown'
  const count = String(Math.max(1, Math.ceil(race.remaining / 1000)))
  if (!countdown.hidden && count !== countdown.textContent) countdown.textContent = count
  headline(panel, raceHeadline(race, names))
  panel.querySelector('.rr-time').textContent = finished ? '경기 종료' : live ? seconds(race.remaining) : '12초 경기'
  panel.querySelector('.rr-legend').textContent = finished
    ? race.winners.length ? '1위의 거리를 100 m로 환산한 최종 기록입니다.' : '마이크 연결과 음량을 확인하고 다시 도전해 주세요.'
    : '팀 이름이나 번호를 외쳐 주세요! 응원이 커질수록 더 빨리 달립니다.'
  const reset = panel.querySelector('[data-race="resetRace"]')
  reset.textContent = finished ? '다시 준비' : '경기 중단'
  panel.querySelectorAll('.rr-lane').forEach((lane, i) => {
    const team = race.teams[i]
    const rank = 1 + race.teams.filter(other => other.distance > team.distance).length
    const winner = finished && race.winners.includes(i)
    lane.classList.toggle('rr-winner', winner)
    gallop(lane, live, team)
    lane.querySelector('strong').textContent = team.distance > 0 ? rank + '위' : finished ? '무기록' : '대기'
    const fields = lane.querySelectorAll('.rr-stats span')
    fields[0].textContent = finished ? (winner ? '우승' : team.distance ? '완주' : '기록 없음') : team.connected ? dbText(team.db) : '연결 끊김'
    fields[1].textContent = meters(team)
    lane.querySelector('.rr-runner').style.setProperty('--rr-pos', clamp(team.distance, 0, 100) + '%')
    updateMeter(lane, finished ? team.distance / 100 : team.power)
  })
}

export function mountRace(el, ctx) {
  const panel = document.createElement('section')
  panel.className = 'rr-board'
  el.replaceChildren(panel)
  let current = ctx.state
  let key = ''
  let busy = false
  let disposed = false

  function update(state) {
    if (disposed) return
    current = state
    const { count, race, teamNames } = state
    if (!race || !state.tokens) {
      if (key !== 'expired') {
        key = 'expired'
        panel.innerHTML = '<h1>운영진 로그인이 필요합니다</h1><button type="button" class="rr-main" data-race="login">다시 로그인</button>'
      }
      return
    }
    const idle = race.phase === 'idle'
    const view = idle ? 'lobby' + count + state.tokens.join('.') : 'track' + count
    if (view !== key) {
      key = view
      panel.style.setProperty('--rr-count', count)
      panel.classList.toggle('rr-prep', idle)
      panel.innerHTML = idle ? lobby(ctx, state) : track(count)
    }
    panel.classList.toggle('rr-named', Boolean(teamNames?.some(Boolean)))
    panel.querySelectorAll('.rr-label').forEach((label, i) => {
      const name = teamNames?.[i] || ''
      if (label.textContent === name) return
      label.textContent = name
      if (idle) label.parentElement.querySelector('.rr-qr').alt = teamLabel(teamNames, i) + ' 마이크 연결 QR 코드'
    })
    if (race.phase === 'countdown') {
      const beats = Math.ceil(race.remaining / 1000)
      if (beats > 0 && panel.dataset.beat !== String(beats)) {
        panel.dataset.beat = beats
        ctx.tone?.()
      }
    } else {
      delete panel.dataset.beat
      if (race.phase === 'finished' && panel.dataset.phase === 'running' && race.winners.length) {
        ctx.tone?.()
      }
    }
    panel.dataset.phase = race.phase
    if (idle) {
      panel.querySelectorAll('.rr-ticket').forEach((ticket, i) => {
        const team = race.teams[i]
        ticket.classList.toggle('rr-connected', team.connected)
        ticket.querySelector('.rr-status').textContent = team.connected ? '연결 완료  ' + dbText(team.db) : '연결 대기'
        updateMeter(ticket, team.connected ? team.power : 0)
      })
      const ready = race.teams.filter(t => t.connected).length
      const start = panel.querySelector('[data-race="start"]')
      start.disabled = busy || ready !== count
      start.textContent = ready === count ? '경기 시작!' : '마이크 연결 ' + ready + ' / ' + count
    } else {
      updateTrack(panel, race, teamNames)
    }
    panel.querySelectorAll('[data-race]:not([data-race="start"])').forEach(b => { b.disabled = busy })
  }

  async function run(type) {
    if (disposed || busy || !current.race) return
    busy = true
    update(current)
    try {
      await ctx.command(type)
    } catch (error) {
      if (!disposed) ctx.toast(error.message)
    } finally {
      busy = false
      update(current)
    }
  }
  panel.onclick = event => {
    const type = event.target.closest('[data-race]')?.dataset.race
    if (!type || busy) return
    if (type === 'login') return ctx.go('race')
    if (type === 'rotate') {
      return ctx.confirmAction('QR 코드를 다시 발급할까요?', '연결된 휴대폰이 모두 해제됩니다.', '다시 발급', () => run(type))
    }
    if (type === 'resetRace' && current.race.phase !== 'finished') {
      return ctx.confirmAction('진행 중인 경기를 중단할까요?', '휴대폰 연결은 유지하고 준비 화면으로 돌아갑니다.', '경기 중단', () => run(type))
    }
    return run(type)
  }
  update(ctx.state)
  const unsubscribe = ctx.onState(update)
  return () => {
    disposed = true
    unsubscribe()
    panel.remove()
  }
}

// 휴대폰에서만 소리를 분석합니다. 서버에는 두 음량 수치만 보냅니다.
function readDb(analyser, samples) {
  analyser.getFloatTimeDomainData(samples)
  let sum = 0
  for (const sample of samples) sum += sample * sample
  return clamp(10 * Math.log10(sum / samples.length), -85, 0)
}

const messageFor = {
  NotAllowedError: '브라우저의 사이트 설정에서 마이크 접근을 허용한 뒤 다시 시작해 주세요.',
  NotFoundError: '사용할 마이크가 없습니다. 휴대폰의 마이크 설정을 확인해 주세요.',
  NotReadableError: '사용 중인 마이크를 열 수 없습니다. 통화나 녹음을 종료하고 다시 시도해 주세요.',
  SecurityError: '기본 브라우저에서 HTTPS 주소로 열고 마이크를 허용해 주세요.'
}

export function mountMic(el) {
  const token = location.hash.slice(1)
  const panel = document.createElement('section')
  panel.className = 'rr-phone rr-intro'
  panel.innerHTML = `
    <h1>달려라, 우리 팀!</h1>
    <div class="rr-dial">
      <div class="rr-scene">
        <svg viewBox="0 0 280 165" aria-hidden="true" fill="none" stroke="#152142" stroke-width="6" stroke-linejoin="round" stroke-linecap="round">
          <g transform="rotate(24 140 90)">
            <path d="M125 87L129 144Q140 155 151 144L155 87Z" fill="#f6576f"/>
            <circle cx="140" cy="64" r="42" fill="white"/>
            <path d="M101 71H179Q172 102 140 105T101 71" fill="#bdcced" stroke="none"/>
            <rect x="93" y="57" width="94" height="13" fill="#82b4ff" rx="6"/>
            <path d="M133 41H135M149 41H151M140 116V124" stroke-width="8"/>
          </g>
          <path d="M69 52L47 43M67 82L40 87M80 109L66 126M220 84L238 91M202 113L216 129"/>
          <path d="M217 16Q218 34 235 36Q221 40 217 57Q213 39 198 36Q214 31 217 16Z" fill="white" stroke-width="4"/>
        </svg>
      </div>
      <div class="rr-readout">
        <h2 role="status"></h2><div class="rr-number"></div>${meter}
        <div class="rr-phone-db"></div>
        <p class="rr-guidance"></p>
        <button class="rr-main" type="button">마이크 시작</button>
      </div>
    </div>
    <p class="rr-note">음성은 녹음하거나 보내지 않습니다.<br>음량 수치만 경기 화면에 보냅니다.</p>`
  el.replaceChildren(panel)
  const find = selector => panel.querySelector(selector)
  const button = find('button')
  const Audio = window.AudioContext || window.webkitAudioContext
  let session = null
  let index = null

  function status(title, note, detail = '') {
    if (find('h2').textContent !== title) find('h2').textContent = title
    find('.rr-number').textContent = detail
    find('.rr-guidance').textContent = note
  }

  function stop(title, note) {
    const old = session
    session = null
    if (old) {
      clearInterval(old.timer)
      clearTimeout(old.retry)
      old.socket?.close()
      old.stream?.getTracks().forEach(track => track.stop())
      old.audio?.close().catch(() => {})
      old.lock?.release().catch(() => {})
    }
    panel.classList.remove('rr-moving', 'rr-recording')
    button.textContent = '마이크 시작'
    find('.rr-phone-db').textContent = ''
    updateMeter(panel, 0)
    status(title, note)
  }

  function display(data) {
    if (index !== data.index) {
      index = data.index
      panel.classList.remove('rr-intro', 'rr-team-0', 'rr-team-1', 'rr-team-2', 'rr-team-3')
      panel.classList.add('rr-team-' + index)
      find('.rr-scene').innerHTML = horse(index)
    }
    headline(panel, teamLabel(data.teamNames, index) + ' 달려라!')
    const team = data.team
    gallop(panel, data.phase === 'running', team)
    updateMeter(panel, team.power)
    if (data.phase === 'countdown') {
      status('출발 준비!', '신호에 맞춰 팀을 응원해 주세요!', Math.max(1, Math.ceil(data.remaining / 1000)))
    } else if (data.phase === 'running') {
      status('응원 중!', '지금까지 ' + meters(team) + ' 달렸어요.', seconds(data.remaining))
    } else if (data.phase === 'finished') {
      const won = data.winners.includes(index)
      const title = won ? data.winners.length > 1 ? '공동 우승!' : '우리 팀 우승!' : team.distance ? '경기 종료!' : '기록이 없어요!'
      status(title, '재경기가 없다면 마이크를 종료해 주세요.', meters(team))
    } else {
      status('연결 완료!', '팀 가운데에 놓고 이 화면을 켜 두세요. 모든 팀이 연결되면 진행자가 시작합니다.')
    }
  }

  function connect(s) {
    if (session !== s) return
    status('연결 중', '잠시만 기다려 주세요.')
    const url = new URL('/ws/mic', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url)
    s.socket = socket
    s.last = performance.now()
    socket.onopen = () => {
      if (session === s && s.socket === socket) socket.send(JSON.stringify({ token }))
    }
    socket.onmessage = event => {
      if (session !== s || s.socket !== socket) return
      const data = JSON.parse(event.data)
      if (data.type !== 'mic') return
      s.last = performance.now()
      s.failures = 0
      display(data)
    }
    socket.onclose = event => {
      if (session !== s || s.socket !== socket) return
      s.socket = null
      if (event.code === 4001) return stop('만료된 QR 코드', '경기 화면에서 새 QR 코드를 다시 찍어 주세요.')
      if (event.code === 4002) return stop('중복 연결', '한 팀에 휴대폰 한 대만 연결해 주세요.')
      if (++s.failures > 6) return stop('연결 실패', '인터넷 연결을 확인한 후 다시 시작해 주세요.')
      panel.classList.remove('rr-moving')
      status('다시 연결 중', '인터넷 연결을 확인해 주세요. 자동으로 다시 시도합니다.')
      s.retry = setTimeout(() => connect(s), 900 * Math.min(3, s.failures))
    }
  }

  async function start() {
    const s = { failures: 0 }
    session = s
    panel.classList.add('rr-recording')
    button.textContent = '마이크 종료'
    status('마이크 준비 중', '마이크 접근을 허용해 주세요.')
    try {
      s.audio = new Audio()
      const resumed = s.audio.resume().catch(() => {})
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false
      })
      if (session !== s) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      s.stream = stream
      await resumed
      if (session !== s) return
      if (s.audio.state !== 'running') return stop('마이크 일시 중지', '화면을 켜고 마이크를 다시 시작해 주세요.')
      stream.getAudioTracks()[0].onended = () => {
        if (session === s) stop('마이크 연결 해제', '마이크를 다시 시작해 주세요.')
      }
      const analyser = s.audio.createAnalyser()
      analyser.fftSize = 4096
      const samples = new Float32Array(analyser.fftSize)
      s.audio.createMediaStreamSource(stream).connect(analyser)
      const room = []
      const began = performance.now()
      s.timer = setInterval(() => {
        const db = Math.round(readDb(analyser, samples) * 10) / 10
        find('.rr-phone-db').textContent = dbText(db)
        const now = performance.now()
        if (s.floor == null) {
          room.push(db)
          const elapsed = now - began
          status('주변 소음 보정 중', '잠시 조용히 기다려 주세요.', seconds(2000 - elapsed))
          updateMeter(panel, elapsed / 2000)
          if (elapsed < 2000 || room.length < 15) return
          room.sort((a, b) => a - b)
          s.floor = room[Math.floor(room.length / 2)]
          updateMeter(panel, 0)
          connect(s)
          return
        }
        if (s.socket && now - s.last > 6500) s.socket.close()
        if (s.socket?.readyState === WebSocket.OPEN && s.socket.bufferedAmount < 1024) {
          s.socket.send(JSON.stringify({ db, floor: s.floor }))
        }
      }, 100)
      if (navigator.wakeLock) {
        try {
          const lock = await navigator.wakeLock.request('screen')
          if (session === s) s.lock = lock
          else await lock.release()
        } catch { /* 화면 잠금 방지를 지원하는 환경에서만 사용합니다. */ }
      }
    } catch (err) {
      if (session === s) stop('마이크를 확인해 주세요', messageFor[err.name] || 'Safari 또는 Chrome에서 다시 시도해 주세요.')
    }
  }

  if (!token) {
    button.hidden = true
    status('QR 코드를 찍어 주세요', '경기 화면에서 우리 팀 QR 코드를 찍어 주세요.')
  } else if (!navigator.mediaDevices?.getUserMedia || !Audio || !window.isSecureContext) {
    button.hidden = true
    status('브라우저를 확인해 주세요', 'Safari 또는 Chrome에서 HTTPS 주소로 열어 주세요.')
  } else {
    status('응원 준비!', '마이크를 켜면 2초간 주변 소음을 측정합니다. 잠시 조용히 해 주세요.')
  }
  const leave = () => stop('마이크 꺼짐', '다시 연결하려면 마이크를 켜 주세요.')
  button.onclick = () => session ? leave() : start()
  window.addEventListener('pagehide', leave)
  return () => {
    window.removeEventListener('pagehide', leave)
    leave()
    panel.remove()
  }
}
