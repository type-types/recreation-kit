import {adminPanels,setupCue} from './cue.js'
import {namingRemote} from './naming.js'
import {teamLabel} from './teamname.js'

const $=id=>document.getElementById(id)
const rank=(scores,i)=>1+scores.filter(n=>n>scores[i]).length
const leader=(scores,names)=>{
  const best=Math.max(...scores)
  if(best===0)return '첫 점수를 기다리고 있어요'
  const leaders=scores.map((n,i)=>n===best?teamLabel(names,i):'').filter(Boolean)
  return leaders.join(', ')+(leaders.length>1?' 공동 선두':' 단독 선두')
}
const diff=n=>(n>0?'+':'')+n
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches

function nameBadge(badge,name=''){
  const label=badge.querySelector('bdi')
  if(label.textContent===name)return
  badge.classList.toggle('named',Boolean(name))
  label.textContent=name
  label.style.setProperty('--letters',Math.max(1,Array.from(name).length))
}

// 왼쪽에서 오른쪽으로 네 획을 쓴 뒤 다섯째 획으로 묶습니다.
function tally(el,n,old=n,ms=0){
  if(el.dataset.value===String(n))return
  el.dataset.value=n
  const strokes=['M15 4L6 49','M27 5L18 48','M39 3L30 50','M51 5L42 49','M2 28L56 26']
  const groups=Math.ceil(n/5),total=Math.min(40,groups)
  const columns=total<=10?Math.max(6,total):total<=20?10:Math.ceil(total/2)
  const rows=Math.max(1,Math.ceil(total/columns))
  const off=(groups-total)*5
  el.innerHTML=`${off?'<small>'+off+' +</small>':''}<svg viewBox="0 0 ${columns*69} ${rows*60}" preserveAspectRatio="xMinYMid meet" aria-hidden="true">
    ${Array.from({length:total},(_,g)=>`<g transform="translate(${4+g%columns*69},${3+Math.floor(g/columns)*60})">
    ${strokes.slice(0,Math.min(5,n-g*5-off)).map((d,i)=>{
      const k=g*5+i+off
      const delay=ms&&k>=old?(k-old)*ms/(n-old):-1
      return `<path d="${d}" pathLength="1"${delay<0?'':` class="writing" style="animation-delay:${delay}ms"`}/>`
    }).join('')}</g>`).join('')}</svg>`
}
export function mountBoard(el,ctx){
  const {heading,mascot,toast,icon,tone}=ctx
  let scores=[],drawing=false,disposed=false,live=false,socket,retry,nextUpdate,requesting=false
  el.innerHTML=`<section class="shell scoreboard">${heading('점수 현황판')}
    <div class="league" role="status">${icon('crown')}<span id="front">발표 결과를 불러오고 있어요</span></div>
    <div id="podium"></div>
    <div class="actions"><button class="btn yellow" id="reveal" disabled>${icon('reset')} 점수 공개</button>
    <button type="button" class="btn" id="liveSwitch" role="switch" aria-checked="false" disabled><i></i>실시간 연동</button></div></section>`
  const reveal=$('reveal'),toggle=$('liveSwitch')
  function controls(){
    if(disposed)return
    reveal.disabled=requesting||drawing||live
    toggle.disabled=requesting||!scores.length
    toggle.setAttribute('aria-checked',String(live))
    reveal.innerHTML=live?icon('spark')+(socket?.readyState===1?'실시간 공개 중':'연결 중'):icon('reset')+' 점수 공개'
  }
  function place(i,order){
    const row=$('row'+i),position=rank(order,i)
    row.style.order=position
    row.classList.toggle('winning',position===1&&order[i]>0)
    row.querySelector('.position').textContent=order.every(x=>x===0)?'준비':position+'위'
  }
  function render(values,names){
    scores=values
    $('front').textContent=leader(values,names)
    $('podium').innerHTML=values.map((n,i)=>`<div id="row${i}" class="board-row c${i}">
      <div class="position"></div>
      <div class="team-label">${mascot(i)}<span>${i+1}팀</span><bdi></bdi></div>
      <div class="tally"></div><div class="gain"></div><div class="points"><b>${n}</b>점</div>
    </div>`).join('')
    values.forEach((n,i)=>{
      place(i,values)
      nameBadge($('row'+i).querySelector('.team-label'),names?.[i])
      tally($('row'+i).querySelector('.tally'),n)
    })
    controls()
  }
  function close(){
    clearTimeout(retry)
    if(socket){socket.onclose=null;socket.onmessage=null;socket.onopen=null;socket.close();socket=null}
  }
  function follow(){
    close()
    if(!live||disposed)return
    socket=new WebSocket(location.origin.replace(/^http/,'ws')+'/ws/board')
    socket.onopen=controls
    socket.onmessage=e=>{
      if(requesting)return
      const data=JSON.parse(e.data)
      live=data.live
      if(!live)close()
      controls()
      animate(data)
    }
    socket.onclose=()=>{controls();retry=setTimeout(follow,1500)}
  }
  async function read(){
    try{
      const data=await ctx.api('board')
      if(disposed)return
      live=data.live;render(data.scores,data.teamNames);follow()
    }catch{
      if(disposed)return
      $('front').textContent='연결을 확인해 주세요.'
      reveal.disabled=false
    }
  }
  function animate(data){
    if(drawing){nextUpdate=data;return}
    const {scores:next,teamNames:names}=data
    if(scores.length!==next.length)return render(next,names)
    const rows=next.map((_,i)=>$('row'+i))
    rows.forEach((row,i)=>nameBadge(row.querySelector('.team-label'),names?.[i]))
    const newLeader=leader(next,names)
    if(scores.every((n,i)=>n===next[i])){
      if($('front').textContent!==newLeader)$('front').textContent=newLeader
      return
    }
    drawing=true;controls()
    const previousLeader=leader(scores,names)
    const start=performance.now()
    const delay=live?70:380,duration=live?400:1050
    $('front').textContent=live?'점수 반영 중':'이번 게임에서 얻은 점수는?'
    rows.forEach((row,i)=>{
      const value=next[i]-scores[i]
      const gain=row.querySelector('.gain')
      gain.textContent=value?diff(value)+'점':'0점'
      gain.classList.toggle('neutral',!value)
      gain.classList.toggle('negative',value<0)
      tally(row.querySelector('.tally'),next[i],scores[i],duration)
      if(value&&!reduced)gain.animate([{opacity:0,transform:'translateY(15px) scale(.45)'},{opacity:1,transform:'translateY(-3px) scale(1.25)',offset:.7},{transform:'none'}],{duration:live?270:440,delay:live?0:i*105,fill:'backwards'})
    })
    tone()
    function frame(now){
      if(disposed)return
      const f=reduced?1:Math.min(1,Math.max(0,(now-start-delay)/duration))
      const ease=1-Math.pow(1-f,3)
      rows.forEach((row,i)=>{
        const value=scores[i]+(next[i]-scores[i])*ease
        row.querySelector('b').textContent=Math.round(value)
      })
      if(f<1){requestAnimationFrame(frame);return}
      const before=rows.map(row=>row.getBoundingClientRect().top)
      rows.forEach((_,i)=>place(i,next))
      const moveMs=live?360:820
      rows.forEach((row,i)=>{
        const shift=before[i]-row.getBoundingClientRect().top
        if(!shift||reduced)return
        row.animate([{transform:'translateY('+shift+'px)'},{transform:'translateY('+shift*.44+'px) scale('+(shift>0?'1.045':'.94')+')'},{transform:'none'}],{duration:moveMs,easing:'cubic-bezier(.27,.05,.2,1)'})
      })
      scores=next
      setTimeout(()=>{
        if(disposed)return
        $('front').textContent=newLeader
        if(!reduced)$('front').parentElement.animate([{transform:'scale(.9)'},{transform:'scale(1.12)'},{transform:'none'}],{duration:440})
        if(!live||previousLeader!==newLeader)tone()
        drawing=false;controls()
        if(nextUpdate){const n=nextUpdate;nextUpdate=null;animate(n)}
      },reduced?0:moveMs)
    }
    requestAnimationFrame(frame)
  }
  async function action(type){
    if(requesting)return
    if(!scores.length)return read()
    if(!ctx.admin)return ctx.login('scores',()=>{if(!disposed)action(type)})
    requesting=true;controls()
    try{
      const data=await ctx.command(type,type==='setLive'?{live:!live}:{})
      if(disposed)return
      live=data.live
      if(type==='publish'&&JSON.stringify(data.previous)!==JSON.stringify(scores))render(data.previous,data.teamNames)
      if(type==='publish'&&JSON.stringify(data.scores)===JSON.stringify(scores)){
        el.querySelectorAll('.gain').forEach(node=>node.textContent='')
        toast('직전 발표와 점수가 같습니다.')
      }
      if(type==='setLive')toast(live?'채점하면 바로 공개됩니다.':'점수 공개를 누를 때만 반영됩니다.')
      animate(data)
    }catch(e){toast(e.message)}
    finally{requesting=false;controls();follow()}
  }
  reveal.onclick=()=>action('publish')
  toggle.onclick=()=>action('setLive')
  read()
  return ()=>{disposed=true;close()}
}

