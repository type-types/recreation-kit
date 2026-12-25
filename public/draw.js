import {escapeText,reduced} from './formation.js'

const lengthOf=name=>Math.max(1,Array.from(name).length)

// 화면의 명단 순서를 지키고 각 팀에 남은 자리만 무작위로 섞습니다.
function assignSeats(team,queue,shuffle){
  const {count,captains,names}=team
  const indices=Array.from({length:count},(_,i)=>i)
  for(let attempt=0;attempt<8;attempt++){
    const larger=shuffle(indices).slice(0,names.length%count)
    const slots=indices.flatMap(i=>{
      const size=Math.floor(names.length/count)+Number(larger.includes(i))
      return Array(size-Number(Boolean(captains[i]))).fill(i)
    })
    const order=shuffle(slots)
    const teams=indices.map(i=>captains[i]?[captains[i]]:[])
    queue.forEach((name,i)=>teams[order[i]].push(name))
    if(attempt===7||!team.teams||teams.some((t,i)=>t.some(n=>!team.teams[i]?.includes(n))))return {teams,order}
  }
}

// 카드 뒷면의 패킷 경로와 눈꽃 무늬
const backArt=`<svg class="draw-art" aria-hidden="true" viewBox="0 0 240 300">
  <g class="draw-stars" fill="currentColor">
    <defs><path id="draw-star" d="M0-15Q1-1 13 0Q1 1 0 15Q-1 1-13 0Q-1-1 0-15"/></defs>
    <use href="#draw-star" transform="translate(45 55)"/><use href="#draw-star" transform="translate(190 251)"/>
    <use href="#draw-star" transform="translate(206 85)scale(.62)"/><use href="#draw-star" transform="translate(36 224)scale(.64)"/>
  </g>
  <g class="draw-wires" fill="none" stroke="currentColor" stroke-width="2">
    <path d="M54 5V34L88 68V95M21 5V45L54 78V102M181 295V262L151 232V196M209 295V256L185 232V217"/>
    <circle cx="54" cy="106" r="4"/><circle cx="185" cy="213" r="4"/>
    <path d="M235 74H209L167 116H129M5 228H34L92 170H102"/>
  </g>
  <g class="draw-flakes" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <defs><g id="draw-flake"><path d="M0-16V16M-14 8L14-8M-14-8L14 8M-5-13L0-8 5-13M-5 13L0 8 5 13"/></g></defs>
    <use href="#draw-flake" transform="translate(181 49)"/><use href="#draw-flake" transform="translate(51 260)"/>
  </g>
</svg>`

