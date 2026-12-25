import {teamLabel} from './teamname.js'
import {playAwardMusic} from './audio.js'

export function standings({scores,teamNames}){
  return scores.map((score,index)=>({
    index,score,name:teamLabel(teamNames,index),
    rank:1+scores.filter(points=>points>score).length,
    joint:scores.filter(points=>points===score).length>1
  })).sort((a,b)=>a.score-b.score||a.index-b.index)
}

// 발표 순서와 관계없이 원래 팀 번호로 대조합니다. 소속을 확인할 수 없으면 추첨을 보류합니다.
export function luckyCandidates(rows,info,roster){
  let teams
  if(info?.phase==='published')teams=info.teams?.map(t=>t.members?.map(m=>m.name))
  else if(info?.phase==='idle'&&roster.count===rows.length)teams=roster.teams
  if(!Array.isArray(teams)||teams.length!==rows.length||teams.some(t=>!Array.isArray(t)||!t.length))return null
  const names=teams.flat()
  if(names.some(n=>typeof n!=='string'||!n.trim()))return null
  if(new Set(names.map(n=>n.trim().normalize('NFC').replace(/\s+/g,' '))).size!==names.length)return null
  if(info.phase==='idle'&&(roster.names.length!==names.length||names.some(n=>!roster.names.includes(n))))return null
  return rows.filter(row=>row.rank>1).flatMap(row=>teams[row.index])
}

