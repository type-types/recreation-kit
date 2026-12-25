// 배경음악과 효과음은 같은 오디오 컨텍스트의 독립된 출력 단자를 사용합니다.
const defaults={bgm:22,sound:80}
const channels={}
let ac,player,musicBed,listening=false,highlight=0
const files=new Map()
export function quizListening(active){
  listening=active
  const channel=channels.bgm
  if(channel.output)channel.output.gain.setTargetAtTime(active?0:channel.level/100,ac.currentTime,active ? .01 : .12)
}
for(const [id,initial] of Object.entries(defaults)){
  let level=initial
  try{
    const saved=localStorage.getItem('recreation-volume-'+id)
    if(saved!==null && /^([0-9]{1,2}|100)$/.test(saved))level=Number(saved)
  }catch{}
  channels[id]={level,previous:level||initial}
}
function unlock(){
  const AudioCtx=window.AudioContext||window.webkitAudioContext
  if(!AudioCtx)return false
  if(!ac){
    ac=new AudioCtx()
    for(const channel of Object.values(channels)){
      channel.output=ac.createGain()
      channel.output.gain.value=listening&&channel===channels.bgm?0:channel.level/100
      channel.output.connect(ac.destination)
    }
    musicBed=ac.createGain()
    musicBed.connect(channels.bgm.output)
  }
  if(ac.state!=='running')ac.resume().catch(()=>{})
  return true
}

// 파일은 이 탭에서만 재생하며, 교체할 때 이전 URL을 해제합니다.
export function prepareAwards(){
  if(!player||!unlock())return ()=>{}
  musicBed.gain.setTargetAtTime(0,ac.currentTime,.11)
  return ()=>musicBed.gain.setTargetAtTime(1,ac.currentTime,.04)
}

export function playAwardMusic(){
  const track=files.get('ranking')
  if(!track||track!==player||track.paused||highlight<3||highlight>=track.duration)return null
  const start=highlight-3
  track.currentTime=start
  return {progress:()=> (track.currentTime-start)/3}
}

function playEffect(id){
  const effect=files.get(id)
  if(!effect||!channels.sound.level||!unlock())return
  effect.currentTime=0
  effect.play().catch(()=>{})
}
export function stopCheer(){files.get('cheer')?.pause()}
export function cheer(){playEffect('cheer')}
export function tone(){playEffect('tone')}

