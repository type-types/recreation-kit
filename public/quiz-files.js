import {defaultParts} from './parts.js'

const audioTypes='audio/*,.mp3,.wav,.m4a,.ogg,.aac,.opus,.flac,.mp4,.webm'
const imageTypes='image/jpeg,image/png,image/webp,image/avif'
const labels=['눈','코','입']
const memory=new Map()
let db

function store(){
  return db??=new Promise((resolve,reject)=>{
    const req=indexedDB.open('recreation-quiz-files',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('sets')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=req.onblocked=()=>reject(new Error())
  })
}
export async function readFiles(mode,defaults){
  if(memory.has(mode))return memory.get(mode)
  try{
    const database=await store()
    const items=await new Promise((resolve,reject)=>{
      const req=database.transaction('sets').objectStore('sets').get(mode)
      req.onsuccess=()=>resolve(req.result)
      req.onerror=reject
    })
    if(items?.length===defaults.length){
      for(const [i,item] of items.entries()){
        const file=item.file
        if(file?.bytes instanceof ArrayBuffer)item.file=new File([file.bytes],file.name,{type:file.type})
        if(typeof file==='string'&&defaults[i].file){
          items[i]={...defaults[i],parts:item.parts,title:item.title}
        }else if(!(item.file instanceof Blob))delete item.file
        item.slot=defaults[i].slot
        item.example=defaults[i].example
      }
      memory.set(mode,items)
      return items
    }
  }catch{}
  return defaults.slice()
}
async function writeFiles(mode,items){
  memory.set(mode,items)
  try{
    const database=await store()
    const save=rows=>new Promise((resolve,reject)=>{
      const transaction=database.transaction('sets','readwrite')
      transaction.onabort=transaction.onerror=reject
      transaction.oncomplete=resolve
      transaction.objectStore('sets').put(rows,mode)
    })
    try{
      await save(items)
    }catch{
      // 일부 브라우저는 비공개 창에서 File 대신 바이트 배열만 저장할 수 있습니다.
      const rows=[]
      for(const item of items){
        const file=item.file
        rows.push(file instanceof File?
          {...item,file:{name:file.name,type:file.type,bytes:await file.arrayBuffer()}}:item)
      }
      await save(rows)
    }
    return true
  }catch{return false}
}

function editParts(panel,item,done){
  const sub=document.createElement('dialog')
  sub.className='q-settings parts-editor'
  sub.innerHTML=`<div class="q-setup-head"><h2>사진 범위 조정</h2><button class="q-btn" data-cancel>취소</button></div>
    <p>각 영역을 끌어 옮기고 오른쪽 아래 모서리로 크기를 조절하세요.</p>
    <div class="parts-preview"><img alt="원본 사진" draggable="false"></div>
    <div class="q-tools"><button class="q-btn" data-whole>이미 잘라 둔 사진</button><button class="q-btn q-yellow" data-crop>적용</button></div>`
  panel.append(sub)
  const parts=(item.parts||defaultParts()).map(part=>({...part}))
  const src=typeof item.file==='string'?item.file:URL.createObjectURL(item.file)
  const preview=sub.querySelector('.parts-preview')
  const image=preview.querySelector('img')
  image.src=src
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n))
  parts.forEach((rect,i)=>{
    const region=document.createElement('div')
    region.tabIndex=0
    region.ariaLabel=labels[i]+' 범위, 방향키로 이동, Shift와 방향키로 크기 변경'
    region.innerHTML='<b>'+labels[i]+'</b><i></i>'
    preview.append(region)
    function paint(){
      Object.assign(region.style,{left:100*rect.x+'%',top:100*rect.y+'%',width:100*rect.w+'%',height:100*rect.h+'%'})
    }
    function move(start,dx,dy,resize){
      if(resize){
        rect.w=clamp(start.w+dx,.035,1-start.x)
        rect.h=clamp(start.h+dy,.018,1-start.y)
      }else{
        rect.x=clamp(start.x+dx,0,1-start.w)
        rect.y=clamp(start.y+dy,0,1-start.h)
      }
      paint()
    }
    region.onpointerdown=e=>{
      if(!e.isPrimary)return
      const resize=e.target.tagName==='I',start={...rect}
      region.setPointerCapture(e.pointerId)
      region.onpointermove=p=>{
        if(!region.hasPointerCapture(p.pointerId))return
        move(start,(p.clientX-e.clientX)/preview.clientWidth,(p.clientY-e.clientY)/preview.clientHeight,resize)
      }
    }
    region.onkeydown=e=>{
      const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[e.key]
      if(!delta)return
      e.preventDefault()
      move(rect,delta[0]*.005,delta[1]*.005,e.shiftKey)
    }
    paint()
  })
  sub.querySelector('[data-cancel]').onclick=()=>sub.close()
  sub.querySelector('[data-whole]').onclick=()=>{item.parts=null;sub.close();done()}
  sub.querySelector('[data-crop]').onclick=()=>{item.parts=parts;sub.close();done()}
  sub.onclose=()=>{
    if(item.file instanceof Blob)URL.revokeObjectURL(src)
    sub.remove()
  }
  sub.showModal()
}