export function mountAwards(root,ctx,roster,curtain){
  root.innerHTML=`<section id="ceremony" class="preparing" tabindex="-1">
    <div id="winter-scene" aria-hidden="true"></div>
    <div id="prize-layer" aria-live="polite">
      <div id="award-intro" hidden>
        <div class="prize-caption">RECREATION KIT</div>
        <h1>시상식</h1>
      </div>
      <div id="prize-result" hidden></div>
      <div id="finale-mark" aria-hidden="true" hidden>
        <svg viewBox="0 0 240 240" fill="none">
          <defs><linearGradient id="medal-gold" x2="0" y2="1">
            <stop stop-color="#fffad5"/><stop offset=".45" stop-color="#ffce65"/>
            <stop offset=".7" stop-color="#ffefb8"/><stop offset="1" stop-color="#d58722"/>
          </linearGradient></defs>
          <g stroke="url(#medal-gold)">
            <circle cx="120" cy="120" r="97" stroke-width=".9"/>
            <circle cx="120" cy="120" r="89" stroke-width="2" stroke-dasharray=".9 3.76"/>
          </g>
          <g fill="url(#medal-gold)">
            <path d="M120 3L124 19 139 23 124 27 120 43 116 27 101 23 116 19Z"/>
            <path d="M120 237L124 221 139 217 124 213 120 197 116 213 101 217 116 221Z"/>
            <path d="M57 97L95 118 120 75 145 118 183 97 166 151H74Z"/>
            <rect x="75" y="158" width="90" height="7" rx="3.5"/>
            <circle cx="120" cy="66" r="6"/><circle cx="53" cy="91" r="5"/><circle cx="187" cy="91" r="5"/>
          </g>
        </svg>
      </div>
      <div id="award-total" hidden>
        <h2>최종 순위</h2>
        <ol id="ranking-list"></ol>
        <p id="winner-prize">우승을 축하합니다!</p>
        <div id="lucky-zone">
          <div><b>행운상</b><p id="lucky-rule"></p></div>
          <strong id="lucky" role="status"></strong>
          <button id="draw" class="award-btn">행운상 추첨</button>
        </div>
      </div>
    </div>
  </section>`
  const get=id=>root.querySelector('#'+id)
  const stage=get('ceremony'),scene=get('winter-scene'),result=get('prize-result')
  const intro=get('award-intro'),mark=get('finale-mark'),total=get('award-total')
  const lucky=get('lucky'),draw=get('draw')
  const motion=!matchMedia('(prefers-reduced-motion: reduce)').matches
  let flight,disposed=false,playing=false,sequence=[],cursor=0,photos=[],names
  let ticket=0,watchdog,ready=false,music,frame
  let drawRequest,lastDraw,saving=false,unconfirmed=false
  async function withinTimeout(request){
    let timer
    try{
      return await Promise.race([request,new Promise((_,reject)=>{timer=setTimeout(reject,6500)})])
    }finally{clearTimeout(timer)}
  }
  function launchFlight(){
    if(!motion)return
    return withinTimeout(import('./award-flight.js')).then(({createFlight})=>{
      if(!disposed)flight=createFlight(scene)
    }).catch(()=>{scene.replaceChildren()})
  }
  function rankText(row){return (row.joint?'공동 ':'')+row.rank+'위'}
  function configureDraw(){
    const joint=sequence.some(row=>row.rank===1&&row.joint)
    const exclude=joint?'공동 1위 팀':'1위 팀'
    const rule=get('lucky-rule')
    if(unconfirmed){
      lucky.textContent=''
      rule.textContent='저장 여부를 확인하지 못했습니다. 연결 후 결과를 확인해 주세요.'
      draw.textContent='결과 확인'
      draw.disabled=saving
      return
    }
    const outdated=lastDraw&&names&&lastDraw.winners.some(name=>!names.includes(name))
    lucky.textContent=lastDraw&&!outdated?lastDraw.winners.join(' / '):''
    draw.textContent=lastDraw?'다시 추첨':'행운상 추첨'
    draw.disabled=saving||!names||names.length<3
    if(sequence.every(row=>row.rank===1))rule.textContent='모든 팀이 공동 1위로 추첨 대상이 없습니다.'
    else if(!names)rule.textContent=lastDraw?'저장된 결과입니다. 재추첨하려면 팀 명단이 필요합니다.':'팀별 명단을 확인한 후 다시 시도해 주세요.'
    else if(names.length<3)rule.textContent=exclude+' 제외 후 '+names.length+'명입니다. 추첨에 3명이 필요합니다.'
    else if(outdated)rule.textContent='추첨 대상이 바뀌었습니다. 이전 결과는 운영진 화면에서 확인해 주세요.'
    else if(lastDraw)rule.textContent='행운상 추첨 결과 저장 완료'
    else rule.textContent=exclude+' 제외, '+names.length+'명 중 3명 추첨'
  }
  function showAll(message){
    cancelAnimationFrame(frame)
    clearTimeout(watchdog)
    ready=playing=false
    stage.className=message?'complete':'complete revealed'
    stage.removeAttribute('aria-label')
    intro.hidden=result.hidden=mark.hidden=true
    total.hidden=false
    const list=get('ranking-list')
    list.replaceChildren()
    get('winner-prize').hidden=get('lucky-zone').hidden=Boolean(message)
    total.querySelector('h2').textContent=message||'최종 순위'
    if(message){
      const back=document.createElement('button')
      back.className='award-btn'
      back.textContent='점수 다시 확인'
      back.onclick=()=>{back.disabled=true;load()}
      list.append(back)
      return
    }
    for(const row of sequence.slice().sort((a,b)=>b.score-a.score||a.index-b.index)){
      const li=document.createElement('li')
      li.dataset.rank=row.rank
      li.innerHTML='<strong></strong><bdi></bdi><b></b>'
      li.children[0].textContent=rankText(row)
      li.children[1].textContent=row.name
      li.children[2].textContent=row.score+'점'
      list.append(li)
    }
    configureDraw()
  }
  function finish(){
    music=playAwardMusic()
    if(!music&&!motion)return showAll()
    stage.className='crescendo'
    mark.hidden=false
    const started=performance.now()
    function tick(){
      const progress=music?music.progress():(performance.now()-started)/3000
      if(progress>=1)return showAll()
      frame=requestAnimationFrame(tick)
    }
    frame=requestAnimationFrame(tick)
    watchdog=setTimeout(()=>showAll(),4500)
  }
  function prompt(){
    const action=cursor===sequence.length?'최종 순위 보기':rankText(sequence[cursor])+' 공개'
    stage.setAttribute('aria-label',action+', 화면 클릭 또는 스페이스바')
    ready=true
  }
  function present(token){
    if(disposed||!playing||token!==ticket)return
    clearTimeout(watchdog)
    playing=false
    const row=sequence[cursor++]
    stage.className='unwrapped'
    stage.dataset.rank=row.rank
    result.innerHTML=`<div class="prize-card">
      <div class="prize-caption">RECREATION KIT</div>
      <div class="prize-medal">${ctx.icon(row.rank===1?'crown':'cup')}<strong></strong></div>
      <div class="prize-image"></div>
      <h1></h1><div class="prize-score"></div>
    </div>`
    result.querySelector('strong').textContent=rankText(row)
    result.querySelector('h1').textContent=row.name
    result.querySelector('.prize-score').textContent=row.score+'점'
    const image=result.querySelector('.prize-image')
    if(photos[row.index]){
      const img=new Image()
      img.alt='팀 사진'
      img.src=photos[row.index]
      image.append(img)
    }else image.remove()
    result.hidden=false
    if(ctx.mode==='awards')ctx.cheer()
    prompt()
  }
  function advance(){
    if(playing||disposed||!ready||ctx.mode!=='awards'||document.querySelector('dialog[open]'))return
    ctx.stopCheer()
    playing=true
    if(cursor===sequence.length)return finish()
    const token=++ticket
    intro.hidden=result.hidden=true
    stage.className='flying'
    if(flight){
      watchdog=setTimeout(()=>{flight?.skip();present(token)},9500)
      flight.play(sequence[cursor].rank).then(()=>present(token)).catch(()=>present(token))
    }else watchdog=setTimeout(()=>present(token),motion?1600:60)
  }
  async function load(){
    ready=false
    try{
      const {board,info,event,last}=await withinTimeout(ctx.command('awardStatus',{photos:true})).catch(err=>{
        if(disposed||!ctx.admin)throw err
        return withinTimeout(ctx.command('awardStatus'))
      })
      if(disposed||ctx.mode!=='awards')return
      photos=info?.phase==='published'&&info.teams.length===board.scores.length?info.photos||[]:[]
      sequence=standings(board)
      names=luckyCandidates(sequence,info,roster)
      drawRequest={event,scores:board.scores}
      if(info.phase==='idle'&&names)drawRequest.members=roster.teams
      lastDraw=info.phase==='open'?null:last
      if(sequence.every(row=>row.score===0))return showAll('아직 공개된 점수가 없습니다.')
      total.hidden=true
      intro.hidden=false
      stage.className='opening'
      prompt()
    }catch{
      if(!disposed)showAll('공개된 점수를 불러오지 못했습니다.')
    }
  }
  function key(e){
    if(!ready||ctx.mode!=='awards'||e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||document.querySelector('dialog[open]'))return
    if(e.key==='Escape'){e.preventDefault();history.back();return}
    if(e.code!=='Space'&&e.key!==' '&&e.key!=='Enter')return
    e.preventDefault()
    if(!e.repeat)advance()
  }
  stage.onclick=e=>{if(e.detail<=1&&!e.target.closest('button'))advance()}
  async function checkSaved(error){
    unconfirmed=true
    const state=await withinTimeout(ctx.command('awardStatus')).catch(()=>null)
    if(disposed||!state)return
    if(state.event!==drawRequest.event||state.board.scores.some((n,i)=>n!==drawRequest.scores[i])){
      ctx.toast('팀이나 공개 점수가 바뀌었습니다. 시상식을 다시 열어 주세요.')
      return
    }
    unconfirmed=false
    if(state.last&&state.last.id!==(lastDraw?.id??0)){
      lastDraw=state.last
      ctx.toast('서버에 저장된 결과를 확인했습니다.')
    }else ctx.toast(error?.constructor===Error?error.message:'새로 저장된 추첨 결과가 없습니다.')
  }
  async function pick(){
    if(disposed||saving||ctx.mode!=='awards'||!names||names.length<3)return
    saving=draw.disabled=true
    draw.textContent=unconfirmed?'확인 중':'저장 중'
    try{
      if(unconfirmed){
        await checkSaved()
        return
      }
      const data=await withinTimeout(ctx.command('drawLucky',{...drawRequest,previousDraw:lastDraw?.id??0}))
      if(disposed)return
      lastDraw=data.draw
      if(ctx.mode==='awards'){
        if(data.created)ctx.cheer()
        else ctx.toast('이미 저장된 행운상 결과를 불러왔습니다.')
      }
    }catch(err){
      if(disposed||!ctx.admin)return
      // 응답을 놓쳤을 때는 저장된 기록만 조회합니다. 자동으로 다시 추첨하지 않습니다.
      await checkSaved(err)
    }finally{
      saving=false
      if(!disposed){
        configureDraw()
        if(ctx.mode==='awards'&&lucky.textContent)lucky.scrollIntoView({block:'nearest'})
      }
    }
  }
  draw.onclick=()=>{
    if(lastDraw&&!unconfirmed)ctx.confirmAction('다시 추첨할까요?','새 당첨자 3명을 뽑습니다. 이전 결과는 운영진의 행운상 기록에 남습니다.','재추첨',pick)
    else pick()
  }
  function stopForBoard(){
    ctx.stopCheer()
    music=null
  }
  document.addEventListener('recreation-board-open',stopForBoard)
  document.addEventListener('keydown',key)
  Promise.all([launchFlight(),load()]).then(async()=>{
    if(disposed)return
    await curtain.animate([{opacity:1},{opacity:0}],{duration:motion?950:1,easing:'ease-out'}).finished.catch(()=>{})
    curtain.remove()
    if(!disposed&&ctx.mode==='awards')stage.focus({preventScroll:true})
  })
  return ()=>{
    disposed=true
    curtain.remove()
    clearTimeout(watchdog)
    cancelAnimationFrame(frame)
    document.removeEventListener('keydown',key)
    document.removeEventListener('recreation-board-open',stopForBoard)
    ctx.stopCheer()
    flight?.destroy()
  }
}
