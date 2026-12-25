import {initMixer,tone,cheer,stopCheer,prepareAwards} from './audio.js'
import {mountJoin} from './join.js'
import {initThemes,showPreview,isPreview} from './themes.js'
import {mountBoard,mountAdmin} from './board.js'
import {mountAwards} from './awards.js'
import {mountLaugh} from './laugh.js'
import {mountQuiz} from './quiz.js'
import {mountMic,mountRace} from './race.js'
import {mountTeam, roster} from './teams.js'

const $=id=>document.getElementById(id)
const main=$('app'), menu=$('menu'), popup=$('popup')
const icons={
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  music:'M9 17V6l12-3v12M9 9l12-3M9 17c0 4-7 5-7 1s7-5 7-1m12-2c0 4-7 5-7 1s7-5 7-1',
  quiet:'M9 17v-4M9 6l12-3v11M9 9l12-3M9 17c0 4-7 5-7 1s7-5 7-1M3 3l18 18',
  sound:'M3 9v6h4l5 4V5L7 9z M16 8q4 4 0 8 M19 5q7 7 0 14',
  mute:'M3 9v6h4l5 4V5L7 9z M16 9l6 6m0-6-6 6',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  close:'M6 6l12 12M6 18 18 6',
  crown:'M3 6l5 4 4-6 4 6 5-4-2 12H5z M6 21h12',
  team:'M4 21v-2q0-5 6-5t6 5v2M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4q6 3 0 7M19 15q3 1 3 5',
  shuffle:'M3 6h2c7 0 7 12 14 12h2m-3-3 3 3-3 3M3 18h2q3 0 5-4m4-5q2-3 5-3h2m-3-3 3 3-3 3',
  plus:'M12 4v16M4 12h16',minus:'M4 12h16',
  arrow:'M3 12h17m-7-7 7 7-7 7',back:'M20 12H3m7-7-7 7 7 7',
  reset:'M3 10a9 9 0 1 1 1 7M3 4v6h6',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  chart:'M4 20V10h4v10z M10 20V4h4v16z M16 20v-7h4v7z',
  cup:'M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v6m-5 0h10',
  spark:'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z',
  down:'M5 9l7 7 7-7'
}
function icon(id){return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[id]}"/></svg>`}
function mascot(i){return `<svg class="mascot" aria-hidden="true" viewBox="0 0 140 120"><use href="/mascots.svg#team${i+1}"/></svg>`}
function heading(text){return `<h1 class="banner"><img alt="" src="/flag.svg"><span data-title="${text}">${text}</span><img alt="" src="/flag.svg"></h1>`}
function qr(text){
  const q=window.qrcode(0,'M')
  q.addData(text)
  q.make()
  return q.createDataURL(8,32)
}
let timer
function toast(message){
  $('toast').textContent=message
  $('toast').classList.add('shown')
  clearTimeout(timer)
  timer=setTimeout(()=>$('toast').classList.remove('shown'),3400)
}
function dialog(html){
  popup.innerHTML=html
  popup.showModal()
}
function confirmAction(title,caption,button,fn,cancel='취소'){
  dialog(`<h2>${title}</h2><p>${caption}</p><div class="actions"><button class="btn" id="cancel">${cancel}</button><button class="btn yellow" id="accept">${button}</button></div>`)
  $('cancel').onclick=()=>popup.close()
  $('accept').onclick=async()=>{popup.close();try{await fn()}catch(e){toast(e.message)}}
}
const games={team:'팀 나누기',eyes:'눈 코 입',music:'곡 맞추기',race:'경마',movie:'영화 포스터',laugh:'웃으면 안되는 게임'}
const labels={...games,scores:'점수 현황판',awards:'시상식',admin:'운영진',mic:'응원 마이크'}
let admin=false,ws,connected=false,reconnect,mode,cleanup
let state={count:3,scores:[0,0,0]}
const subscribers=new Set()
function onState(fn){subscribers.add(fn);return ()=>subscribers.delete(fn)}
function disconnect(){
  clearTimeout(reconnect)
  if(ws){ws.onclose=null;ws.onmessage=null;ws.close();ws=null}
  connected=false
  state={count:roster.count}
}
// 현황판은 공개 모드에 따라 별도 연결을 관리합니다.
function connect(){
  disconnect()
  if(!admin||!['race','admin'].includes(mode))return
  const route=mode==='race'?'/ws/race':'/ws/live'
  ws=new WebSocket(location.origin.replace(/^http/,'ws')+route)
  ws.onmessage=e=>{
    state=JSON.parse(e.data)
    connected=true
    subscribers.forEach(fn=>fn(state))
  }
  ws.onclose=e=>{
    connected=false
    if(e.code===4003){
      admin=false;go('team');toast('운영진 로그인이 만료되었습니다.');return
    }
    subscribers.forEach(fn=>fn(state))
    reconnect=setTimeout(connect,1600)
  }
}
async function api(path,body){
  const response=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
  const data=await response.json()
  if(response.status===401&&path==='command'){
    admin=false;disconnect();login(boardCleanup?'scores':mode)
  }
  if(!response.ok)throw Error(data.error||'연결 상태를 확인해 주세요.')
  return data
}
async function command(type,data={}){return api('command',{type,...data})}
function login(target,done){
  if(popup.open)popup.close()
  dialog(`<form id="login"><h2>${icon('lock')} 운영진 로그인</h2>
    <p>행사 비밀번호를 입력해 주세요.</p>
    <input type="password" name="password" autocomplete="current-password" aria-label="행사 비밀번호" placeholder="비밀번호" required autofocus>
    <div class="error" role="alert" id="err"></div>
    <div class="actions"><button class="btn" type="button" id="cancel">취소</button><button class="btn yellow" type="submit">들어가기</button></div></form>`)
  $('cancel').onclick=()=>popup.close()
  popup.onclose=()=>{popup.onclose=null;if(!mode&&!boardCleanup)go('team')}
  const form=$('login')
  form.onsubmit=async e=>{
    e.preventDefault()
    const btn=form.querySelector('[type=submit]')
    btn.disabled=true
    try{
      await api('login',{password:form.elements.password.value})
      form.reset()
      if(!(await api('session')).admin)throw Error('브라우저에서 쿠키를 허용해 주세요.')
      admin=true
      popup.onclose=null;popup.close()
      if(mode===target)connect()
      else go(target)
      done?.()
    }catch(e){
      $('err').textContent=e.message
      form.elements.password.select()
    }finally{btn.disabled=false}
  }
}
function gameMenu(){
  menu.innerHTML=`<div class="line"><h2 id="menu-heading">게임 선택</h2><button id="closeMenu" aria-label="닫기">${icon('close')}</button></div>
   <div id="routes">${Object.entries(games).map(([id,name],i)=>`<button class="btn" data-go="${id}" aria-current="${mode===id}"><span>${i+1}</span><bdi>${name}</bdi></button>`).join('')}</div>
   <div class="line"><button class="plain" data-go="admin">${icon('lock')} 운영진 점수 관리</button>${admin?'<button class="plain" id="logout">로그아웃</button>':''}</div>`
  $('closeMenu').onclick=()=>menu.close()
  if(mode==='admin'){
    const button=document.createElement('button')
    button.id='clear-naming'
    button.className='plain'
    button.textContent='등록 사진 삭제'
    button.hidden=true
    menu.append(button)
    command('namingStatus').then(state=>{
      if(!button.isConnected||state.phase!=='published')return
      button.hidden=false
      button.onclick=()=>{
        menu.close()
        confirmAction('등록 사진을 삭제할까요?','서버의 팀 등록 명단, 기기 연결, 사진과 등록 QR이 삭제됩니다. 팀명과 점수, 이 기기의 명단과 행운상 기록은 유지됩니다.','사진 삭제',async()=>{
          await command('clearNaming',{round:state.round})
          toast('등록 사진을 삭제했습니다.')
        })
      }
    }).catch(err=>{if(menu.open)toast(err.message)})
  }
  if($('logout'))$('logout').onclick=async()=>{
    try{
      await api('logout',{})
      admin=false;menu.close();disconnect()
      if(mode==='team'&&main.querySelector('.naming'))mode=null
      go('team');toast('로그아웃했습니다.')
    }catch{toast('연결을 확인해 주세요.')}
  }
  menu.showModal()
}
$('games').innerHTML=icon('grid')
$('games').onclick=gameMenu
$('awards-link').innerHTML=icon('cup')+'<span>시상</span>'
const scoreLink=$('score-link'),board=$('score-view')
let boardCleanup,gameScroll=0,setScene