export function initMixer({icon,toast,isStage}){
  const $=id=>document.getElementById(id)
  const box=$('volume')
  const titles={bgm:'배경음악',sound:'효과음'}
  let selected,drag,failed=false,unlocked=false,ranking=false,silent=false
  function startMusic(){
    if(silent||!channels.bgm.level)return
    player=files.get(ranking?'ranking':'stage')||files.get('stage')
    if(!player||!player.paused||!unlock())return
    if(player.error)player.load()
    player.play().then(()=>{failed=false}).catch(err=>{
      if(err.name==='AbortError'||!channels.bgm.level)return
      if(!failed)toast('배경음악을 재생할 수 없습니다. 음악 버튼을 눌러 다시 시도해 주세요.')
      failed=true
    })
  }
  function activate(e){
    if(!isStage()||(failed&&!e.target.closest('#bgm')))return
    unlocked=true
    if(!player||player.paused||ac?.state!=='running')startMusic()
  }
  document.addEventListener('click',activate,true)
  document.addEventListener('keydown',e=>{
    if(['Enter',' '].includes(e.key)&&!e.repeat)activate(e)
  },true)
  box.innerHTML=`
    <div class="volume-head"><strong id="volume-title"></strong>
      <button id="volume-close" aria-label="음량 조절 닫기">${icon('close')}</button></div>
    <div class="volume-controls">
      <button id="quieter" aria-label="음량 줄이기">${icon('minus')}</button>
      <div id="dial" role="slider" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100" tabindex="0">
        <div class="dial-face"><strong></strong><span>%</span></div>
      </div>
      <button id="louder" aria-label="음량 높이기">${icon('plus')}</button>
    </div>
    <button id="toggle-audio"></button>
    <div id="local-sounds">
      <div data-for="bgm">
        <label>행사 음악<input type="file" accept="audio/*" data-track="stage"></label>
        <label>순위표와 시상식<input type="file" accept="audio/*" data-track="ranking"></label>
        <label>최종 순위에 맞출 시점 (초)<input id="highlight" type="number" min="3" step=".1" placeholder="선택 사항"></label>
      </div>
      <div data-for="sound">
        <label>짧은 알림음<input type="file" accept="audio/*" data-track="tone"></label>
        <label>환호성<input type="file" accept="audio/*" data-track="cheer"></label>
      </div>
      <small>선택한 소리는 이 탭에서만 사용합니다. 새로고침하면 초기화됩니다.</small>
    </div>`
  $('highlight').oninput=e=>{highlight=Number(e.target.value)}
  for(const input of box.querySelectorAll('[data-track]')){
    input.onchange=()=>{
      const file=input.files[0],id=input.dataset.track
      if(!file||!unlock())return
      const previous=files.get(id)
      if(previous){
        previous.pause()
        URL.revokeObjectURL(previous.src)
      }
      const music=id==='ranking'||id==='stage'
      const track=new Audio(URL.createObjectURL(file))
      track.loop=music
      ac.createMediaElementSource(track).connect(music?musicBed:channels.sound.output)
      files.set(id,track)
      track.onerror=()=>{if(files.get(id)===track)toast('재생 가능한 오디오 파일을 선택해 주세요.')}
      if(music){
        player?.pause()
        player=null
        unlocked=true
        failed=false
        startMusic()
      }else playEffect(id)
    }
  }
  const dial=$('dial')
  function render(id){
    const {level}=channels[id]
    const trigger=$(id)
    trigger.innerHTML=icon(id==='bgm'?(level?'music':'quiet'):(level?'sound':'mute'))
    trigger.title=titles[id]+' 음량 조절'
    trigger.setAttribute('aria-label',trigger.title)
    if(selected!==id)return
    $('volume-title').textContent=titles[id]
    for(const group of box.querySelectorAll('[data-for]'))group.hidden=group.dataset.for!==id
    dial.setAttribute('aria-label',titles[id]+' 음량')
    dial.setAttribute('aria-valuenow',level)
    dial.setAttribute('aria-valuetext',level?level+'%':'음소거')
    dial.style.setProperty('--sweep',level*2.7+'deg')
    dial.querySelector('strong').textContent=level
    $('toggle-audio').innerHTML=level?icon('mute')+'음소거':icon('sound')+'소리 켜기'
    $('quieter').disabled=!level
    $('louder').disabled=level===100
  }
  function setVolume(value,preview=true){
    const channel=channels[selected]
    const next=Math.max(0,Math.min(100,Math.round(value)))
    if(channel.level===next)return
    if(channel.level)channel.previous=channel.level
    channel.level=next
    try{localStorage.setItem('recreation-volume-'+selected,next)}catch{}
    if(unlock())channel.output.gain.setTargetAtTime(selected==='bgm'&&listening?0:next/100,ac.currentTime,.012)
    if(selected==='bgm'){
      if(next)startMusic()
      else player?.pause()
    }else if(!next){stopCheer();files.get('tone')?.pause()}
    else if(preview)tone()
    render(selected)
  }
  function place(){
    if(!selected)return
    const anchor=$(selected).getBoundingClientRect()
    const x=anchor.left+anchor.width/2
    const left=Math.max(8,Math.min(innerWidth-box.offsetWidth-8,x-box.offsetWidth/2))
    box.style.left=left+'px'
    box.style.top=(anchor.bottom+10)+'px'
    box.style.setProperty('--pin',(x-left)+'px')
    box.style.maxHeight=Math.max(120,innerHeight-anchor.bottom-18)+'px'
  }
  function close(focus=false){
    if(!selected)return
    const trigger=$(selected)
    trigger.setAttribute('aria-expanded','false')
    box.hidden=true
    selected=drag=null
    if(focus)trigger.focus({preventScroll:true})
  }
  for(const id of Object.keys(channels)){
    render(id)
    $(id).onclick=()=>{
      if(selected===id)return close()
      close()
      selected=id
      $(id).setAttribute('aria-expanded','true')
      render(id)
      box.hidden=false
      place()
      dial.focus({preventScroll:true})
    }
  }
  $('volume-close').onclick=()=>close(true)
  $('quieter').onclick=()=>setVolume(channels[selected].level-5)
  $('louder').onclick=()=>setVolume(channels[selected].level+5)
  $('toggle-audio').onclick=()=>{
    const channel=channels[selected]
    setVolume(channel.level?0:channel.previous)
  }
  dial.onkeydown=e=>{
    if(!selected||e.defaultPrevented)return
    const n=channels[selected].level
    const values={ArrowUp:n+1,ArrowRight:n+1,ArrowDown:n-1,ArrowLeft:n-1,PageUp:n+10,PageDown:n-10,Home:0,End:100}
    if(!Object.hasOwn(values,e.key))return
    e.preventDefault()
    setVolume(values[e.key])
  }
  // 가로 또는 세로로 끌어 미세 조정하고, 바깥 원을 누르면 그 각도로 이동합니다.
  dial.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return
    const rect=dial.getBoundingClientRect()
    const x=e.clientX-rect.left-rect.width/2,y=e.clientY-rect.top-rect.height/2
    const ring=Math.hypot(x,y)>rect.width*.39
    dial.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,level:channels[selected].level,ring,rect}
    if(ring)dial.onpointermove(e)
  }
  dial.onpointermove=e=>{
    if(!drag||!dial.hasPointerCapture(e.pointerId))return
    const {ring,rect,level,x,y}=drag
    if(ring){
      const angle=Math.atan2(e.clientX-rect.left-rect.width/2,rect.top+rect.height/2-e.clientY)*180/Math.PI
      setVolume(50+angle/2.7,false)
    }else setVolume(level+e.clientX-x+y-e.clientY,false)
  }
  dial.onlostpointercapture=()=>{
    if(drag&&selected==='sound')tone()
    drag=null
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&selected){e.preventDefault();close(true)}
  },true)
  function outside(e){
    if(selected&&!box.contains(e.target)&&!e.target.closest('#sound,#bgm'))close()
  }
  document.addEventListener('pointerdown',outside)
  document.addEventListener('focusin',outside)
  window.addEventListener('resize',place)
  window.addEventListener('scroll',()=>close(),{passive:true})
  window.addEventListener('popstate',()=>close())
  return function scene(mode,mute,opening=false){
    const next=mode==='scores'||mode==='awards'
    if(opening){
      unlocked=true
      const track=files.get('ranking')
      if(track)track.currentTime=0
    }
    if(!opening&&next===ranking&&mute===silent)return
    silent=mute
    ranking=next
    player?.pause()
    player=null
    failed=false
    if(unlocked&&!silent)startMusic()
  }
}