export function setupFiles(root,mode,items,defaults,onSave){
  const music=mode==='music',eyes=mode==='eyes'
  const media=music?'음원':eyes?'사진':'포스터'
  const examples=defaults.filter(item=>item.example).length
  const draft=items.map(item=>({...item}))
  const panel=document.createElement('dialog')
  panel.className='q-settings quiz-editor'
  panel.setAttribute('aria-labelledby','q-config-title')
  panel.innerHTML=`
    <div class="q-setup-head"><h2 id="q-config-title">${media}${mode==='movie'?'와':'과'} 정답 설정</h2>
      <button class="q-btn" data-cancel>취소</button><button class="q-btn q-yellow" data-save>저장</button></div>
    <p>사용 권한이 있는 파일을 선택하고 정답을 입력해 주세요. 파일이 없는 칸은 건너뜁니다. 예시 정답은 자유롭게 바꿀 수 있습니다.</p>
    <p>직접 등록한 파일은 이 브라우저에 저장됩니다. 진행 중인 문제의 정답${music?'이':'과 이미지 미리보기가'} 운영진 큐시트에 공유됩니다.</p>
    ${eyes?'<p>사진마다 범위 조정으로 눈, 코, 입을 맞춰 주세요.</p>':''}
    <p>여러 파일을 등록할 때는 파일 이름 앞에 예시1, 예시2 또는 01부터 ${defaults.length-examples}까지 번호를 붙여 주세요.</p>
    <div class="q-tools"><button class="q-btn" data-batch>여러 파일 등록</button>
      <input type="file" accept="${music?audioTypes:imageTypes}" hidden><span role="status"></span></div>
    <ol></ol>`
  root.append(panel)
  const get=q=>panel.querySelector(q)
  const input=get('input'),note=get('[role=status]'),list=get('ol')
  let selected=null,working=false
  function choose(i){
    selected=i
    input.multiple=i===null
    input.value=''
    input.click()
  }
  function busy(value){
    working=value
    for(const control of panel.querySelectorAll('input:not([type=file]),button'))control.disabled=value
  }
  function render(i){
    const row=list.children[i],item=draft[i]
    const title=row.querySelector('[data-title]')
    const name=(item.example?'예시 '+(i+1):'문제 '+(i-examples+1))
    title.value=item.title||''
    const description=row.querySelector('small')
    description.textContent=typeof item.file==='string'?'기본 예시 사진':item.file?.name||'파일 미등록'
    if(music)row.querySelector('[data-artist]').value=item.artist||''
    if(eyes){
      const edit=row.querySelector('[data-parts]')
      edit.hidden=!item.file
      edit.textContent=item.parts?'범위 조정':'원본 사용 중'
    }
    row.querySelector('[data-pick]').textContent=item.file?'교체':'선택'
    row.querySelector('[data-pick]').setAttribute('aria-label',name+' '+media+' 선택')
    const clear=row.querySelector('[data-clear]')
    clear.hidden=!item.file&&!defaults[i].file
    clear.textContent=!item.file&&defaults[i].file?'예시 복원':'삭제'
  }
  draft.forEach((item,i)=>{
    const row=document.createElement('li')
    const name=item.example?'예시 '+(i+1):'문제 '+(i-examples+1)
    row.innerHTML=`<span>${name}</span><div>
      <input data-title aria-label="${name} 정답" placeholder="${music?'곡명':'정답'}" maxlength="100">
      ${music?'<input data-artist aria-label="'+name+' 가수" placeholder="가수 (선택)" maxlength="100">':''}
      <small></small></div><section>${eyes?'<button class="q-btn" data-parts>범위 조정</button>':''}
      <button class="q-btn" data-pick></button><button class="q-btn" data-clear>삭제</button></section>`
    row.querySelector('[data-title]').oninput=e=>{draft[i].title=e.target.value}
    if(music)row.querySelector('[data-artist]').oninput=e=>{draft[i].artist=e.target.value}
    if(eyes)row.querySelector('[data-parts]').onclick=()=>editParts(panel,draft[i],()=>render(i))
    row.querySelector('[data-pick]').onclick=()=>choose(i)
    row.querySelector('[data-clear]').onclick=()=>{
      const hadFile=Boolean(draft[i].file)
      draft[i]={...defaults[i]}
      if(hadFile)delete draft[i].file
      render(i)
    }
    list.append(row)
    render(i)
  })
  get('[data-batch]').onclick=()=>choose(null)
  get('[data-cancel]').onclick=()=>panel.close()
  get('[data-save]').onclick=async()=>{
    for(const item of draft){item.title=item.title?.trim();if(music)item.artist=item.artist?.trim()}
    const empty=draft.findIndex(item=>item.file&&!item.title)
    if(empty!==-1){
      note.textContent='정답을 입력해 주세요.'
      list.children[empty].querySelector('[data-title]').focus()
      return
    }
    busy(true)
    note.textContent='저장 중입니다.'
    const saved=await writeFiles(mode,draft)
    if(!panel.isConnected)return
    panel.close()
    onSave(draft,saved)
  }
  input.onchange=async()=>{
    const incoming=new Map()
    for(const file of input.files){
      const match=file.name.normalize('NFC').match(/^(예시\s*)?(\d{1,2})(?!\d)/)
      const n=Number(match?.[2])
      if(selected===null&&(!n||n>(match[1]?examples:draft.length-examples)))continue
      const i=selected??((match?.[1]?0:examples)+n-1)
      if(!Number.isInteger(i)||!draft[i]||!file.size)continue
      if(music?!file.type.startsWith('audio/')&&!/\.(mp3|wav|m4a|ogg|aac|opus|flac|mp4|webm)$/i.test(file.name)
              :!imageTypes.split(',').includes(file.type))continue
      incoming.set(i,incoming.has(i)?null:file)
    }
    let updated=0
    busy(true)
    try{
      for(const [i,file] of incoming){
        if(!file||!panel.isConnected)continue
        note.textContent=(music?'음원 준비 중 ':'이미지 확인 중 ')+(updated+1)+' / '+incoming.size
        const next={...draft[i],file}
        if(!music){
          const url=URL.createObjectURL(file)
          try{const img=new Image();img.src=url;await img.decode()}
          catch{continue}
          finally{URL.revokeObjectURL(url)}
          if(eyes)next.parts=defaultParts()
        }
        draft[i]=next
        render(i)
        updated++
      }
      const skipped=input.files.length-updated
      note.textContent=updated+'개 등록'+(skipped?', '+skipped+'개 제외. 번호 중복과 형식을 확인해 주세요.':'')+
        (eyes&&updated?' 사진 범위를 확인해 주세요.':'')
    }finally{busy(false)}
  }
  panel.oncancel=e=>{if(working)e.preventDefault()}
  panel.onclose=()=>panel.remove()
  panel.showModal()
}
