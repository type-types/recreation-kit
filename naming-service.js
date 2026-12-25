import { normalizeTeamNames } from './public/teamname.js'
import { maxPlayers } from './public/limits.js'

const duration = 5 * 60 * 1000
const photoPrefix = 'data:image/jpeg;base64,'
export const maxPhotoText = 300 * 1024 / 3 * 4 + photoPrefix.length
const invalid = error => ({ status: 400, error })
const conflict = error => ({ status: 409, error })
const deviceId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

export function validRoster(members, count) {
  if (![2,3,4].includes(count) || !Array.isArray(members) || members.length !== count) return false
  const maxPerTeam = Math.ceil(maxPlayers / count)
  if (members.some(group => !Array.isArray(group) || !group.length || group.length > maxPerTeam)) return false
  const sizes = members.map(group => group.length)
  const names = members.flat()
  if (names.length > maxPlayers || Math.max(...sizes) - Math.min(...sizes) > 1) return false
  const valid = names.every(name => typeof name === 'string' && name.trim() &&
    Array.from(name).length <= 10 && !/[<>\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(name))
  return valid && new Set(names.map(name => name.trim().normalize('NFC').replace(/\s+/g, ' '))).size === names.length
}

// 브라우저에서 축소한 JPEG만 받습니다. 헤더의 실제 가로와 세로 크기도 확인합니다.
function jpeg(photo) {
  if (typeof photo !== 'string' || !photo.startsWith(photoPrefix)) return false
  const encoded = photo.slice(photoPrefix.length)
  let bytes
  try { bytes = atob(encoded) } catch { return false }
  if (btoa(bytes) !== encoded) return false
  const word = at => bytes.charCodeAt(at) * 256 + bytes.charCodeAt(at + 1)
  if (word(0) !== 0xffd8 || word(bytes.length - 2) !== 0xffd9) return false
  let frame = false
  for (let i = 2; i < bytes.length - 2;) {
    const marker = word(i)
    const length = word(i + 2)
    const next = i + 2 + length
    if (marker < 0xff00 || length < 2 || next > bytes.length - 2) return false
    if (marker === 0xffc0 || marker === 0xffc2) {
      const height = word(i + 5)
      const width = word(i + 7)
      if (frame || length < 11 || !(width && height) || Math.max(width, height) > 1600) return false
      frame = true
    } else if (marker === 0xffda) {
      return frame && length >= 8 && next < bytes.length - 2
    }
    i = next
  }
  return false
}

// 팀별 제출물은 점수 및 경주 상태와 별도로 저장하고, 공개 시점에 팀명만 공유합니다.
export class NamingService {
  constructor(sql) {
    this.sql = sql
    sql.exec(`
      CREATE TABLE IF NOT EXISTS naming (
        id INTEGER PRIMARY KEY, round TEXT NOT NULL, endsAt INTEGER NOT NULL, phase TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS entries (
        team INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL DEFAULT '', nameVersion INTEGER NOT NULL DEFAULT 0,
        photo TEXT NOT NULL DEFAULT '', photoVersion INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS naming_members (
        team INTEGER NOT NULL, slot INTEGER NOT NULL, label TEXT NOT NULL, device TEXT,
        wroteName INTEGER NOT NULL DEFAULT 0, wrotePhoto INTEGER NOT NULL DEFAULT 0,
        claimVersion INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (team, slot), UNIQUE (team, device)
      );
    `)
  }

  current() {
    return this.sql.exec('SELECT round, endsAt, phase FROM naming WHERE id=1').toArray()[0]
  }

  subscription(token) {
    if (typeof token !== 'string' || token.length !== 36) return
    return this.sql.exec('SELECT round, phase FROM naming WHERE id=1 AND EXISTS (SELECT 1 FROM entries WHERE token=?)', token).toArray()[0]
  }

  clear() {
    this.sql.exec('DELETE FROM naming')
    this.sql.exec('DELETE FROM entries')
    this.sql.exec('DELETE FROM naming_members')
  }

  identities(team, device) {
    const rows = this.sql.exec('SELECT label, device, claimVersion, wroteName, wrotePhoto FROM naming_members WHERE team=? ORDER BY slot', team).toArray()
    const members = rows.map(row => ({ name: row.label, claimed: Boolean(row.device), claimVersion: row.claimVersion }))
    const self = device ? rows.findIndex(row => row.device === device) : -1
    const nameBy = rows.find(row => row.wroteName)?.label || ''
    const photoBy = rows.find(row => row.wrotePhoto)?.label || ''
    return { members, self, nameBy, photoBy }
  }

  releaseMember(round, index, member, claimVersion) {
    const current = this.current()
    if (current?.phase !== 'open' || current.round !== round) return conflict('진행 중인 팀명 선정 화면을 확인해 주세요.')
    if (!Number.isInteger(index) || !Number.isInteger(member)) return invalid('팀과 이름을 확인해 주세요.')
    const target = this.identities(index).members[member]
    if (!target?.claimed || (claimVersion !== undefined && claimVersion !== target.claimVersion)) return conflict('선택된 이름을 다시 확인해 주세요.')
    const update = this.sql.exec('UPDATE naming_members SET device=NULL WHERE team=? AND slot=? AND device IS NOT NULL', index, member)
    if (!update.rowsWritten) return conflict('선택된 이름을 다시 확인해 주세요.')
    return this.status()
  }

  clearPublished(round) {
    const current = this.current()
    if (current?.phase !== 'published' || current.round !== round) return conflict('현재 공개된 팀을 확인해 주세요.')
    this.clear()
    return this.status()
  }

  progress() {
    const current = this.current()
    if (current?.phase !== 'open') return null
    const rows = this.sql.exec("SELECT name <> '' AS named, photoVersion FROM entries ORDER BY team").toArray()
    const teams = rows.map(row => ({ hasName: Boolean(row.named), hasPhoto: row.photoVersion > 0 }))
    return { round: current.round, endsAt: current.endsAt, now: Date.now(), teams }
  }

  start(count, members) {
    if (this.current()?.phase === 'open') return conflict('이미 팀명 선정이 진행 중입니다.')
    if (!validRoster(members, count)) return invalid('팀 편성 명단을 확인해 주세요.')
    this.clear()
    this.sql.exec("INSERT INTO naming VALUES (1, ?, ?, 'open')", crypto.randomUUID(), Date.now() + duration)
    for (let i = 0; i < count; i++) {
      this.sql.exec('INSERT INTO entries(team, token) VALUES (?, ?)', i, crypto.randomUUID())
      members[i].forEach((name, slot) => {
        this.sql.exec('INSERT INTO naming_members(team, slot, label) VALUES (?, ?, ?)', i, slot, name)
      })
    }
    return this.status()
  }

  status(teamNames, photos) {
    const current = this.current()
    const now = Date.now()
    if (!current) return { phase: 'idle', round: '', endsAt: 0, now, teams: [] }
    const rows = this.sql.exec('SELECT token, name, photoVersion FROM entries ORDER BY team').toArray()
    const teams = rows.map(({ name, photoVersion }, i) => {
      const { members, nameBy, photoBy } = this.identities(i)
      const hasName = Boolean(current.phase === 'open' ? name : teamNames[i])
      const team = { hasName, hasPhoto: photoVersion > 0, photoVersion, members }
      if (current.phase === 'published') Object.assign(team, { nameBy, photoBy })
      return team
    })
    const status = { ...current, now, teams }
    if (current.phase === 'open') {
      status.tokens = rows.map(row => row.token)
    } else {
      status.teamNames = teamNames
      if (photos === true) status.photos = this.sql.exec('SELECT photo FROM entries ORDER BY team').toArray().map(row => row.photo)
    }
    return status
  }

  close(round, publish) {
    const current = this.current()
    if (current?.phase !== 'open' || current.round !== round) return conflict('진행 중인 팀명 선정 화면을 확인해 주세요.')
    if (!publish) {
      this.clear()
      return this.status()
    }
    const names = this.sql.exec('SELECT name FROM entries ORDER BY team').toArray().map(row => row.name)
    this.sql.exec("UPDATE naming SET phase='published' WHERE id=1")
    return { teamNames: names }
  }

  team({ token, name, photo, nameVersion, photoVersion, knownPhotoVersion, device, claim, release, member }, teamNames) {
    const expired = { status: 410, error: '팀 등록 QR 코드가 만료되었습니다. 화면의 새 QR 코드를 스캔해 주세요.' }
    if (typeof token !== 'string' || token.length !== 36) return expired
    const current = this.current()
    if (!current) return expired
    const entry = this.sql.exec('SELECT team, name, nameVersion, photoVersion FROM entries WHERE token=?', token).toArray()[0]
    if (!entry) return expired
    const index = entry.team
    const editName = name !== undefined
    const editPhoto = photo !== undefined
    const edit = editName || editPhoto
    const select = claim !== undefined
    const deselect = release !== undefined
    const validDevice = typeof device === 'string' && deviceId.test(device)
    let identity = this.identities(index, validDevice ? device : null)
    if (edit || select || deselect) {
      if (current.phase !== 'open') return conflict('팀명 선정이 종료되었습니다.')
      if (!validDevice) return conflict('본인 이름을 다시 선택해 주세요.')
      if (Number(edit) + Number(select) + Number(deselect) > 1) return invalid('이름을 먼저 선택해 주세요.')
    }
    if (select) {
      if (!Number.isInteger(claim) || !identity.members[claim]) return conflict('명단에서 본인 이름을 선택해 주세요.')
      if (identity.self !== claim) {
        if (identity.self >= 0) return conflict('이미 이름을 선택했습니다.')
        if (identity.members[claim].claimed) return conflict('다른 휴대폰에서 선택한 이름입니다.')
        this.sql.exec('UPDATE naming_members SET device=?, claimVersion=claimVersion+1 WHERE team=? AND slot=?', device, index, claim)
      }
    }
    if (deselect) {
      if (identity.self < 0 || identity.self !== release) return conflict('본인이 선택한 이름만 해제할 수 있습니다.')
      this.sql.exec('UPDATE naming_members SET device=NULL WHERE team=? AND slot=?', index, release)
    }
    if (edit) {
      if (identity.self < 0 || identity.self !== member) return conflict('본인 이름을 다시 선택해 주세요.')
      if ((editName && entry.nameVersion !== nameVersion) || (editPhoto && entry.photoVersion !== photoVersion)) {
        return conflict('다른 팀원이 먼저 수정했습니다. 최신 내용을 확인해 주세요.')
      }
      if (editName) {
        if (typeof name !== 'string' || name.length > 40) return invalid('팀명을 10자 이내로 입력해 주세요.')
        const names = this.sql.exec('SELECT name FROM entries ORDER BY team').toArray().map(row => row.name)
        names[index] = name
        const normalized = normalizeTeamNames(names, names.length)
        if (normalized.status) return invalid(normalized.error)
        if (!normalized.teamNames[index]) return invalid('팀 번호와 다른 팀명을 입력해 주세요.')
        entry.name = normalized.teamNames[index]
      }
      if (editPhoto) {
        if (typeof photo === 'string' && photo.length > maxPhotoText) return { status: 413, error: '사진이 너무 큽니다.' }
        if (!jpeg(photo)) return invalid('사진을 읽을 수 없습니다. 다른 사진을 선택해 주세요.')
        this.sql.exec('UPDATE entries SET photo=?, photoVersion=photoVersion+1 WHERE team=?', photo, index)
        this.sql.exec('UPDATE naming_members SET wrotePhoto=(slot=?) WHERE team=?', member, index)
        entry.photoVersion++
      }
      if (editName) {
        this.sql.exec('UPDATE entries SET name=?, nameVersion=nameVersion+1 WHERE team=?', entry.name, index)
        this.sql.exec('UPDATE naming_members SET wroteName=(slot=?) WHERE team=?', member, index)
        entry.nameVersion++
      }
    }
    if (select || deselect || edit) identity = this.identities(index, device)
    const result = {
      ...identity,
      index, phase: current.phase, now: Date.now(), endsAt: current.endsAt,
      name: current.phase === 'open' ? entry.name : teamNames[index],
      nameVersion: entry.nameVersion, photoVersion: entry.photoVersion
    }
    if (knownPhotoVersion !== entry.photoVersion) {
      result.photo = this.sql.exec('SELECT photo FROM entries WHERE team=?', index).one().photo
    }
    return result
  }
}
