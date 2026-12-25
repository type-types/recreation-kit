import {escapeText,reduced} from './formation.js'

const $=id=>document.getElementById(id)
const complete=team=>team.hasName&&team.hasPhoto
function timer(node){
  let end
  function tick(){
    const left=Math.max(0,Math.ceil((end-Date.now())/1000))
    const time=[Math.floor(left/60),left%60].map(n=>String(n).padStart(2,'0')).join(':')
    if(node.textContent!==time)node.textContent=time
    node.classList.toggle('almost',left<=30)
  }
  const id=setInterval(tick,250)
  return {
    sync(state){end=Date.now()+state.endsAt-state.now;tick()},
    stop(){clearInterval(id)}
  }
}

function requestPublish(ctx,state,submit){
  const missing=state.teams.flatMap((team,i)=>complete(team)?[]:[(i+1)+'팀'])
  if(!missing.length)return submit()
  ctx.confirmAction('지금 공개할까요?',missing.join(', ')+'의 등록이 끝나지 않았습니다. 빈칸에는 팀 번호나 기본 그림을 사용하고 수정을 마칩니다.','공개하기',submit)
}

// 팀 등록이 열린 동안에만 운영진이 잘못 선택된 이름을 해제합니다.
function memberManager(ctx,round){
  const modal=document.createElement('dialog')
  modal.className='panel member-manager'
  modal.setAttribute('aria-labelledby','members-title')
  modal.innerHTML=`<div class="line"><h2 id="members-title">이름 선택 관리</h2>
    <button aria-label="닫기">${ctx.icon('close')}</button></div>
    <p>잘못 선택된 이름을 해제하면 다시 선택할 수 있습니다. 저장한 팀명과 사진은 유지됩니다.</p>
    <div class="manager-list">명단을 불러오고 있습니다.</div>
    <div role="status"></div>`
  const list=modal.querySelector('.manager-list')
  const status=modal.querySelector('[role=status]')
  let poll,waiting=false,previous
  function render(teams){
    const markup=teams.map((team,index)=>`<section class="c${index}"><h3>${index+1}팀</h3>
      ${team.members.map(({name,claimed,claimVersion},i)=>`<div>
        <bdi>${escapeText(name)}</bdi>
        ${claimed?`<button data-index="${index}" data-member="${i}" data-version="${claimVersion}" aria-label="${escapeText(name)} 선택 해제">선택 해제</button>`:'<span>선택 전</span>'}
      </div>`).join('')}</section>`).join('')
    if(previous!==markup){
      list.innerHTML=markup
      previous=markup
    }
  }
  async function refresh(){
    if(waiting||!modal.open)return
    try{
      const state=await ctx.command('namingStatus')
      if(!modal.open||waiting)return
      if(state.phase!=='open'||state.round!==round){modal.close();return}
      render(state.teams)
      status.textContent=''
    }catch(err){
      status.textContent=err.message
      if(!ctx.admin)modal.close()
    }finally{if(modal.open)poll=setTimeout(refresh,1600)}
  }
  list.onclick=e=>{
    const target=e.target.closest('[data-member]')
    if(!target||waiting)return
    const {index,member,version}=target.dataset
    const name=target.previousElementSibling.textContent
    ctx.confirmAction(escapeText(name)+' 님의 선택을 해제할까요?','이 이름을 사용하던 화면이 이름 선택 단계로 돌아갑니다.','선택 해제',async()=>{
      if(!modal.open||waiting)return
      waiting=true
      try{
        const state=await ctx.command('releaseMember',{round,index:+index,member:+member,claimVersion:+version})
        if(modal.open)render(state.teams)
      }catch(err){if(modal.open)status.textContent=err.message}
      finally{waiting=false}
    })
  }
  modal.querySelector('button').onclick=()=>modal.close()
  modal.onclose=()=>{clearTimeout(poll);modal.remove()}
  document.body.append(modal)
  modal.showModal()
  refresh()
  return modal
}