function askAwards(){
  if(!boardCleanup)return
  if(!admin)return login('scores',askAwards)
  confirmAction('정말 시상식을 시작할까요?',
    '공개된 점수로 순위를 발표합니다.<br>화면 클릭이나 스페이스바로 한 팀씩 공개해 주세요.','예',async()=>{
      const current=boardCleanup
      if(!current)return
      const curtain=document.createElement('dialog')
      curtain.id='award-curtain'
      curtain.setAttribute('aria-label','시상식 시작')
      document.body.append(curtain)
      curtain.showModal()
      const restore=prepareAwards()
      const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?1:600
      await curtain.animate([{opacity:.48},{opacity:1}],{duration,easing:'ease-in-out'}).finished
      restore()
      if(!curtain.open||current!==boardCleanup){curtain.remove();return}
      go('awards',true,curtain)
    },'아니오')
}
$('awards-link').onclick=askAwards

function showRoute(dest,opening=false){
  const scores=dest==='scores'
  setScene?.(dest,mode==='admin'||dest==='admin',opening)
  document.title='Recreation Kit | '+labels[dest]
  document.body.dataset.mode=dest
  $('awards-link').hidden=!scores
  scoreLink.setAttribute('aria-expanded',String(scores))
  scoreLink.setAttribute('aria-label',scores?'점수 현황 닫기':'점수 현황')
  scoreLink.innerHTML=scores?icon('back')+'<span>닫기</span>':icon('chart')+'<span>점수 현황</span>'
}