export function mountDraw(el,ctx,{team,shuffle,back,commit,finish}){
  const {icon,mascot,heading,tone}=ctx
  const {names,count,captains}=team
  const leaders=captains.slice(0,count)
  let queue=names.filter(name=>!leaders.includes(name))
  const timers=new Set()
  let stopped=false
  function later(fn,ms){
    const id=setTimeout(()=>{timers.delete(id);if(!stopped)fn()},ms)
    timers.add(id)
  }
  function stop(){
    stopped=true
    timers.forEach(clearTimeout)
    timers.clear()
  }

  const number=i=>i+1+'팀'
  const backLabel=document.body.classList.contains('previewing')?'돌아가기':'명단 수정'
  const member=(name,captain=false)=>`<span class="draw-member" style="--letters:${lengthOf(name)}">${captain?icon('crown'):''}<b>${escapeText(name)}</b>${captain?'<span class="draw-sr">팀장</span>':''}</span>`
  el.innerHTML=`<section class="draw-stage${names.length>12?' many':''}" data-phase="ready">
    ${heading('우리 팀은?')}
    <div class="draw-table">
      <section class="draw-queue"><h2>대기 명단 <span>${queue.length}명</span></h2>
        <ol>${queue.map(name=>`<li><span style="--letters:${lengthOf(name)}">${escapeText(name)}</span><small></small></li>`).join('')}</ol>
        ${queue.length?'':'<p>모두 팀장입니다.</p>'}
      </section>
      <div class="draw-spot">
        <div class="draw-deck" aria-hidden="true">
          <div class="draw-card draw-under"></div><div class="draw-card draw-under"></div>
          <div class="draw-card draw-front">
            <div class="draw-cover">${backArt}<img src="/logo.svg" alt=""><strong>?</strong>${icon('spark')}</div>
            <div class="draw-face">
              <svg class="draw-burst" viewBox="-120 -120 240 240">
                ${Array.from({length:18},(_,i)=>`<path transform="rotate(${i*20})" d="${i%3===1?'M0 79L5 91 0 104 -5 91Z':i%3?'M-3 70H3L1 102H-1Z':'M-2 80H2L5 119H-5Z'}"/>`).join('')}
              </svg>
              <small>배정 중</small><strong></strong><span></span>
            </div>
          </div>
        </div>
        <div class="draw-counter" id="arrivals"></div>
      </div>
      <div class="draw-boxes" data-teams="${count}">
      ${Array.from({length:count},(_,i)=>`<section class="draw-box c${i}">
        <h2>${mascot(i)}${number(i)}<small>${leaders[i]?1:0}명</small></h2>
        <div class="draw-members">${leaders[i]?member(leaders[i],true):''}</div>
      </section>`).join('')}
      </div>
    </div>
    <div class="draw-controls">
      <button class="btn" id="draw-back">${icon('back')} ${backLabel}</button>
      <button class="btn" id="mix-list" ${queue.length<2?'disabled':''}>${icon('shuffle')} 명단 섞기</button>
      <button class="btn yellow" id="assign">팀 배정 ${icon('arrow')}</button>
      <button class="btn" id="skip" hidden>건너뛰기</button>
    </div>
    <span class="draw-sr" role="status" aria-atomic="true"></span>
  </section>`
  const stage=el.querySelector('.draw-stage')
  const $=selector=>stage.querySelector(selector)
  const list=$('.draw-queue ol')
  function numberRows(){
    Array.from(list.children).forEach((row,i)=>row.dataset.position=String(i+1).padStart(2,'0'))
  }
  numberRows()
  const counter=$('#arrivals')
  const status=$('[role=status]')
  const boxes=stage.querySelectorAll('.draw-box')
  const face=$('.draw-face')
  const mix=$('#mix-list'),assign=$('#assign'),skip=$('#skip'),edit=$('#draw-back')
  const rows=new Map(queue.map((name,i)=>[name,list.children[i]]))
  counter.textContent=leaders.some(Boolean)?'팀장 '+(names.length-queue.length)+'명 고정':names.length+'명 참가'
  edit.onclick=()=>{stop();back()}

  mix.onclick=()=>{
    if(stopped||stage.dataset.phase!=='ready')return
    const prior=queue
    queue=shuffle(queue)
    if(queue.every((name,i)=>name===prior[i]))queue.push(queue.shift())
    const pos=new Map([...list.children].map(row=>[row,row.getBoundingClientRect().top]))
    stage.dataset.phase='mix'
    mix.setAttribute('aria-disabled','true')
    assign.disabled=true
    tone()
    list.append(...queue.map(name=>rows.get(name)))
    numberRows()
    if(!reduced())queue.forEach((name,i)=>{
      const row=rows.get(name), dy=pos.get(row)-row.getBoundingClientRect().top
      row.animate([
        {transform:`translateY(${dy}px)`},
        {transform:`translate(${i%2?13:-13}%,${dy/2}px) rotate(${i%2?6:-6}deg)`},
        {transform:'none'}
      ],{duration:600,delay:15*i,easing:'cubic-bezier(.3,.02,.16,1)',fill:'backwards'})
    })
    later(()=>{
      stage.dataset.phase='ready'
      mix.removeAttribute('aria-disabled')
      assign.disabled=false
      status.textContent='명단을 섞었습니다. 첫 번째는 '+queue[0]+'입니다.'
    },reduced()?100:Math.max(840,600+15*(queue.length-1)))
  }

  function end(){
    stop()
    finish()
  }
  function place(name,i){
    const box=boxes[i],row=rows.get(name)
    const members=box.querySelector('.draw-members')
    members.insertAdjacentHTML('beforeend',member(name))
    box.querySelector('small').textContent=members.children.length+'명'
    row.className='draw-placed c'+i
    row.querySelector('small').textContent=number(i)
    const assigned=list.querySelectorAll('.draw-placed').length
    $('.draw-queue h2 span').textContent=(queue.length-assigned)+'명'
    counter.textContent=assigned+' / '+queue.length+'명 배정'
    if(reduced())return
    const dest=members.lastElementChild
    const start=face.getBoundingClientRect(),end=dest.getBoundingClientRect()
    const wide=matchMedia('(min-width:801px)').matches
    const dx=(wide?start.right:start.x+start.width/2)-end.x-end.width/2
    const dy=(wide?start.y+start.height/2:start.bottom)-end.y-end.height/2
    dest.animate([
      {transform:`translate(${dx}px,${dy}px) scale(1.3)`,opacity:0},
      {transform:`translate(${dx*.61}px,${dy*.72-20}px) scale(1.32)`,opacity:1,background:'var(--paper)',offset:.3},
      {transform:'scale(1.13)',offset:.8},
      {transform:'none'}
    ],{duration:470,easing:'ease-out'})
  }

  assign.onclick=()=>{
    if(stopped||stage.dataset.phase!=='ready')return
    stage.dataset.phase='play'
    mix.hidden=edit.hidden=assign.hidden=true
    skip.hidden=false
    stage.tabIndex=-1
    stage.focus({preventScroll:true})
    const {teams,order}=assignSeats(team,queue,shuffle)
    commit(teams)
    skip.onclick=()=>{
      if(stopped)return
      boxes.forEach((box,i)=>{
        box.querySelector('.draw-members').innerHTML=teams[i].map(n=>member(n,n===leaders[i])).join('')
        box.querySelector('small').textContent=teams[i].length+'명'
      })
      end()
    }
    function hold(){
      counter.textContent='배정 완료!'
      later(end,2250)
    }
    function pick(k){
      const name=queue[k],i=order[k]
      const row=rows.get(name)
      row.className='draw-picking'
      boxes.forEach(b=>b.classList.remove('draw-hit'))
      face.querySelector('small').textContent='배정 중'
      face.querySelector('strong').textContent=name
      face.style.setProperty('--letters',lengthOf(name))
      face.querySelector('span').innerHTML='<i></i><i></i><i></i>'
      face.className='draw-face draw-asking'
      tone()
      later(()=>tone(),540)
      later(()=>{
        face.className='draw-face draw-answer c'+i
        face.querySelector('small').textContent='배정 결과'
        face.querySelector('span').textContent=number(i)
        boxes[i].classList.add('draw-hit')
        status.textContent=name+', '+number(i)+' 배정'
        tone()
      },1050)
      later(()=>place(name,i),1470)
      later(()=>{
        if(k+1===queue.length)hold()
        else pick(k+1)
      },2200)
    }
    if(queue.length){
      counter.textContent='0 / '+queue.length+'명 배정'
      pick(0)
    }else{stage.dataset.phase='fixed';hold()}
  }
  return stop
}