const gameNames={eyes:'눈 코 입',music:'곡 맞추기',movie:'영화 포스터',laugh:'웃으면 안되는 게임'}

function showQuiz(quiz){
  const panel=$('quiz-info')
  if(!quiz&&panel.hidden)return
  const label=quiz ? `${gameNames[quiz.game]}   ${quiz.example?'예시':'문제'} ${quiz.index+1} / ${quiz.total}` : ''
  const status=quiz ? (quiz.revealed?'정답 공개 중':'정답 공개 전') : ''
  const answer=quiz ? (quiz.answer||'정답 미등록') : ''
  // 점수만 바뀌면 현재 답을 다시 읽거나 스크롤 위치를 바꾸지 않습니다.
  function update(id,value){
    const node=$(id)
    if(node.textContent!==value)node.textContent=value
  }
  if($('quiz-label').textContent!==label||$('quiz-answer').textContent!==answer){
    $('quiz-solution').scrollTop=0
  }
  update('quiz-label',label)
  update('quiz-status',status)
  update('quiz-answer',answer)
  update('quiz-detail',quiz?.detail||'')
  panel.classList.toggle('is-public',Boolean(quiz?.revealed))
  if(panel.hidden||!quiz)panel.hidden=!quiz
}

function luckyHistory(ctx){
  const modal=document.createElement('dialog')
  modal.id='lucky-history-dialog'
  modal.className='panel'
  modal.setAttribute('aria-labelledby','lucky-history-title')
  modal.innerHTML=`<header class="line">
    <h2 id="lucky-history-title">행운상 기록</h2>
    <button id="lucky-history-close" aria-label="행운상 기록 닫기" autofocus>${ctx.icon('close')}</button>
  </header>
  <div class="history-body" role="region" aria-label="추첨 내역" tabindex="0">
    <ol id="lucky-history-list" role="list"></ol>
    <p role="status"></p>
    <button class="btn" id="lucky-history-more" hidden>더 보기</button>
  </div>`
  const list=modal.querySelector('ol'),status=modal.querySelector('p'),more=modal.querySelector('.btn')
  const time=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
  let cursor
  function record(draw,event,first){
    const row=document.createElement('li')
    const current=draw.event===event
    const latest=current&&first
    row.classList.toggle('latest',latest)
    row.innerHTML='<div class="line"><b></b><span></span></div><strong></strong><time></time>'
    row.querySelector('b').textContent=(current?'이번 행사 ':'지난 행사 ')+(first?'최신 결과':'이전 결과')
    row.querySelector('span').textContent=draw.revision===1?'최초 추첨':`재추첨 (${draw.revision}차)`
    row.querySelector('strong').textContent=draw.winners.join(' / ')
    const stamp=row.querySelector('time')
    stamp.dateTime=new Date(draw.drawnAt).toISOString()
    stamp.textContent=time.format(draw.drawnAt)+' KST'
    return row
  }
  async function load(){
    more.disabled=true
    status.textContent='추첨 기록을 불러오는 중입니다.'
    try{
      const page=await ctx.command('luckyHistory',cursor?{before:cursor.id}:{})
      if(!modal.open||!modal.isConnected)return
      const rows=page.draws.map((draw,i)=>{
        const newer=i?page.draws[i-1]:cursor
        return record(draw,page.event,draw.event!==newer?.event)
      })
      list.append(...rows)
      status.textContent=list.childElementCount?'':'아직 저장된 추첨 기록이 없습니다.'
      more.textContent='더 보기'
      more.hidden=!page.more||!rows.length
      if(cursor&&rows.length){
        rows[0].tabIndex=-1
        rows[0].focus({preventScroll:true})
        rows[0].scrollIntoView({block:'nearest'})
      }
      cursor=page.draws.at(-1)
    }catch{
      if(!modal.open||!modal.isConnected)return
      if(!ctx.admin)return modal.close()
      status.textContent='추첨 기록을 불러오지 못했습니다.'
      more.textContent='다시 시도'
      more.hidden=false
    }finally{more.disabled=false}
  }
  const close=()=>modal.close()
  more.onclick=load
  modal.querySelector('#lucky-history-close').onclick=close
  modal.onclose=()=>{
    document.removeEventListener('recreation-board-open',close)
    modal.remove()
  }
  document.addEventListener('recreation-board-open',close)
  document.body.append(modal)
  modal.showModal()
  load()
  return modal
}

