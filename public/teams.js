import {maxPlayers} from './limits.js'
import {mountDraw} from './draw.js'
import {mountNaming} from './naming.js'
import {editTeamNames,escapeText,packetRoutes,reduced} from './formation.js'
const key='recreation-party-teams-v1'
export const roster={names:[],captains:[],count:3,teams:null}
try{
  const data=JSON.parse(localStorage.getItem(key))
  if(Array.isArray(data?.names)&&data.names.length<=maxPlayers&&data.names.every(n=>typeof n==='string')&&
    [2,3,4].includes(data.count)&&Array.isArray(data.captains))Object.assign(roster,data)
}catch{}
function persist(){try{localStorage.setItem(key,JSON.stringify(roster))}catch{}}
function shuffle(values){
  const list=[...values]
  for(let i=list.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1))
    const a=list[i];list[i]=list[j];list[j]=a
  }
  return list
}
export function splitTeams({names,captains,count}){
  const leaders=captains.slice(0,count)
  const players=shuffle(names.filter(n=>!leaders.includes(n)))
  const bigger=shuffle(Array.from({length:count},(_,i)=>i)).slice(0,names.length%count)
  return Array.from({length:count},(_,i)=>{
    const size=Math.floor(names.length/count)+Number(bigger.includes(i))
    const team=leaders[i]?[leaders[i]]:[]
    while(team.length<size)team.push(players.pop())
    return team
  })
}
let mounted, savedDraft=''
export function countChanged(count){
  if(count===roster.count)return
  roster.count=count
  roster.captains=roster.captains.slice(0,count)
  roster.teams=null;delete roster.round
  persist();mounted?.()
}
const $=id=>document.getElementById(id)
function face(index){
  const palette=['#ffce47','#84e7d4','#ffa7bb','#b99bff','#ffa875','#7ac9ff']
  const eye=index%3===0?'<path d="M12 19q2-6 5 0m7 0q3-6 5 0" stroke-width="2.4" fill="none"/>':'<path d="M14 16v3m12-3v3" stroke-width="3.3"/>'
  return `<svg class="face" viewBox="0 0 40 40" aria-hidden="true" stroke="#152142" stroke-width="2.2" stroke-linecap="round"><circle cx="20" cy="20" r="17" fill="${palette[index%palette.length]}"/>
  <path d="M7 15q2-6 9-8" stroke="white" opacity=".85" fill="none"/>${eye}
  <path d="M15 23q5 9 10 0Z" fill="#fc6381"/><path d="M9 22h2m18 0h2" stroke="#ec6b67"/></svg>`
}
export function mountTeam(el,ctx,sample=null){
  const team=sample||roster
  const compact=matchMedia('(max-width:680px)')
  function routes(){
    const box=$('packet-output')
    if(box&&team.teams&&!box.closest('.spread'))box.innerHTML=packetRoutes(team,teamNames,false,compact.matches)
  }
  const {mascot,icon,heading,toast,tone}=ctx
  let draft=savedDraft,pending=false,teamNames=sample?.teamNames||[],disposed=false,version=0,nameDialog
  let disposeStage
  function stop(){
    disposeStage?.()
    disposeStage=null
    ctx.stopCheer()
  }
  function updateLabels(){
    el.querySelectorAll('[data-team-name]').forEach(label=>{
      const i=Number(label.dataset.teamName)
      label.textContent=teamNames[i]||''
      label.hidden=!teamNames[i]
      label.classList.toggle('long',Array.from(teamNames[i]||'').length>6)
    })
    routes()
    const button=$('rename')
    if(button)button.textContent=teamNames.some(Boolean)?'팀명 수정':'팀명 입력'
  }
  async function readNames(){
    const turn=++version
    const data=await ctx.api('count')
    if(disposed||turn!==version)return false
    teamNames=data.teamNames||[]
    countChanged(data.count)
    updateLabels()
    return true
  }
  async function rename(){
    if(disposed||!team.teams||pending)return
    if(sample){
      nameDialog=editTeamNames(team.teams,teamNames,async names=>{teamNames=names;updateLabels()},true)
      return
    }
    if(!ctx.admin)return ctx.login('team',rename)
    pending=true
    try{
      if(!(await readNames())||!team.teams||!$('rename'))return
      nameDialog=editTeamNames(team.teams,teamNames,async values=>{
        const saved=await ctx.command('teamNames',{teamNames:values})
        if(disposed)return
        teamNames=saved.teamNames
        updateLabels();tone();toast('팀명을 저장했습니다.')
      })
    }catch(err){toast(err.message)}
    finally{pending=false}
  }
  const names=team.names


  function edit(){
    stop()
    window.scrollTo(0,0)
    el.innerHTML=`<div class="shell" id="lobby">${heading('팀 나누기')}
    <div class="formation">
      <section class="panel roster">
        <div class="line"><h2>${icon('team')} 참가자 <small id="tally"></small></h2><button class="plain" id="clear">${icon('reset')} 명단 초기화</button></div>
        <form id="entry"><input id="person" name="name" placeholder="이름을 입력해 주세요" aria-label="참가자 이름" autocomplete="off" enterkeyhint="done" maxlength="40"><button class="btn navy" id="add">${icon('plus')} 추가</button></form>
        <div id="slots" aria-live="polite"></div>
      </section>
      <div class="rightside">
        <section class="panel setup">
          <div class="line"><h2>팀 수</h2><div id="counts" role="group" aria-label="팀 수">${[2,3,4].map(n=>`<button data-count="${n}" aria-pressed="${n===team.count}">${n}팀</button>`).join('')}</div></div>
          <div id="leaders"></div>
          <p>팀장을 선택하면 해당 팀에 고정됩니다.</p>
        </section>
        <button class="btn yellow" id="shuffle">${icon('shuffle')} 팀 섞기</button>
      </div>
    </div></div>`
    const field=$('person')
    field.value=draft
    field.oninput=()=>draft=field.value
    $('entry').onsubmit=e=>{
      e.preventDefault()
      const name=field.value.trim().normalize('NFC').replace(/\s+/g,' ')
      field.focus()
      if(!name)return toast('참가자 이름을 입력해 주세요.')
      if(Array.from(name).length>10)return toast('이름은 10자까지 입력해 주세요.')
      if(/[<>\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(name))return toast('이름에 사용할 수 없는 문자가 있습니다.')
      if(names.includes(name)){field.select();return toast('이미 있는 이름입니다. 동명이인은 별명을 붙여 주세요.')}
      if(names.length>=maxPlayers)return toast(`최대 ${maxPlayers}명까지 참여할 수 있습니다.`)
      names.push(name)
      field.value=draft=''
      team.teams=null;delete team.round
      refresh(true)
      tone()
    }
    $('clear').onclick=()=>{
      if(!names.length)return
      ctx.confirmAction('명단을 초기화할까요?','이 기기의 참가자와 팀장 선택을 지웁니다. 점수는 유지됩니다.','명단 초기화',()=>{
        names.length=0;team.captains=[];team.teams=null;delete team.round;field.value=draft='';refresh();field.focus()
      })
    }
    $('slots').onclick=e=>{
      const target=e.target.closest('[data-remove]')
      if(!target)return
      const [name]=names.splice(+target.dataset.remove,1)
      team.captains=team.captains.map(n=>n===name?null:n)
      team.teams=null;delete team.round;refresh();field.focus()
    }
    $('leaders').onchange=e=>{
      const i=+e.target.dataset.leader
      team.captains[i]=names[Number(e.target.value)]||null
      team.teams=null;delete team.round;refresh()
      $('leader'+i).focus({preventScroll:true})
      if(team.captains[i])tone()
    }
    $('counts').onclick=async e=>{
      const count=Number(e.target.dataset.count)
      if(!count||count===team.count||pending)return
      const change=async()=>{
        pending=true
        try{await ctx.command('count',{count});teamNames=teamNames.slice(0,count);countChanged(count);await readNames()}
        catch(err){toast(err.message)}
        finally{pending=false}
      }
      const attempt=()=>{
        ctx.confirmAction('팀 수를 바꿀까요?','제외되는 팀의 팀명과 팀장, 점수가 지워집니다. 등록한 사진과 모든 QR 연결도 초기화됩니다.','변경',change)
      }
      if(ctx.admin)attempt()
      else ctx.login('team',attempt)
    }
    $('shuffle').onclick=draw
    refresh()
  }
  function refresh(added=false){
    if(!sample)persist()
    const full=names.length>=maxPlayers
    $('tally').textContent=names.length+' / '+maxPlayers
    $('clear').disabled=!names.length
    $('add').disabled=full
    $('person').readOnly=full
    $('person').placeholder=full?`${maxPlayers}명 모두 등록했습니다.`:'이름을 입력해 주세요'
    $('slots').innerHTML=Array.from({length:maxPlayers},(_,i)=>{
      if(!names[i])return `<div class="slot empty" aria-hidden="true">${String(i+1).padStart(2,'0')}</div>`
      const leader=team.captains.indexOf(names[i]),name=escapeText(names[i])
      return `<div class="slot${leader>=0?' chief c'+leader:''}${added&&i===names.length-1?' arrived':''}">
        ${leader>=0?icon('crown'):face(i)}
        <span class="player len${Math.min(6,Array.from(names[i]).length)}" title="${name}">${name}</span>
        <button data-remove="${i}" aria-label="${name} 삭제">${icon('close')}</button></div>`
    }).join('')
    $('leaders').innerHTML=Array.from({length:team.count},(_,i)=>`<div class="leader c${i}">
       ${mascot(i)}<strong>${i+1}팀<small data-team-name="${i}" hidden></small></strong><label>${icon('crown')}<select id="leader${i}" data-leader="${i}" aria-label="${i+1}팀 팀장" ${names.length?'':'disabled'}>
       <option value="-1">팀장 선택</option>
       ${names.map((n,k)=>`<option value="${k}" ${team.captains[i]===n?'selected':team.captains.includes(n)?'disabled':''}>${escapeText(n)}</option>`).join('')}
       </select>${icon('down')}</label></div>`).join('')
    updateLabels()
  }
  function draw(){
    if(names.length<team.count){toast('참가자를 '+team.count+'명 이상 등록해 주세요.');$('person')?.focus();return}
    if(draft.trim())return toast('입력 중인 이름을 먼저 추가해 주세요.')
    stop()
    window.scrollTo(0,0)
    disposeStage=mountDraw(el,ctx,{
      team,shuffle,back:sample?results:edit,
      commit(teams){
        team.teams=teams
        delete team.round
        if(!sample)persist()
      },
      finish(){
        const from=[...el.querySelectorAll('.draw-box')].map(b=>b.getBoundingClientRect())
        results()
        const cards=el.querySelectorAll('#drawn .result')
        ctx.cheer()
        if(reduced())return
        cards.forEach((card,i)=>{
          const before=from[i],after=card.getBoundingClientRect()
          if(!before||!after.width||!after.height)return
          const dx=before.left-after.left,dy=before.top-after.top
          const start='translate('+dx+'px,'+dy+'px) scale('+before.width/after.width+','+before.height/after.height+')'
          card.animate([
            {transform:start,transformOrigin:'0 0'},
            {transform:'translateY(-7px) scale(1.018)',transformOrigin:'0 0',offset:.84},
            {transform:'none',transformOrigin:'0 0'}
          ],{duration:1130,delay:90*i,easing:'cubic-bezier(.42,.03,.23,1)',fill:'backwards'})
        })
        for(const child of el.querySelectorAll('.team-output > :is(.banner,.result-heading,.actions)')){
          child.animate([{opacity:0,transform:'translateY(15px)'},{opacity:1,transform:'none'}],
            {delay:700,duration:480,fill:'backwards'})
        }
      }
    })
  }
  function showNaming(initial,restore=false){
    if(disposed||!team.teams)return
    if(team.count!==initial.teams.length)return toast('팀 수가 달라졌습니다. 편성 결과를 다시 확인해 주세요.')
    stop()
    team.round=initial.round
    if(!sample)persist()
    disposeStage=mountNaming(el,ctx,{
      team,initial,preview:Boolean(sample),rename,restore,
      onPublish(values){teamNames=values},
      exit(){
        if(!el.querySelector('.showcase'))delete team.round
        if(!sample)persist()
        results()
      }
    })
  }
  async function openNaming(restore=false){
    if(disposed||pending||!team.teams)return
    if(sample){
      const now=Date.now()
      return showNaming({phase:'open',now,endsAt:now+300000,round:'sample',teamNames,
        teams:team.teams.map(()=>({hasPhoto:true,hasName:true}))})
    }
    if(!ctx.admin)return ctx.login('team',()=>openNaming(restore))
    const stage=el.firstElementChild
    const button=$('start-naming')
    const controls=stage.querySelectorAll('.actions button')
    const rosterSnapshot=team.teams
    function active(){return !disposed&&stage===el.firstElementChild&&rosterSnapshot===team.teams}
    async function start(){
      if(!active())return
      const state=await ctx.command('startNaming',{count:team.count,members:team.teams})
      if(active())showNaming(state)
      else if(!disposed)toast('팀명 선정이 시작되었습니다. 편성 결과에서 이어갈 수 있습니다.')
    }
    pending=true
    controls.forEach(b=>b.disabled=true)
    try{
      const state=await ctx.command('namingStatus',{photos:true})
      if(!active())return
      if(state.phase==='open')return showNaming(state,restore)
      if(team.round===state.round&&state.phase==='published'){
        if(!restore)await ctx.command('showPublished',{round:state.round})
        if(active())showNaming(state,restore)
        return
      }
      if(restore){
        delete team.round
        persist()
        if(button)button.innerHTML='팀 이름 정하기 '+icon('arrow')
        return
      }
      if(state.phase==='published'){
        return ctx.confirmAction('팀명을 새로 정할까요?','이전에 등록한 사진과 QR 연결이 삭제됩니다. 새 팀명을 공개할 때까지 기존 팀명과 점수는 유지됩니다.','5분 시작',start)
      }
      await start()
    }catch(err){if(active())toast(err.message)}
    finally{pending=false;controls.forEach(b=>b.disabled=false)}
  }
  function results(map=false){
    stop()
    window.scrollTo(0,0)
    const cards=team.teams.map((members,i)=>`<article class="result c${i}"><div class="scoretop">${mascot(i)}<span>${i+1}팀</span><small>${members.length}명</small></div>
       <h3 data-team-name="${i}" hidden></h3><div class="members">${members.map((n,j)=>`<div style="animation-delay:${(j*team.count+i)*65}ms" class="member len${Math.min(6,n.length)}">
       ${team.captains[i]===n?icon('crown'):face(names.indexOf(n))}<span>${escapeText(n)}</span>${team.captains[i]===n?'<small>팀장</small>':''}</div>`).join('')}</div></article>`).join('')
    el.innerHTML=`<section class="shell team-output ${map===true?'':'spread'}">${heading('우리 팀은?')}<h1 class="result-heading">팀 편성</h1>
    <div id="packet-output"></div><div id="drawn" class="count${team.count}${team.names.length>12?' many':''}">${cards}</div>
    <div class="actions"><button class="btn" id="edit">${icon('back')} 명단 수정</button><button class="btn" id="redraw">${icon('shuffle')} 다시 섞기</button>${sample?'<button class="btn" id="rename">팀명 입력</button>':''}
    <button class="btn yellow" id="start-naming">${team.round&&!sample?'공개 화면 보기':'팀 이름 정하기'} ${icon('arrow')}</button></div></section>`
    if(sample){
      $('edit').remove()
      $('rename').onclick=rename
    }else $('edit').onclick=edit
    $('redraw').onclick=draw
    $('start-naming').onclick=()=>openNaming()
    updateLabels()
  }
  if(!sample)mounted=edit
  compact.addEventListener('change',routes)
  if(sample?.rehearse)draw()
  else if(team.teams)results(Boolean(sample))
  else edit()
  if(!sample)readNames().then(ok=>{if(ok&&team.round&&ctx.admin&&$('start-naming'))openNaming(true)}).catch(()=>{if(!disposed)toast('팀명을 불러오지 못했습니다. 연결을 확인해 주세요.')})
  return ()=>{disposed=true;compact.removeEventListener('change',routes);if(!sample){savedDraft=draft;mounted=null}stop();nameDialog?.close()}
}