// 채점 담당자는 휴대폰에서도 발표를 진행할 수 있습니다.
export function namingRemote(ctx,bar){
  let clock,busy=false,current
  let manager
  const button=bar.querySelector('button.yellow')
  const manage=bar.querySelector('#manage-members')
  manage.onclick=()=>{if(current&&!manager?.open)manager=memberManager(ctx,current.round)}
  const label=bar.querySelector('span')
  button.onclick=()=>{
    if(!current||busy)return
    const round=current.round
    requestPublish(ctx,current,async()=>{
      if(!current||current.round!==round||busy)return
      busy=true;button.disabled=true
      try{
        await ctx.command('publishNaming',{round})
        ctx.toast('팀명과 사진을 공개했습니다.')
      }catch(err){ctx.toast(err.message)}
      finally{busy=false;button.disabled=!ctx.connected}
    })
  }
  function update(state){
    if(current?.round!==state?.round)manager?.close()
    const changed=current!==state
    current=state
    bar.hidden=!state
    if(!state){clock?.stop();clock=null;return}
    clock??=timer(bar.querySelector('time'))
    if(changed)clock.sync(state)
    label.textContent='등록 완료 '+state.teams.filter(complete).length+' / '+state.teams.length+'팀'
    button.disabled=busy||!ctx.connected
  }
  return {update,stop(){clock?.stop();manager?.close()}}
}

function members(team,i){
  return team.teams[i].map(name=>'<span'+(name===team.captains[i]?' class="captain"':'')+'>'+escapeText(name)+'</span>').join(' ')
}

function enlarge(label,src){
  const d=document.createElement('dialog')
  d.className='team-zoom'
  d.innerHTML='<h2></h2><img alt=""><button type="button" class="btn">닫기</button>'
  d.querySelector('h2').textContent=label
  d.querySelector('img').src=src
  d.querySelector('button').onclick=()=>d.close()
  d.onclick=e=>{if(e.target===d)d.close()}
  d.onclose=()=>d.remove()
  document.body.append(d)
  d.showModal()
  return d
}

// 이전 카드와 새 등록표의 중심을 잇고, 옆면이 보이는 순간에 앞뒷면을 교체합니다.
function turnTickets(before,stage){
  const {sheet,rect,boxes}=before
  const animations=[]
  const play=(node,frames,duration,delay=0,easing='ease-out')=>{
    animations.push(node.animate(frames,{duration,delay,easing,fill:sheet.contains(node)?'both':'backwards'}))
  }
  const rise=(node,delay,y=16)=>play(node,[
    {opacity:0,transform:'translateY('+y+'px)'},{opacity:1,transform:'none'}
  ],420,delay,'cubic-bezier(.2,.8,.22,1)')
  sheet.inert=true
  sheet.classList.add('turning-out')
  Object.assign(sheet.style,{
    top:rect.top+'px',left:rect.left+'px',width:rect.width+'px',height:rect.height+'px'
  })
  stage.before(sheet)
  stage.inert=true
  const tickets=[...stage.querySelectorAll('.ticket')]
  const fronts=sheet.querySelectorAll('.result')
  const destinations=tickets.map(node=>node.getBoundingClientRect())
  const mapped=boxes.every(box=>box.width>0)
  const step=matchMedia('(max-width:800px)').matches?80:120
  const last=(tickets.length-1)*step
  for(const node of sheet.querySelectorAll('.result-heading,.banner,.actions')){
    play(node,[{opacity:1},{opacity:0,transform:'translateY(-24px)'}],265)
  }
  // 패킷 경로 미리보기에서는 세로 경로도에서 가로 카드로 넘어갑니다.
  if(!mapped)play(sheet.querySelector('#packet-output'),[
    {opacity:1},{opacity:0,transform:'scale(.94) translateX(-4%)'}
  ],390)
  tickets.forEach((ticket,i)=>{
    const from=boxes[i],to=destinations[i],delay=step*i
    const dx=mapped?(to.left-from.left+(to.width-from.width)/2)/2:0
    const dy=mapped?(to.top-from.top+(to.height-from.height)/2)/2:0
    const tilt=(x,y,angle,scale)=>`translate(${x}px,${y}px) perspective(1300px) rotateY(${angle}deg) scale(${scale})`
    if(mapped)play(fronts[i],[
      {transform:tilt(0,0,0,1)},
      {transform:tilt(dx*.17,-12,6,1.025),offset:.32,opacity:1},
      {offset:.91,opacity:1},
      {transform:tilt(dx,dy-14,-90,.98),opacity:0}
    ],460,delay,'cubic-bezier(.45,0,.8,.52)')
    play(ticket,[
      {transform:tilt(-dx,-dy-14,90,.98),opacity:0},
      {offset:.09,opacity:1},
      {transform:tilt(0,-4,-3,1.015),offset:.74},
      {transform:tilt(0,0,0,1)}
    ],535,delay+458,'cubic-bezier(.16,.62,.27,1)')
    play(ticket.querySelector('.team-qr'),[
      {opacity:0,transform:'scale(.75)'},
      {opacity:1,transform:'scale(1.035)',offset:.72},
      {opacity:1,transform:'scale(1)'}
    ],390,delay+645)
    rise(ticket.querySelector('.registration'),delay+760,9)
  })
  rise(stage.querySelector('.banner'),220,-24)
  rise(stage.querySelector('.instructions'),355)
  rise(stage.querySelector('time'),540,-18)
  rise(stage.querySelector('.actions'),815+last)
  const observer=new MutationObserver(settle)
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']})
  window.addEventListener('resize',settle)
  function settle(){
    observer.disconnect()
    window.removeEventListener('resize',settle)
    sheet.remove()
    stage.inert=false
    for(const animation of animations)animation.cancel()
    animations.length=0
  }
  Promise.allSettled(animations.map(a=>a.finished)).then(settle)
  return settle
}

