import {showReady} from './ready.js'
import {mountTeam} from './teams.js'
import {renderScene} from './scenery.js'

const $=id=>document.getElementById(id)
const root=document.documentElement
const choices={stadium:'운동회',packet:'패킷 경로',winter:'크리스마스'}
export const isPreview=id=>Object.hasOwn(choices,id)
const cache='recreation-party-theme'
let current,resizeTimer
function paint(theme,remember=true){
  if(!isPreview(theme)||current===theme)return
  current=theme
  root.dataset.theme=theme
  root.classList.toggle('styled',theme!=='stadium')
  root.classList.toggle('festive',theme==='winter')
  renderScene(theme)
  document.querySelector('meta[name="theme-color"]').content=getComputedStyle(root).getPropertyValue('--night').trim()||'#60caff'
  if(remember)try{localStorage.setItem(cache,theme)}catch{}
  const status=$('current-theme')
  if(status)status.textContent=choices[theme]
  if($('themes').open)$('themes').dispatchEvent(new Event('themechange'))
}
addEventListener('resize',()=>{
  if(!current)return
  clearTimeout(resizeTimer)
  resizeTimer=setTimeout(()=>renderScene(current),160)
})

// 시안은 예시 명단으로 렌더링하고 행사 API와 저장소를 변경하지 않습니다.
export function showPreview(initial,main,ctx){
  addEventListener('hashchange',()=>location.reload())
  const rehearse=location.hash==='#draw'
  const ready=location.hash==='#ready'
  document.body.dataset.mode=ready?'join':'team'
  document.body.classList.add('previewing')
  $('bar').innerHTML=`<div class="brand"><img src="/logo.svg" alt="Recreation Kit"><span>테마 미리보기</span></div>
  <nav aria-label="테마 미리보기">${Object.entries(choices).map(([id,title])=>`<button data-style="${id}">${title}</button>`).join('')}</nav>`
  function choose(id){
    paint(id,false)
    document.title='Recreation Kit | '+choices[id]+' 미리보기'
    $('bar').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.style===id)))
    history.replaceState(null,'','/?preview='+id+(rehearse?'#draw':ready?'#ready':''))
  }
  $('bar').onclick=e=>{if(e.target.dataset.style)choose(e.target.dataset.style)}
  choose(initial)
  const names=['샛별','단풍','노을','바람','새싹','구름','라일락','바다','별빛','햇살']
  const teamNames=['은하수','꽃동산','무지개']
  if(ready){
    main.innerHTML='<section class="join-view"></section>'
    return showReady(main.firstElementChild,ctx,{name:teamNames[0],index:0,self:0,members:[{name:names[0]}]},true)
  }
  mountTeam(main,ctx,{names,rehearse,count:3,captains:[names[0],names[4],names[7]],
    teams:[[0,6,3,9],[4,1,8],[7,2,5]].map(ids=>ids.map(n=>names[n])),
    teamNames})
}

function chooser(ctx){
  const modal=$('themes')
  if(modal.open)return
  let choice=current
  const option=(theme,label)=>`<button type="button" data-select="${theme}" aria-pressed="false">
    <i class="theme-art" aria-hidden="true"><i></i><i></i><i></i></i>
    <span>${label}</span>
  </button>`
  modal.innerHTML=`<div class="theme-header"><h2 id="chooser-title">테마 설정</h2>
    <button type="button" id="close-themes" aria-label="설정 닫기">${ctx.icon('close')}</button></div>
    <p>현재 테마는 <b id="current-theme">${choices[current]}</b>입니다. 적용하면 연결된 모든 화면이 함께 바뀝니다.</p>
    <div class="theme-choices" role="group" aria-label="행사 테마">
     ${Object.entries(choices).map(([id,label])=>option(id,label)).join('')}
    </div>
    <a id="big-preview" target="_blank" rel="noopener">미리보기</a>
    <p id="theme-error" role="alert"></p>
    <div class="theme-actions"><button id="theme-cancel">취소</button><button id="apply-theme"></button></div>`
  const submit=$('apply-theme')
  const cards=modal.querySelectorAll('[data-select]')
  function select(next){
    choice=next
    cards.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.select===choice)))
    $('big-preview').textContent=choices[choice]+' 미리보기 ↗'
    $('big-preview').href='/?preview='+choice
    $('theme-error').textContent=''
    submit.textContent=choice===current?'닫기':ctx.admin?'모든 화면에 적용':'로그인 후 전체 적용'
  }
  const refresh=()=>select(choice)
  modal.addEventListener('themechange',refresh)
  modal.onclose=()=>modal.removeEventListener('themechange',refresh)
  select(choice)
  $('close-themes').onclick=$('theme-cancel').onclick=()=>modal.close()
  modal.onclick=e=>{
    const button=e.target.closest('button')
    if(!button)return
    const next=button.dataset.select
    if(next)select(next)
  }
  async function apply(){
    if(choice===current){modal.close();return}
    if(!ctx.admin){
      modal.close()
      ctx.login(ctx.mode,apply)
      return
    }
    const buttons=modal.querySelectorAll('button')
    buttons.forEach(b=>b.disabled=true)
    modal.oncancel=e=>e.preventDefault()
    submit.textContent='적용 중'
    try{
      const response=await ctx.command('setTheme',{theme:choice})
      paint(response.theme)
      modal.close()
      ctx.toast(choices[choice]+' 테마를 적용했습니다.')
    }catch(e){
      if(modal.open&&ctx.admin)$('theme-error').textContent=e.message
      else{modal.close();ctx.toast(e.message)}
    }finally{
      modal.oncancel=null
      buttons.forEach(b=>b.disabled=false)
      submit.textContent='모든 화면에 적용'
    }
  }
  submit.onclick=apply
  modal.showModal()
  modal.querySelector('[data-select][aria-pressed=true]').focus({preventScroll:true})
}

export function initThemes(ctx){
  let cached
  try{cached=localStorage.getItem(cache)}catch{}
  paint(isPreview(cached)?cached:'stadium')
  $('settings').onclick=()=>chooser(ctx)
  // 현황판의 미공개 점수와 분리된 공용 테마 연결입니다.
  let ws,retry,delay=900,received=0
  const sync=async()=>{
    const before=received
    try{
      const {theme}=await ctx.api('theme')
      if(before===received)paint(theme)
    }catch{}
  }
  function connect(){
    clearTimeout(retry)
    if(ws&&ws.readyState<=WebSocket.OPEN)return
    ws=new WebSocket(location.origin.replace(/^http/,'ws')+'/ws/theme')
    ws.onmessage=e=>{
      const {theme}=JSON.parse(e.data)
      received++;delay=900;paint(theme)
    }
    ws.onclose=()=>{
      ws=null
      if(!document.hidden){
        sync()
        retry=setTimeout(connect,delay)
        delay=Math.min(delay*2,12000)
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden){sync();connect()}
  })
  addEventListener('online',()=>{sync();connect()})
  addEventListener('pagehide',()=>{
    clearTimeout(retry)
    if(ws){ws.onclose=null;ws.close();ws=null}
  })
  addEventListener('pageshow',e=>{if(e.persisted){sync();connect()}})
  sync();connect()
}
