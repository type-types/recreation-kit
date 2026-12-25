import { validRoster } from './naming-service.js'

const conflict = error => ({ status: 409, error })
const unpack = row => row ? { ...row, winners: JSON.parse(row.winners) } : null

// 결과는 채점 및 공개 현황판과 분리합니다. 매번 당첨자 세 명만 남깁니다.
export class LuckyDraws {
  constructor(sql) {
    this.sql = sql
    sql.exec(`CREATE TABLE IF NOT EXISTS lucky_draws (
      id INTEGER PRIMARY KEY, event INTEGER NOT NULL, revision INTEGER NOT NULL,
      drawnAt INTEGER NOT NULL, winners TEXT NOT NULL, UNIQUE(event, revision)
    )`)
  }

  last(event) {
    return unpack(this.sql.exec(
      'SELECT * FROM lucky_draws WHERE event = ? ORDER BY revision DESC LIMIT 1', event
    ).toArray()[0])
  }

  history(event, before = Number.MAX_SAFE_INTEGER) {
    if (!Number.isSafeInteger(before) || before < 1) return { status: 400, error: '기록 번호를 확인해 주세요.' }
    const rows = this.sql.exec('SELECT * FROM lucky_draws WHERE id < ? ORDER BY id DESC LIMIT 21', before).toArray()
    return { event, draws: rows.slice(0, 20).map(unpack), more: rows.length > 20 }
  }

  draw(request, event, board, info) {
    const { scores, count } = board
    if (request.event !== event || !Array.isArray(request.scores) || request.scores.length !== count ||
        scores.some((n, i) => request.scores[i] !== n)) {
      return conflict('팀이나 공개 점수가 바뀌었습니다. 시상식을 다시 열어 주세요.')
    }
    if (!Number.isSafeInteger(request.previousDraw) || request.previousDraw < 0) {
      return { status: 400, error: '직전 추첨 기록을 확인해 주세요.' }
    }
    if (info.phase === 'open') return conflict('팀명을 공개한 뒤 추첨해 주세요.')
    const last = this.last(event)
    // 같은 결과를 보고 누른 요청은 한 번만 처리합니다. 응답 유실 후 재시도도 동일합니다.
    if (request.previousDraw !== (last?.id ?? 0)) {
      if (last) return { draw: last, created: false }
      return conflict('현재 행사 기록을 다시 확인해 주세요.')
    }
    const members = info.phase === 'published'
      ? info.teams.map(team => team.members.map(person => person.name))
      : request.members
    if (!validRoster(members, count)) return conflict('팀별 명단을 확인해 주세요.')
    const best = Math.max(...scores)
    const pool = members.flatMap((team, i) => scores[i] < best ? team : [])
    if (pool.length < 3) return conflict('1위 팀을 제외하고 3명 이상이어야 추첨할 수 있습니다.')
    const random = crypto.getRandomValues(new Uint32Array(3))
    const winners = Array.from(random, n => pool.splice(Math.floor(n / 4294967296 * pool.length), 1)[0])
    const row = this.sql.exec(
      'INSERT INTO lucky_draws (event, revision, drawnAt, winners) VALUES (?, ?, ?, ?) RETURNING *',
      event, (last?.revision ?? 0) + 1, Date.now(), JSON.stringify(winners)
    ).one()
    return { draw: unpack(row), created: true }
  }
}
