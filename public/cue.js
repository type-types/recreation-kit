const $=id=>document.getElementById(id)
const preference='recreation-admin-panel'
export const adminPanels=`
  <div class="line admin-heading">
    <h1 class="cue-sr">운영진</h1>
    <div class="panel-choice" role="group" aria-label="운영진 화면">
      <button data-panel="score" aria-pressed="true">채점</button>
      <button data-panel="cue" aria-pressed="false">진행자 큐시트</button>
    </div>
    <span id="online">연결 중</span>
  </div>
  <section id="cue-sheet" hidden>
    <p id="cue-empty">행사 화면에서 문제를 열면 여기에 표시됩니다.</p>
    <article id="cue-page" hidden>
      <header class="line"><span id="cue-label"></span><span id="cue-status"></span></header>
      <div id="cue-body" aria-live="polite" aria-atomic="true">
        <div id="cue-image" hidden></div>
        <div id="cue-copy">
          <h2 id="cue-question"></h2>
          <div class="cue-solution"><span>정답</span><strong id="cue-answer"></strong><span id="cue-detail"></span></div>
        </div>
      </div>
      <div class="cue-notes">
        <div class="line"><h3>진행 멘트</h3><button id="cue-edit" class="cue-button">수정</button></div>
        <p id="cue-line" aria-live="polite"></p>
        <form id="cue-form" hidden>
          <textarea id="cue-text" required maxlength="300" rows="5" aria-label="진행 멘트 수정"></textarea>
          <p id="cue-hint" role="status"></p>
          <div class="line">
            <button type="button" id="cue-reset" class="cue-button">기본 멘트</button>
            <button type="button" id="cue-cancel" class="cue-button">취소</button>
            <button type="submit" id="cue-save" class="cue-button">저장</button>
          </div>
        </form>
      </div>
    </article>
  </section>`

function showImage(box,quiz,src){
  box.replaceChildren()
  box.hidden=!src
  if(!src)return
  const img=new Image()
  const cropped=quiz.parts&&!quiz.revealed
  img.alt=quiz.game==='movie'?'문제 포스터':'문제 인물'
  box.classList.toggle('cue-parts',Boolean(cropped))
  img.onload=()=>{
    if(!cropped)return
    const nodes=quiz.parts.map(({x,y,w,h},i)=>{
      const canvas=document.createElement('canvas')
      canvas.setAttribute('aria-label',['눈','코','입'][i])
      const W=img.naturalWidth,H=img.naturalHeight
      canvas.width=Math.min(600,Math.max(1,Math.round(W*w)))
      canvas.height=Math.min(600,Math.max(1,Math.round(H*h)))
      canvas.getContext('2d').drawImage(img,x*W,y*H,w*W,h*H,0,0,canvas.width,canvas.height)
      return canvas
    })
    box.replaceChildren(...nodes)
  }
  img.onerror=()=>{box.textContent='사진을 불러오지 못했습니다.'}
  if(!cropped)box.append(img)
  img.src=src
}

export function setupCue(root,ctx){
  const sheet=$('cue-sheet'),form=$('cue-form'),input=$('cue-text')
  const buttons=[...root.querySelectorAll('[data-panel]')]
  const drafts=new Map()
  let current,active=false,shownKey,shownMedia,saving
  function toggle(panel){
    active=panel==='cue'
    root.classList.toggle('reading-cue',active)
    sheet.hidden=!active
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.panel===panel))
    render()
  }
  for(const b of buttons)b.onclick=()=>{
    toggle(b.dataset.panel)
    try{localStorage.setItem(preference,b.dataset.panel)}catch{}
  }
  function formState(){
    const cue=current?.cue
    if(!cue)return
    const draft=drafts.get(cue.key)
    const editing=!!draft
    form.hidden=!editing
    $('cue-edit').hidden=editing
    $('cue-line').hidden=editing
    $('cue-edit').textContent=cue.line?'수정':'멘트 추가'
    if(!editing)return
    if(input.value!==draft.line)input.value=draft.line
    const changed=cue.revision!==draft.revision
    const busy=saving===cue.key
    $('cue-hint').textContent=changed?'다른 운영진이 수정했습니다. 취소하면 새 멘트를 볼 수 있습니다.':'저장하면 모든 운영진에게 반영됩니다.'
    for(const control of form.elements)control.disabled=busy
    $('cue-save').disabled=busy||changed||!input.value.trim()
  }
  function render(){
    if(!active)return
    const {quiz,cue}=current||{}
    const ready=!!(ctx.connected&&quiz&&cue)
    $('cue-page').hidden=!ready
    $('cue-empty').hidden=ready
    if(!ready){
      $('cue-empty').textContent=ctx.connected?'행사 화면에서 문제를 열면 여기에 표시됩니다.':'진행 화면과 연결 중입니다.'
      shownKey=shownMedia=null
      $('cue-image').replaceChildren()
      return
    }
    if(shownKey!==cue.key){
      shownKey=cue.key
      if(document.activeElement===input)input.blur()
      window.scrollTo(0,0)
    }
    const src=cue.preview
    const mediaKey=JSON.stringify([cue.key,src,quiz.parts,quiz.game==='eyes'&&quiz.revealed])
    if(shownMedia!==mediaKey){
      shownMedia=mediaKey
      // 이전 사진의 로딩이 늦어도 새 문제 위에 그리지 않습니다.
      const box=$('cue-image').cloneNode(false)
      $('cue-image').replaceWith(box)
      showImage(box,quiz,src)
    }
    const update=(id,text)=>{const node=$(id);if(node.textContent!==text)node.textContent=text}
    update('cue-label',$('quiz-label').textContent)
    update('cue-status',quiz.revealed?'정답 공개 중':'정답 공개 전')
    $('cue-status').classList.toggle('public',quiz.revealed)
    update('cue-question',quiz.question)
    update('cue-answer',quiz.answer)
    update('cue-detail',quiz.game==='laugh'?'':quiz.detail)
    update('cue-line',cue.line)
    formState()
  }
  $('cue-edit').onclick=()=>{
    const {key,line,revision}=current.cue
    drafts.set(key,{line,revision})
    formState()
    input.focus()
  }
  input.oninput=()=>{
    const draft=drafts.get(current.cue.key)
    if(draft){draft.line=input.value;formState()}
  }
  $('cue-reset').onclick=()=>{
    input.value=current.cue.standard
    input.oninput()
    input.focus()
  }
  $('cue-cancel').onclick=()=>{
    drafts.delete(current.cue.key)
    formState()
    $('cue-edit').focus()
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    const {cue,quiz}=current
    const draft=drafts.get(cue.key)
    if(!draft||saving||!draft.line.trim()||!ctx.connected)return
    saving=cue.key
    formState()
    try{
      const {game,index,example,slot,answer}=quiz
      const result=await ctx.command('setCue',{cue:{game,index,example,slot,answer,...draft}})
      drafts.delete(cue.key)
      if(!sheet.isConnected)return
      if(current?.cue?.key===cue.key&&current.cue.revision<result.revision){
        current.cue={...current.cue,line:draft.line.trim(),revision:result.revision}
      }
      ctx.toast('진행 멘트를 저장했습니다.')
    }catch(error){if(sheet.isConnected)ctx.toast(error.message)}
    finally{saving=null;if(sheet.isConnected)render()}
  }
  let panel
  try{panel=localStorage.getItem(preference)}catch{}
  toggle(panel==='cue'?'cue':'score')
  return state=>{current=state;render()}
}
