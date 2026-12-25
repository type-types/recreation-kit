import {showReady} from './ready.js'
import { normalizeTeamNames } from './teamname.js'

// 원본은 기기에서만 열고, 화면에 그린 사진 한 장을 JPEG로 전송합니다.
async function compressPhoto(file) {
  const url = URL.createObjectURL(file)
  const image = new Image()
  const canvas = document.createElement('canvas')
  try {
    if (file.type === 'image/svg+xml') throw Error()
    image.src = url
    await image.decode()
    const side = Math.max(image.naturalWidth, image.naturalHeight)
    const scale = Math.min(1, 1000 / side)
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const graphics = canvas.getContext('2d')
    graphics.fillStyle = 'white'
    graphics.fillRect(0, 0, canvas.width, canvas.height)
    graphics.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of [.9, .76, .6, .42, .25]) {
      const result = canvas.toDataURL('image/jpeg', quality)
      if (result.startsWith('data:image/jpeg;base64,') && result.length <= 280 * 1024 * 4 / 3) return result
    }
    throw Error()
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0
  }
}

const photoIcon = `<svg viewBox="0 0 74 60" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
  <g transform="rotate(-8 36 30)">
    <rect x="8" y="10" width="52" height="41" rx="6" fill="var(--surface,white)"/>
    <path d="M9 40l12-11 12 11 9-8 17 13"/>
    <circle cx="36" cy="23" r="5" fill="var(--color)"/>
  </g>
  <circle cx="58" cy="17" r="13" fill="var(--surface,white)"/><path d="M58 11v12m-6-6h12"/>
</svg>`

function conflictSection(key) {
  const kind = key === 'photo' ? '사진' : '이름'
  return `<div class="join-conflict" data-key="${key}" hidden>
    <div role="alert"><img alt="팀원이 저장한 사진" hidden><span></span></div>
    <button type="button" data-use="latest">팀원 ${kind} 사용</button>
    <button type="button" data-use="mine">내 ${kind} 유지</button>
  </div>`
}

// 같은 QR로 다시 들어와도 선택한 이름을 이어서 사용합니다.
function deviceFor(token) {
  const id = crypto.randomUUID()
  if (token.length !== 36) return id
  const key = 'recreation-join-' + token.slice(0, 18)
  for (const store of ['localStorage', 'sessionStorage']) {
    try {
      const saved = window[store].getItem(key)
      if (/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(saved)) return saved
      window[store].setItem(key, id)
      break
    } catch {}
  }
  return id
}

