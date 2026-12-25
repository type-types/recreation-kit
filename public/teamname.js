// 사용자 입력을 포함하므로 화면에는 textContent로 표시합니다.
export function teamLabel(teamNames,index){
  const number=(index+1)+'팀'
  const name=teamNames?.[index]
  return name?number+' '+name:number
}

export function normalizeTeamNames(values, count) {
  if (!Array.isArray(values) || values.length !== count || values.some(v => typeof v !== 'string')) {
    return { status: 400, error: '현재 팀 수에 맞춰 팀명을 입력해 주세요.' }
  }
  const teamNames = values.map(v => v.normalize('NFC').trim().replace(/\s+/g, ' '))
  const seen = new Set()
  for (const [i, name] of teamNames.entries()) {
    if (!name) continue
    const invalid = error => ({ status: 400, error, index: i })
    if (Array.from(name).length > 10) return invalid('팀명은 10자까지 입력해 주세요.')
    const key = name.normalize('NFKC').replace(/[\s\p{Default_Ignorable_Code_Point}]/gu, '').toLowerCase()
    if (!key || /[<>\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(name)) return invalid('팀명에 사용할 수 없는 문자가 있습니다.')
    const number = key.match(/^(\d+)팀$/) || key.match(/^0*([1-4])$/)
    if (number) {
      if (Number(number[1]) !== i + 1) return invalid('다른 팀 번호를 팀명으로 사용할 수 없습니다.')
      teamNames[i] = ''
    }
    if (seen.has(key)) return invalid('팀마다 다른 이름을 입력해 주세요.')
    seen.add(key)
  }
  return { teamNames }
}
