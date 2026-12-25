import {quizListening} from './audio.js'
import {presenter} from './presenter.js'
import {readFiles,setupFiles} from './quiz-files.js'

const position={eyes:0,music:0,movie:0}

function record() {
  return `<svg class="q-record" aria-hidden="true" viewBox="0 0 440 400" fill="none" stroke="#152142" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
    <path d="M43 86l24-16-6-36 45-17 7 39" fill="none" stroke-width="8"/>
    <path d="M60 33l46-17 2 12-46 18Z" fill="#ff5474"/>
    <ellipse cx="53" cy="74" rx="16" ry="11" transform="rotate(-20 53 74)" fill="#ff5474"/>
    <ellipse cx="100" cy="57" rx="16" ry="11" transform="rotate(-20 100 57)" fill="#ff5474"/>
    <path d="M385 37c2 21 9 27 29 32-20 2-27 8-30 28-4-19-9-25-30-29 20-4 26-10 31-31Z" fill="#fff"/>
    <path d="M45 275l11 25 26 3-19 18 5 28-23-13-24 12 6-27-20-19 27-3Z" fill="#fff"/>
    <path d="M399 292q-3 16 18 27l-8 18-17-12-10 31-11-3Z" fill="#6bafff"/>
    <ellipse cx="368" cy="357" rx="18" ry="13" fill="#6bafff"/>
    <circle cx="218" cy="210" r="164" fill="#152142"/>
    <g class="q-disc">
      <circle cx="218" cy="200" r="164" fill="#273661"/>
      <g stroke="#111f41" stroke-width="3">
        <circle cx="218" cy="200" r="143"/><circle cx="218" cy="200" r="130"/>
        <circle cx="218" cy="200" r="117"/><circle cx="218" cy="200" r="104"/>
        <circle cx="218" cy="200" r="91"/>
      </g>
      <g stroke="none" fill="#afc6ff" opacity=".38">
        <path d="M78 143a151 151 0 0 1 64-74l76 131Z"/>
        <path d="M152 64l17-7 49 143Z"/>
        <path d="M358 257a151 151 0 0 1-64 74l-76-131Z"/>
        <path d="M284 336l-17 7-49-143Z"/>
      </g>
      <circle cx="218" cy="200" r="78" fill="#ff5378"/>
      <circle cx="218" cy="200" r="64" stroke="#ff9cb6" stroke-width="3"/>
    </g>
    <g fill="white">
      <path d="M187 179c-8-21 11-37 32-37 22 0 38 13 38 34 0 23-25 27-26 43h-26c-4-25 23-30 23-43q0-10-11-10-8 0-9 12Z"/>
      <circle cx="217" cy="242" r="13"/>
    </g>
  </svg>`
}