export function mountJoin(el, ctx) {
  const token = location.hash.slice(1)
  const device = deviceFor(token)
  const panel = document.createElement('section')
  panel.className = 'join-view'
  panel.innerHTML = `<p class="panel join-notice" role="status">팀 정보를 확인하고 있습니다.</p>
    <form class="panel join-sheet" hidden>
      <header>
        <div class="join-team"><div class="join-mascot"></div><h1></h1></div>
        <div class="join-clock"><span>남은 시간</span><time id="join-time" role="timer"></time></div>
      </header>
      <div class="join-fields join-chooser" hidden>
        <h2>본인 이름을 선택해 주세요</h2>
        <div class="join-members"></div>
        <p class="join-error" role="alert"></p>
        <p class="join-hint">이름을 선택하면 팀 이름과 사진을 등록할 수 있습니다.</p>
      </div>
      <div class="join-fields join-editor" hidden>
        <div class="join-identity"><b class="join-self"></b><button type="button" id="join-release">다시 선택</button></div>
        <label for="join-name">팀 이름 <small id="join-count"></small></label>
        <input id="join-name" type="text" name="team" placeholder="팀 이름을 입력해 주세요" maxlength="40" autocomplete="off" enterkeyhint="done" aria-describedby="join-count">
        ${conflictSection('name')}
        <div class="join-photo-label">팀 사진 <small id="join-image-state"></small></div>
        <input id="join-file" type="file" accept="image/*" aria-label="팀 사진 선택" hidden>
        <button type="button" class="join-photo">
          <img alt="우리 팀 사진" hidden>
          <span>${photoIcon}<span>사진 선택</span></span>
        </button>
        ${conflictSection('photo')}
        <p class="join-error" role="alert"></p>
        <button class="btn yellow" type="submit" id="join-save">저장하기</button>
        <p class="join-hint" role="status"></p>
      </div>
    </form>`
  el.replaceChildren(panel)
  const find = selector => panel.querySelector(selector)
  const form = find('form')
  const notice = find('.join-notice')
  const name = find('#join-name')
  const photo = find('.join-photo')
  const file = find('#join-file')
  const preview = find('.join-photo img')
  const save = find('#join-save')
  const chooser = find('.join-chooser')
  const editor = find('.join-editor')
  const memberList = find('.join-members')
  const release = find('#join-release')
  const selectionError = chooser.querySelector('.join-error')
  const chooserHint = chooser.querySelector('.join-hint')
  const choosePrompt = chooserHint.textContent
  const error = editor.querySelector('.join-error')
  const clock = find('#join-time')
  const hint = editor.querySelector('.join-hint')
  let data, draft = {}, request, timer, seconds, ownership = 0
  let saving = false, preparing = false, stopped = false

  function tick() {
    if (!data || stopped) return
    const left = Math.max(0, Math.ceil((data.endsAt - data.now - (Date.now() - data.received)) / 1000))
    if (left === seconds) return
    seconds = left
    clock.textContent = [Math.floor(left / 60), left % 60].map(n => String(n).padStart(2, '0')).join(':')
    clock.classList.toggle('ending', left <= 30)
    find('.join-clock span').textContent = left ? '남은 시간' : '공개 대기'
  }

  // 공개 신호를 받으면 서버에 확정된 내용만 다시 읽습니다.
  let socket, reconnect, notified = false, replay = false
  function connect() {
    if (stopped || document.hidden || !data || socket) return
    clearTimeout(reconnect)
    socket = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws/naming')
    socket.onopen = () => socket.send(JSON.stringify({ token }))
    socket.onmessage = event => {
      const msg = JSON.parse(event.data)
      if (msg.type === 'closed') return unavailable('팀 등록이 종료되었습니다.')
      if (msg.type !== 'published') return
      if (data.phase === 'published' && !msg.replay) return
      replay = replay || Boolean(msg.replay)
      notified = true
      sync()
    }
    socket.onclose = event => {
      socket = null
      if (stopped) return
      if (event.code === 4001) return sync()
      if (!document.hidden) reconnect = setTimeout(connect, 2400)
    }
  }
  function disconnect() {
    clearTimeout(reconnect)
    if (socket) {
      socket.onclose = socket.onopen = socket.onmessage = null
      socket.close()
      socket = null
    }
  }

  const ticker = setInterval(tick, 250)
  function stop() {
    stopped = true
    disconnect()
    clearInterval(ticker)
    clearTimeout(timer)
    request?.abort()
  }
  function unavailable(message) {
    stop()
    document.getElementById('popup')?.close()
    panel.replaceChildren(notice)
    notice.hidden = false
    notice.textContent = message
  }

  function chooseMember() {
    const occupied = data.members.some(member => member.claimed)
    chooserHint.textContent = occupied ? '내 이름이 이미 선택됐다면 운영진에게 해제를 요청해 주세요.' : choosePrompt
    data.members.forEach(({ name, claimed }, i) => {
      let button = memberList.children[i]
      if (!button) {
        button = document.createElement('button')
        button.type = 'button'
        button.dataset.claim = i
        button.innerHTML = '<span></span><small>사용 중</small>' + ctx.icon('arrow')
        button.querySelector('span').textContent = name
        button.onclick = () => sync({ claim: i })
        memberList.append(button)
      }
      button.disabled = claimed || saving
      button.classList.toggle('taken', claimed)
      button.querySelector('small').hidden = !claimed
    })
  }
  release.onclick = () => {
    if (saving || stopped || preparing || data.self < 0) return
    const previous = ownership
    const note = draft.name || draft.photo
      ? '저장하지 않은 변경 사항은 사라집니다. 팀에 저장한 정보는 유지됩니다.'
      : '선택했던 이름이 해제되고 다른 팀원이 선택할 수 있습니다. 팀에 저장한 정보는 유지됩니다.'
    ctx.confirmAction('본인 이름을 다시 선택할까요?', note, '다시 선택', () => {
      if (!stopped && previous === ownership) return sync({ release: data.self })
    })
  }

  function conflict(key) {
    const box = find('[data-key=' + key + ']')
    box.hidden = !draft[key] || draft[key].version === data[key + 'Version']
    if (box.hidden) return false
    const otherPhoto = box.querySelector('img')
    if (key === 'photo') {
      otherPhoto.hidden = false
      if (otherPhoto.src !== data.photo) otherPhoto.src = data.photo
    }
    box.querySelector('span').textContent = key === 'photo'
      ? '다른 팀원이 이 사진을 저장했습니다.'
      : '팀원이 저장한 이름은 “' + data.name + '”입니다.'
    return true
  }

  function render() {
    if (stopped || data.phase === 'published') return
    form.dataset.phase = data.phase
    const choosing = data.self < 0
    chooser.hidden = !choosing
    editor.hidden = choosing
    if (choosing) {
      save.disabled = true
      chooseMember()
      return
    }
    find('.join-self').textContent = data.members[data.self]?.name || ''
    release.disabled = saving || preparing
    const value = draft.name?.value ?? data.name
    const src = draft.photo?.value ?? data.photo
    if (name.value !== value) name.value = value
    if (src && preview.src !== src) preview.src = src
    preview.hidden = !src
    photo.classList.toggle('has-photo', Boolean(src))
    find('.join-photo span span').textContent = preparing ? '사진 준비 중' : src ? '사진 바꾸기' : '사진 선택'
    const by = author => author ? author + ' 등록' : '등록 완료'
    find('#join-image-state').textContent = draft.photo ? '저장 전' : data.photo ? by(data.photoBy) : ''
    find('#join-count').textContent = draft.name || !data.name
      ? (draft.name ? '저장 전  ' : '') + Array.from(value.normalize('NFC')).length + ' / 10'
      : by(data.nameBy)
    name.readOnly = saving
    photo.disabled = saving || preparing
    save.disabled = saving || preparing || (!draft.photo && !draft.name)
    const nameConflict = conflict('name')
    const photoConflict = conflict('photo')
    if (nameConflict || photoConflict) save.disabled = true
    save.textContent = saving ? '저장 중' : !draft.name && !draft.photo && (data.photo || data.name) ? '저장 완료' : '저장하기'
    hint.textContent = draft.name || draft.photo ? '저장하면 같은 팀원에게 바로 보입니다.' :
        data.photo && data.name ? '공개 전까지 팀원 누구나 수정할 수 있습니다.' :
        data.name ? '팀원 누구나 사진을 추가할 수 있습니다.' :
        data.photo ? '팀원 누구나 팀 이름을 정할 수 있습니다.' : '팀원끼리 이름과 사진을 나눠서 등록해도 됩니다.'
  }

  function receive(state, change) {
    if (state.phase === 'published') {
      const animate = data?.phase !== 'published' || replay
      data = { ...data, ...state }
      notified = replay = false
      clearInterval(ticker)
      ownership++
      draft = {}
      document.getElementById('popup')?.close()
      if (animate) showReady(panel, ctx, data)
      else find('.ready-name bdi').textContent = data.name
      connect()
      return
    }
    if (!data) {
      form.classList.add('c' + state.index)
      find('h1').textContent = (state.index + 1) + '팀'
      find('.join-mascot').innerHTML = ctx.mascot(state.index)
      notice.hidden = true
      form.hidden = false
    }
    const changed = data && (data.self !== state.self ||
      data.members[data.self]?.claimVersion !== state.members[state.self]?.claimVersion)
    if (changed) document.getElementById('popup')?.close()
    if (changed) {
      ownership++
      draft = {}
      preparing = false
      error.textContent = ''
      if (change?.release === undefined && data.self >= 0 && state.self < 0) {
        selectionError.textContent = '선택이 해제되었습니다. 본인 이름을 다시 선택해 주세요.'
      } else selectionError.textContent = ''
      name.value = ''
      preview.removeAttribute('src')
      window.scrollTo(0, 0)
    }
    data = { ...data, ...state, received: Date.now() }
    if (change) draft = {}
    for (const key of ['name', 'photo']) {
      if (draft[key]?.value === data[key]) delete draft[key]
    }
    tick()
    connect()
    render()
  }

  // 한 번에 하나만 요청해 이전 조회 응답이 저장 결과를 덮지 않게 합니다.
  async function sync(change) {
    if (stopped || saving || (!change && (request || document.hidden))) return
    clearTimeout(timer)
    request?.abort()
    const current = new AbortController()
    request = current
    const timeout = setTimeout(() => current.abort(), 15000)
    let retry = 2000
    notified = false
    if (change) {
      saving = true
      render()
    }
    try {
      const response = await fetch('/api/team', {
        method: 'POST', signal: current.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, device, knownPhotoVersion: data?.photoVersion, ...change })
      })
      const result = await response.json()
      if (current !== request || stopped) return
      if (selectionError.dataset.offline) {
        selectionError.textContent = ''
        delete selectionError.dataset.offline
      }
      if (response.status === 410) return unavailable('팀 등록이 종료되었습니다. 진행 화면의 새 QR 코드를 스캔해 주세요.')
      if (!response.ok) {
        const message = result.error || '다시 시도해 주세요.'
        if (data?.self < 0) selectionError.textContent = message
        else error.textContent = message
        if (response.status === 409) {
          error.dataset.temporary = '1'
          retry = 0
        }
        if (!data) notice.textContent = message
        return
      }
      if (change || error.dataset.temporary) error.textContent = ''
      delete error.dataset.temporary
      receive(result, change)
    } catch {
      if (current !== request || stopped) return
      if (!data) notice.textContent = '연결을 다시 시도하고 있습니다.'
      else if (data.self < 0) {
        selectionError.dataset.offline = '1'
        selectionError.textContent = '연결이 불안정합니다. 잠시 후 다시 선택해 주세요.'
      }
      else {
        error.dataset.temporary = '1'
        error.textContent = change ? '저장 여부를 확인할 수 없습니다. 연결 후 다시 확인해 주세요.' : '연결을 다시 시도하고 있습니다.'
      }
    } finally {
      clearTimeout(timeout)
      if (request === current) {
        request = null
        saving = false
        if (!stopped) {
          if (change && data) render()
          if (notified || replay || data?.phase !== 'published') {
            const delay = notified ? 0 : data?.self < 0 ? Math.min(retry, 1200) : retry
            timer = setTimeout(() => sync(), delay)
          }
        }
      }
    }
  }

  function edit(key, value, version) {
    if (value === data[key]) delete draft[key]
    else draft[key] = { value, version: draft[key]?.version ?? version }
    error.textContent = ''
    render()
  }
  name.oninput = () => edit('name', name.value, data.nameVersion)
  let picker
  photo.onclick = () => {
    picker = ownership
    file.click()
  }
  file.onchange = async () => {
    const selected = file.files[0]
    file.value = ''
    const changed = picker !== undefined && picker !== ownership
    picker = undefined
    if (!selected || stopped || saving || preparing || changed || data.self < 0) return
    const current = ownership
    const version = data.photoVersion
    preparing = true
    render()
    try {
      const value = await compressPhoto(selected)
      if (!stopped && current === ownership) edit('photo', value, version)
    } catch {
      if (!stopped && current === ownership) error.textContent = '사진을 열 수 없습니다. JPG 또는 PNG 사진을 선택해 주세요.'
    } finally {
      if (current === ownership) {
        preparing = false
        render()
      }
    }
  }
  form.onclick = e => {
    const choice = e.target.dataset.use
    if (!choice || stopped || saving) return
    const key = e.target.closest('[data-key]').dataset.key
    if (choice === 'latest') delete draft[key]
    else draft[key].version = data[key + 'Version']
    error.textContent = ''
    render()
  }
  form.onsubmit = e => {
    e.preventDefault()
    if (save.disabled || stopped || data.self < 0) return
    const change = { member: data.self }
    if (draft.name) {
      const values = Array(data.index + 1).fill('')
      values[data.index] = draft.name.value
      const checked = normalizeTeamNames(values, values.length)
      if (!checked.teamNames?.[data.index]) {
        error.textContent = checked.error || '팀 번호와 다른 이름을 입력해 주세요.'
        name.focus()
        return
      }
      change.name = checked.teamNames[data.index]
      change.nameVersion = draft.name.version
    }
    if (draft.photo) {
      change.photo = draft.photo.value
      change.photoVersion = draft.photo.version
    }
    error.textContent = ''
    sync(change)
  }

  const refresh = () => {
    if (!document.hidden) {connect(); sync()}
  }
  const reload = () => location.reload()
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('online', refresh)
  window.addEventListener('hashchange', reload)
  window.addEventListener('pagehide', disconnect)
  window.addEventListener('pageshow', refresh)
  if (!token) unavailable('진행 화면에서 우리 팀의 QR 코드를 스캔해 주세요.')
  else sync()
  return () => {
    stop()
    document.removeEventListener('visibilitychange', refresh)
    window.removeEventListener('online', refresh)
    window.removeEventListener('hashchange', reload)
    window.removeEventListener('pagehide', disconnect)
    window.removeEventListener('pageshow', refresh)
    panel.remove()
  }
}