// 게임의 DOM과 연결은 그대로 두고 현황판만 별도로 열고 닫습니다.
function openBoard(track){
  if(boardCleanup)return
  if(mode==='awards'&&!main.querySelector('#ceremony.complete')){
    cleanup?.()
    cleanup=null
    mode=null
    main.replaceChildren()
  }
  document.dispatchEvent(new Event('recreation-board-open'))
  gameScroll=window.scrollY
  if(track)history.pushState({scoreFrom:mode},'','/board')
  main.hidden=true
  board.hidden=false
  showRoute('scores')
  boardCleanup=mountBoard(board,ctx)
  window.scrollTo(0,0)
}
function hideBoard(resume=true){
  boardCleanup()
  boardCleanup=null
  board.replaceChildren()
  board.hidden=true
  main.hidden=false
  if(resume&&mode)showRoute(mode)
  window.scrollTo(0,gameScroll)
}
function closeBoard(){
  if(history.state?.scoreFrom && history.length>1)return history.back()
  history.replaceState(null,'','/')
  go('team',false)
}
scoreLink.onclick=()=>boardCleanup?closeBoard():go('scores')
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&boardCleanup&&!e.defaultPrevented&&!document.querySelector('dialog[open]')&&$('volume').hidden)closeBoard()
})
$('full').innerHTML=icon('full')
$('full').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }catch{toast('이 브라우저의 전체 화면 메뉴를 이용해 주세요.')}
}
document.addEventListener('fullscreenchange',()=>{$('full').title=document.fullscreenElement?'전체 화면 끝내기':'전체 화면'})
document.addEventListener('click',e=>{
  const dest=e.target.closest('[data-go]')
  if(!dest)return
  if(menu.open)menu.close()
  go(dest.dataset.go)
})
const ctx={api,login,get mode(){return boardCleanup?'scores':mode},get connected(){return connected},toast,go,qr,command,onState,icon,mascot,tone,cheer,stopCheer,heading,dialog,confirmAction,get state(){return state},get admin(){return admin}}
function go(dest,track=true,curtain){
  if(dest==='awards'&&!curtain){
    if(admin&&mode==='awards'&&boardCleanup&&main.querySelector('#ceremony.complete'))return hideBoard()
    history.replaceState(null,'','/board')
    dest='scores'
  }
  if(!Object.hasOwn(labels,dest))dest='team'
  if(!['team','mic','scores'].includes(dest)&&!admin)return login(dest)
  if(dest==='scores')return openBoard(track)
  if(boardCleanup){
    if(track&&dest===mode&&!curtain)return closeBoard()
    hideBoard(!curtain)
  }
  if(mode===dest&&!curtain)return
  cleanup?.();disconnect();main.replaceChildren();cleanup=null;mode=dest
  showRoute(dest,Boolean(curtain))
  if(track){
    const url=dest==='admin'?'/admin':dest==='team'?'/':'/#'+dest
    if(location.pathname+location.hash!==url)history.pushState(null,'',url)
  }
  window.scrollTo(0,0)
  if(dest==='team')cleanup=mountTeam(main,ctx)
  if(dest==='race'||dest==='admin')connect()
  if(dest==='mic')cleanup=mountMic(main,ctx)
  if(dest==='race'){
    main.innerHTML='<p class="foot">경기장에 연결 중입니다.</p>'
    const release=onState(s=>{if(s.race){release();cleanup=mountRace(main,ctx)}})
    cleanup=release
  }
  if(['movie','music','eyes'].includes(dest))cleanup=mountQuiz(main,dest,ctx)
  if(dest==='admin')cleanup=mountAdmin(main,ctx)
  if(dest==='awards')cleanup=mountAwards(main,ctx,roster,curtain)
  if(dest==='laugh')cleanup=mountLaugh(main,ctx)
}
function route(){return ({'/admin':'admin','/admin/':'admin','/board':'scores','/board/':'scores'})[location.pathname]||location.hash.slice(1)||'team'}
const preview=new URLSearchParams(location.search).get('preview')
if(isPreview(preview)&&location.pathname==='/'){
  showPreview(preview,main,ctx)
}else{
  initThemes(ctx)
  if(['/join','/join/'].includes(location.pathname)){
    $('bar').hidden=true
    document.body.dataset.mode='join'
    document.title='Recreation Kit | 팀명과 사진 등록'
    cleanup=mountJoin(main,ctx)
  }else if(['/mic','/mic/'].includes(location.pathname)){
    $('bar').hidden=true;go('mic',false)
  }else{
    setScene=initMixer({icon,toast,isStage:()=>(mode||route())!=='admin'})
    addEventListener('popstate',()=>{if(menu.open)menu.close();if(popup.open)popup.close();go(route(),false)})
    addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
    api('session').then(s=>admin=s.admin).catch(()=>toast('서버 연결을 확인해 주세요.')).finally(()=>go(route(),false))
  }
}