export function mountNaming(el,ctx,{team,initial,preview,exit,rename,onPublish,restore}){
  const round=initial.round
  let finishTurn
  let data=initial,clock,closed=false,busy=false,poll,zoom,checking=false,confirmButton
  const {icon,heading,command,toast}=ctx
  const group=team.teams.map((_,i)=>i)
  const lineup=initial.teams.every(t=>t.members?.length)
    ? {...team,teams:initial.teams.map(t=>t.members.map(m=>m.name))}
    : team
  const longRoll=lineup.teams.some(names=>names.reduce((sum,n)=>sum+Array.from(n).length+1,0)>38)
  const layout=`count${team.count}${longRoll?' long-roll':''}`
  function stop(){
    finishTurn?.();finishTurn=null
    clearTimeout(poll);clock?.stop();zoom?.close()
    if(confirmButton?.isConnected)confirmButton.closest('dialog')?.close()
    document.removeEventListener('visibilitychange',resume)
  }
  function close(){closed=true;stop()}
  function leave(){
    if(closed)return
    close()
    exit()
  }
  function summary(state,animate){
    if(closed)return
    stop()
    data=state
    onPublish(state.teamNames)
    const gallery=group.map(i=>{
      const name=state.teamNames[i]||''
      const photo=state.photos?.[i]
      return `<article class="profile c${i}">
        <div class="profile-image">${photo?`<button type="button" data-photo="${i}" aria-label="${i+1}팀 사진 확대"><img alt="${i+1}팀 사진"></button>`:ctx.mascot(i)}</div>
        <div class="profile-info">
          <div>${i+1}팀</div>
          <h2 data-team-name="${i}" class="${Array.from(name).length>6?'long':''}" ${name?'':'hidden'}>${escapeText(name)}</h2>
          <p class="team-roll">${members(lineup,i)}</p>
        </div></article>`
    }).join('')
    el.innerHTML=`<section class="shell naming showcase ${layout}">${heading('우리 팀을 소개합니다')}
      <div class="team-gallery">${gallery}</div>
      <div class="actions"><button class="btn" id="to-results">${icon('back')} 편성 결과</button>
       ${preview?'':'<button class="btn" id="rename">팀명 수정</button><button class="btn yellow" data-go="eyes">눈 코 입 '+icon('arrow')+'</button>'}
      </div></section>`
    el.querySelectorAll('[data-photo]').forEach(button=>{
      const i=+button.dataset.photo
      button.firstElementChild.src=state.photos[i]
      button.onclick=()=>{zoom=enlarge((i+1)+'팀',state.photos[i])}
    })
    $('to-results').onclick=leave
    if($('rename'))$('rename').onclick=rename
    window.scrollTo(0,0)
    if(animate){
      if(!reduced())el.querySelectorAll('.profile').forEach((card,i)=>{
        card.animate([{opacity:0,transform:'translateY(46px) scale(.9)'},{opacity:1,transform:'none'}],
          {duration:680,delay:i*105,easing:'cubic-bezier(.2,.95,.2,1.12)',fill:'backwards'})
      })
      ctx.tone()
    }
  }
  function update(state){
    data=state
    clock.sync(state)
    state.teams.forEach((item,i)=>{
      const parent=$('progress'+i)
      for(const key of ['hasName','hasPhoto']){
        const part=parent.querySelector('[data-field="'+key+'"]')
        const text=(key==='hasName'?'팀명':'사진')+(item[key]?' 완료':' 대기')
        if(part.textContent!==text){
          part.classList.toggle('done',item[key])
          part.textContent=text
        }
      }
    })
  }
  async function refresh(){
    if(closed||busy||checking||data.phase!=='open'||preview||!ctx.admin)return
    clearTimeout(poll)
    checking=true
    try{
      const state=await command('namingStatus',{photos:true})
      if(closed||busy||data.phase!=='open')return
      if(state.round!==round){toast('이 회차는 종료되었습니다.');return leave()}
      if(state.phase==='published')return summary(state,true)
      update(state)
      $('naming-error').hidden=true
    }catch{
      if(!closed&&$('naming-error'))$('naming-error').hidden=false
    }finally{
      checking=false
      if(!closed&&data.phase==='open'){
        if(!ctx.admin)leave()
        else poll=setTimeout(refresh,1800)
      }
    }
  }
  function resume(){if(!document.hidden)refresh()}
  async function act(type){
    if(closed||busy||data.phase!=='open')return
    busy=true
    const buttons=el.querySelectorAll('.actions button')
    buttons.forEach(b=>b.disabled=true)
    try{
      if(preview){
        if(type==='publishNaming')summary({...data,phase:'published'},true)
        else leave()
        return
      }
      const state=await command(type,{round,photos:true})
      if(closed)return
      if(type==='cancelNaming')leave()
      else summary(state,true)
    }catch(err){toast(err.message)}
    finally{
      busy=false
      buttons.forEach(b=>b.disabled=false)
      if(!closed&&data.phase==='open')refresh()
    }
  }
  function collect(){
    const tickets=group.map(i=>{
      const mark=preview?`<div class="team-qr sample">${ctx.mascot(i)}<span>예시 팀</span></div>`:
        `<button class="team-qr" type="button" data-code="${i}" aria-label="${i+1}팀 QR 코드 확대"><img src="${ctx.qr(location.origin+'/join#'+data.tokens[i])}" alt="${i+1}팀 등록 QR 코드"></button>`
      return `<article class="ticket c${i}">
        <h2>${i+1}팀</h2>
        <p class="team-roll">${members(lineup,i)}</p>
        ${mark}
        <div class="registration" id="progress${i}"><span data-field="hasName"></span><span data-field="hasPhoto"></span></div>
      </article>`
    }).join('')
    const sheet=el.querySelector('.team-output')
    const before=sheet&&!restore&&!reduced()?{
      sheet,rect:sheet.getBoundingClientRect(),
      boxes:[...sheet.querySelectorAll('.result')].map(card=>card.getBoundingClientRect())
    }:null
    el.innerHTML=`<section class="shell naming ${layout}">
      <header>${heading('팀 이름 정하기')}<time id="naming-time" role="timer">05:00</time></header>
      <p class="instructions">${preview?'미리보기에서는 예시 팀명과 그림으로 공개합니다.':'우리 팀 QR을 찍고 팀 이름과 그에 어울리는 사진 한 장을 등록해 주세요.'}</p>
      <div class="ticket-grid">${tickets}</div>
      <p id="naming-error" role="status" hidden>등록 현황을 다시 연결하고 있습니다.</p>
      <div class="actions">
        <button class="btn" id="cancel-naming">${icon('back')} 선정 취소</button>
        <button class="btn yellow" id="publish-naming">${icon('spark')} 공개하기</button>
      </div></section>`
    window.scrollTo(0,0)
    el.querySelectorAll('[data-code]').forEach(b=>{
      b.onclick=()=>{zoom=enlarge((Number(b.dataset.code)+1)+'팀 등록',b.firstElementChild.src)}
    })
    $('cancel-naming').onclick=()=>{
      if(preview)return leave()
      ctx.confirmAction('팀명 선정을 취소할까요?','등록한 팀명과 사진이 삭제되고 QR 연결이 종료됩니다. 배정된 팀과 점수는 유지됩니다.','선정 취소',()=>act('cancelNaming'))
      confirmButton=$('accept')
    }
    $('publish-naming').onclick=()=>{
      requestPublish(ctx,data,()=>act('publishNaming'))
      confirmButton=$('accept')
    }
    clock=timer($('naming-time'))
    update(data)
    if(before)finishTurn=turnTickets(before,el.firstElementChild)
    if(!preview){
      document.addEventListener('visibilitychange',resume)
      poll=setTimeout(refresh,1800)
    }
  }
  if(initial.phase==='published')summary(initial,false)
  else collect()
  return close
}