function quiz(root,mode,slots,defaults,ctx) {
  const music=mode==='music', eyes=mode==='eyes'
  const title=music?'곡 맞추기':eyes?'눈 코 입':'영화 맞히기'
  const question=music?'이 노래의 제목은?':eyes?'누구일까요?':'이 영화의 제목은?'
  const media=music?'음원':eyes?'사진':'포스터'
  let phone,items,examples,total,index
  let revealed=false,lastClip=1,active=null,localUrl,photo
  root.classList.add(music?'q-music':'q-movie')
  if(eyes)root.classList.add('q-faces')
  root.innerHTML = `
    <div class="q-visual">
      ${music ? record() : '<div class="q-parts" hidden></div><img class="q-poster" alt=""><span class="q-missing" hidden>포스터를 열 수 없습니다.</span>'}
    </div>
    <div class="q-main">
      <div class="q-top">
        <h1>${title}</h1>
        <button type="button" class="q-btn q-config" title="행사 화면을 공유하기 전에 준비해 주세요. 정답이 표시됩니다."></button>
      </div>
      <div class="q-progress" aria-hidden="true"></div>
      <div class="q-center" aria-live="polite">
        <div class="q-counter"></div>
        <div class="q-prompt"></div>
        <div class="q-meta"></div>
        <small class="q-credit" hidden><a target="_blank" rel="noopener noreferrer"></a> / <a target="_blank" rel="noopener noreferrer"></a> / 퀴즈용 부분 확대</small>
      </div>
      ${music ? `<div class="q-player">
          <div class="q-clips">
            ${[1, 3, 5].map(n => `<button type="button" class="q-btn" data-clip="${n}"><span aria-hidden="true">▶</span> ${n}초</button>`).join('')}
          </div>
          <div class="q-repeat">
            <button type="button" class="q-btn" data-replay>다시 듣기</button>
            <button type="button" class="q-btn" data-stop disabled>정지</button>
          </div>
          <div class="q-playstatus" role="status"></div>
        </div>` : ''}
      <div class="q-nav">
        <button type="button" class="q-btn" data-prev>이전</button>
        <button type="button" class="q-btn q-yellow" data-answer>정답 공개</button>
        <button type="button" class="q-btn" data-next>다음</button>
      </div>
    </div>`
  const get = selector => root.querySelector(selector)
  const clips = [...root.querySelectorAll('[data-clip]')]
  const stopButton = get('[data-stop]')
  const configButton = get('.q-config')
  const status = get('.q-playstatus')
  const answer = get('[data-answer]')
  const prev = get('[data-prev]')
  const next = get('[data-next]')
  let poster = get('.q-poster')
  function stop() {
    if (!active) return
    const { audio, url, timer } = active
    active = null
    quizListening(false)
    clearTimeout(timer)
    audio.onplaying = audio.onerror = audio.onended = null
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
    root.classList.remove('q-playing')
    clips.forEach(button => button.removeAttribute('data-on'))
    stopButton.disabled = true
    status.textContent = ''
  }

  function play(seconds) {
    stop()
    const url = URL.createObjectURL(items[index].file)
    const audio = new Audio(url)
    const fail = () => {
      if (active?.audio !== audio) return
      stop()
      status.textContent = '재생할 수 없습니다. 다른 음원 파일을 선택해 주세요.'
    }
    lastClip = seconds
    active = {audio, url}
    quizListening(true)
    stopButton.disabled = false
    status.textContent = '재생 준비 중'
    audio.onplaying = () => {
      if (active?.audio !== audio) return
      quizListening(true)
      root.classList.add('q-playing')
      get('[data-clip="' + seconds + '"]').dataset.on = ''
      status.textContent = seconds + '초 듣는 중'
      // 재생 준비 시간은 제외하고 같은 곡의 버퍼링 후에도 구간을 유지합니다.
      active.timer ??= setTimeout(() => {
        if (active?.audio === audio) stop()
      }, seconds * 1000)
    }
    audio.onerror = fail
    audio.onended = stop
    audio.play().catch(fail)
  }

  let loadingTimer,preview
  const parts=get('.q-parts')
  const missing=get('.q-missing')
  function clearPhoto(){
    clearTimeout(loadingTimer)
    preview=undefined
    if(photo)photo.onload=photo.onerror=null
    photo=null
    if(localUrl)URL.revokeObjectURL(localUrl)
    localUrl=null
  }
  function loadPhoto(item){
    clearPhoto()
    poster.hidden=parts.hidden=missing.hidden=true
    poster.removeAttribute('src')
    parts.replaceChildren()
    if(item.file instanceof Blob)localUrl=URL.createObjectURL(item.file)
    const image=photo=new Image()
    loadingTimer=setTimeout(()=>{
      missing.textContent=eyes?'사진을 불러오고 있습니다.':'포스터를 불러오고 있습니다.'
      missing.hidden=false
    },450)
    image.onerror=()=>{
      clearTimeout(loadingTimer)
      missing.textContent='사진을 열지 못했습니다.'
      missing.hidden=false
    }
    function ready(){
      if(photo!==image)return
      clearTimeout(loadingTimer)
      missing.hidden=true
      image.onload=null
      if(item.parts)for(const [i,part] of item.parts.entries()){
        const canvas=document.createElement('canvas')
        const {x,y,w,h}=part
        const width=image.naturalWidth,height=image.naturalHeight
        canvas.width=Math.min(1000,Math.max(1,Math.round(width*w)))
        canvas.height=Math.max(1,Math.round(canvas.width*height*h/(width*w)))
        canvas.setAttribute('aria-label',['눈','코','입'][i])
        canvas.getContext('2d').drawImage(image,x*width,y*height,w*width,h*height,0,0,canvas.width,canvas.height)
        parts.append(canvas)
      }
      image.alt=eyes?'인물 사진':'영화 포스터'
      image.className='q-poster'
      image.hidden=true
      poster.replaceWith(image)
      poster=image
      showPhoto()
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,320/Math.max(image.naturalWidth,image.naturalHeight))
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale))
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height)
      preview=canvas.toDataURL('image/jpeg',.72)
      if(preview.length>71000)preview=canvas.toDataURL('image/jpeg',.4)
      if(preview.length>71000)preview=undefined
      updateAnswer()
    }
    image.onload=ready
    image.src=localUrl||item.file
  }
  function showPhoto(){
    if(!photo?.naturalWidth||photo!==poster)return
    const cropped=parts.childElementCount>0&&!revealed
    poster.hidden=cropped
    parts.hidden=!cropped
  }
  function updateAnswer(){
    const item=items[index], example=index<examples
    const filmYear=mode==='movie'&&item.title===defaults[slots.indexOf(item)].title?item.year:null
    const detail=music?item.artist||'':filmYear?String(filmYear):''
    const credit=get('.q-credit')
    credit.hidden=typeof item.file!=='string'||!item.license
    if(!credit.hidden){
      const [source,license]=credit.querySelectorAll('a')
      source.href=item.source
      source.textContent=item.artist
      license.href=item.licenseUrl
      license.textContent=item.license
    }
    root.classList.toggle('q-revealed',revealed)
    get('.q-prompt').textContent=revealed?item.title:question
    get('.q-meta').textContent=revealed?detail:''
    answer.textContent=revealed?'정답 숨기기':'정답 공개'
    answer.setAttribute('aria-expanded',String(revealed))
    if(!music)showPhoto()
    phone.update({question,parts:item.parts||undefined,preview,slot:item.slot,
      index:example?index:index-examples,total:example?examples:total,
      example,revealed,answer:item.title,detail})
  }
  function show(i){
    stop()
    index=i
    position[mode]=slots.indexOf(items[i])
    revealed=false
    lastClip=1
    const item=items[i], example=i<examples
    const n=example?i+1:i-examples+1, count=example?examples:total
    get('.q-counter').textContent=(example?'예시 ':'문제 ')+n+' / '+count
    get('.q-progress').innerHTML=Array.from({length:count},(_,j)=>j<n?'<i class="q-done"></i>':'<i></i>').join('')
    prev.disabled=i===0
    next.textContent=i===items.length-1?'처음으로':i===examples-1?'본 문제 시작':'다음'
    if(!music)loadPhoto(item)
    updateAnswer()
  }
  function prepare(startSlot){
    items=slots.filter(item=>item.file&&item.title)
    examples=items.filter(item=>item.example).length
    total=items.length-examples
    configButton.textContent=media+' 설정 '+items.length+'/'+slots.length
    root.classList.toggle('q-empty',!items.length)
    configButton.classList.toggle('q-yellow',!items.length)
    if(!items.length){
      phone?.stop()
      phone=null
      clearPhoto()
      root.classList.remove('q-revealed')
      get('.q-credit').hidden=true
      get('.q-prompt').textContent='문제를 준비해 주세요'
      get('.q-meta').textContent=media+' 설정에 예시 정답이 준비되어 있어요. 사용할 파일을 선택하면 시작할 수 있습니다.'
      if(!music){
        poster.removeAttribute('src')
        parts.replaceChildren()
      }
      return
    }
    phone??=presenter(mode,ctx.toast)
    show(Math.max(0,items.indexOf(slots[startSlot])))
  }
  configButton.onclick=()=>{
    stop()
    setupFiles(root,mode,slots,defaults,(updated,saved)=>{
      const startSlot=slots.indexOf(items[index])
      slots=updated
      prepare(startSlot)
      ctx.toast(saved?'이 브라우저에 저장했습니다.':'저장 공간이 부족하거나 차단되어 이 탭에서만 사용할 수 있습니다.')
    })
  }
  if(music){
    clips.forEach(button=>button.onclick=()=>play(Number(button.dataset.clip)))
    get('[data-replay]').onclick=()=>play(lastClip)
    stopButton.onclick=stop
    document.addEventListener('recreation-board-open',stop)
  }
  prev.onclick=()=>show(index-1)
  next.onclick=()=>show(index===items.length-1?0:index+1)
  answer.onclick=()=>{
    stop()
    revealed=!revealed
    updateAnswer()
  }
  function key(e){
    if(!items.length||e.defaultPrevented||e.repeat||e.altKey||e.metaKey||e.ctrlKey||root.closest('[hidden]')||
        document.querySelector('dialog[open], #volume:not([hidden])'))return
    if(e.key==='ArrowLeft')prev.click()
    else if(e.key==='ArrowRight')next.click()
    else if(e.code==='Space'&&e.target===document.body)answer.click()
    else return
    e.preventDefault()
  }
  prepare(position[mode])
  document.addEventListener('keydown',key)
  return ()=>{
    document.removeEventListener('recreation-board-open',stop)
    phone?.stop()
    stop()
    clearPhoto()
    document.removeEventListener('keydown',key)
    root.querySelectorAll('dialog').forEach(d=>d.close())
  }
}

export function mountQuiz(el,mode,ctx){
  const root=document.createElement('section')
  root.className='q-stage'
  el.replaceChildren(root)
  let disposed=false,cleanup
  async function init(){
    root.textContent='문제를 준비하고 있습니다.'
    try{
      const response=await fetch('/examples.json')
      if(!response.ok)throw new Error()
      const data=await response.json()
      const defaults=data[mode].map((item,i)=>({...item,example:i<2,slot:i<2?i:i-2}))
      const slots=await readFiles(mode,defaults)
      if(!disposed)cleanup=quiz(root,mode,slots,defaults,ctx)
    }catch{
      if(disposed)return
      root.innerHTML='<p>문제를 열지 못했습니다.</p><button class="q-btn">다시 시도</button>'
      root.querySelector('button').onclick=init
    }
  }
  init()
  return ()=>{
    disposed=true
    cleanup?.()
    root.remove()
  }
}