export function mountAdmin(el,ctx){
  const {mascot,tone,icon,toast,command,confirmAction}=ctx
  el.innerHTML=`<section class="shell operator">${adminPanels}
    <div id="naming-remote" hidden><div><time></time><span></span></div><button id="manage-members" class="btn">이름 관리</button><button class="btn yellow">공개하기</button></div>
    <div id="quiz-info" role="status" aria-atomic="true" hidden>
      <div class="line"><span id="quiz-label"></span><span id="quiz-status"></span></div>
      <div id="quiz-solution"><bdi id="quiz-answer"></bdi><bdi id="quiz-detail"></bdi></div>
    </div>
    <div id="scorecards"></div>
    <div class="panel ref-panel">
      <p id="pending">운영진 채점 화면입니다.</p>
      <button class="btn" id="undo" disabled>${icon('back')}<span>내 입력 취소</span></button>
    </div>
    <div class="line score-actions"><button class="plain" id="resetScores">${icon('reset')} 점수 초기화</button>
    <button class="plain" id="lucky-history" aria-haspopup="dialog">${icon('cup')} 행운상 기록</button>
    <button class="plain" data-go="scores">현황판 열기 ${icon('arrow')}</button></div></section>`
  const cue=setupCue(el.querySelector('.operator'),ctx)
  const remote=namingRemote(ctx,$('naming-remote'))
  let lastCount=0,old=[],busy=false,latest
  function paint(s){
    if(!s?.scores)return
    latest=s
    remote.update(s.naming)
    const current=ctx.connected?s.quiz:null
    showQuiz(current?.game==='laugh'&&s.cue?.revision?{...current,detail:s.cue.line}:current)
    cue(s)
    if(lastCount!==s.count){
      lastCount=s.count
      $('scorecards').innerHTML=s.scores.map((n,i)=>`<div class="scorecard c${i}"><div class="scoretop">${mascot(i)}<span>${i+1}팀</span><bdi></bdi></div>
      <div class="tally" id="tally${i}"></div>
      <strong id="points${i}"></strong><div class="add-points">${[-1,1,5,10].map(d=>`<button data-score="${i}" data-n="${d}">${d>0?'+'+d:'−1'}</button>`).join('')}</div></div>`).join('')
    }
    s.scores.forEach((n,i)=>{
      const p=$('points'+i)
      nameBadge(p.parentElement.querySelector('.scoretop'),s.teamNames?.[i])
      if(old[i]!==n||p.textContent===''){
        p.textContent=n
        tally($('tally'+i),n,old[i]??n,310)
        if(!reduced)p.animate([{transform:'scale(1.28)'},{transform:'scale(1)'}],{duration:300})
      }
    })
    old=s.scores
    const pending=$('pending')
    pending.textContent=s.live?'실시간으로 공개 중입니다.':''
    if(!s.live){
      s.scores.forEach((v,i)=>{
        const delta=v-(s.published?.[i]||0)
        if(!delta)return
        const line=document.createElement('bdi')
        line.textContent=`${teamLabel(s.teamNames,i)} ${diff(delta)}`
        pending.append(pending.childElementCount?'   /   ':'미공개   ',line)
      })
      if(!pending.childElementCount)pending.textContent='공개 대기 중인 점수가 없습니다.'
    }
    const undo=$('undo')
    undo.disabled=!s.undo||busy||!ctx.connected
    undo.querySelector('span').textContent=s.undo?`${teamLabel(s.teamNames,s.undo.index)} ${diff(s.undo.delta)}점 취소`:'직전 입력 취소'
    $('online').textContent=ctx.connected?'연결됨':'다시 연결 중'
    $('online').classList.toggle('online',ctx.connected)
    $('scorecards').querySelectorAll('button').forEach(b=>{
      const i=+b.dataset.score,d=+b.dataset.n
      b.setAttribute('aria-label',`${teamLabel(s.teamNames,i)} ${Math.abs(d)}점 ${d>0?'더하기':'빼기'}`)
      b.disabled=!ctx.connected||busy||(d<0&&s.scores[i]===0)
    })
  }
  async function submit(type,data={}){
    if(busy||!ctx.connected||!latest)return
    busy=true;paint(latest)
    try{
      await command(type,data)
      tone()
    }catch(err){toast(err.message)}
    finally{busy=false;if($('scorecards'))paint(latest)}
  }
  let records
  $('lucky-history').onclick=()=>{if(!records?.open)records=luckyHistory(ctx)}
  $('resetScores').onclick=()=>confirmAction('점수를 초기화할까요?','채점과 발표 점수가 0점으로 돌아가고 실시간 연동이 꺼집니다. 행운상 추첨 기록은 유지됩니다.','초기화',()=>submit('resetScores'))
  $('scorecards').onclick=e=>{
    const b=e.target.closest('button[data-score]')
    if(b&&!b.disabled)submit('score',{index:+b.dataset.score,delta:+b.dataset.n})
  }
  $('undo').onclick=()=>submit('undo')
  const release=ctx.onState(paint)
  return ()=>{records?.close();remote.stop();release()}
}
