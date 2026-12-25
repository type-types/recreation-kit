import {normalizeTeamNames} from './teamname.js'
export const escapeText=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches
export const displayName=(teamNames,i)=>teamNames[i]||String(i+1)+'팀'

export function editTeamNames(teams,teamNames,onSave,demo=false){
  const dialog=document.createElement('dialog')
  dialog.className='name-dialog'
  dialog.setAttribute('aria-labelledby','name-title')
  dialog.innerHTML=`<form>
    <h2 id="name-title">팀명 입력</h2>
    <p>팀당 10자까지 입력할 수 있습니다. 빈칸은 팀 번호로 표시됩니다.</p>
    ${teams.map((team,i)=>`<label><span>${i+1}팀</span><input type="text" name="team" placeholder="${i+1}팀" autocomplete="off" maxlength="40" aria-label="${i+1}팀 이름" value="${escapeText(teamNames[i]||'')}" ${i===0?'autofocus':''}><small>${team.map(escapeText).join(', ')}</small></label>`).join('')}
    <div role="alert"></div>
    <footer><button type="button">취소</button><button type="submit">${demo?'시안에 적용':'팀명 저장'}</button></footer>
  </form>`
  document.body.append(dialog)
  const form=dialog.querySelector('form')
  const controls=Array.from(form.querySelectorAll('input'))
  const alert=form.querySelector('[role=alert]')
  const cancel=form.querySelector('[type=button]')
  const submit=form.querySelector('[type=submit]')
  const last=document.activeElement
  cancel.onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(submit.disabled)e.preventDefault()}
  dialog.onclose=()=>{dialog.remove();if(last?.isConnected)last.focus({preventScroll:true})}
  form.onsubmit=async e=>{
    e.preventDefault()
    if(submit.disabled)return
    const validation=normalizeTeamNames(controls.map(el=>el.value),teams.length)
    if(validation.error){
      const i=validation.index??0
      alert.textContent=(i+1)+'팀 이름을 확인해 주세요. '+validation.error
      controls[i].select();return
    }
    const names=validation.teamNames
    alert.textContent=''
    submit.disabled=cancel.disabled=true
    controls.forEach(input=>input.readOnly=true)
    try{await onSave(names);dialog.close()}
    catch(err){alert.textContent=err.message}
    finally{
      submit.disabled=cancel.disabled=false
      controls.forEach(input=>input.readOnly=false)
    }
  }
  dialog.showModal()
  controls[0].select()
  return dialog
}

// 팀장은 처음부터 고정하고 팀원들은 차례로 경로 끝에 도착합니다.
export function schedule({teams,captains}){
  const delays=new Map()
  let step=0
  for(let j=0;j<Math.max(...teams.map(t=>t.length));j++){
    teams.forEach((t,i)=>{
      if(!t[j])return
      delays.set(t[j],t[j]===captains[i]?-1:step++ * 205)
    })
  }
  return {delays,duration:step?step*205+1260:900}
}

export function packetRoutes(data,teamNames,playing,compact=false){
  const {names,teams,captains}=data
  const {delays}=schedule(data)
  const count=teams.length
  const width=compact?510:1280
  const height=compact?Math.max(500,names.length*46,count*168):Math.max(486,names.length*45,count*146)
  const inlet=compact?108:207,outlet=compact?260:808
  const leftH=height/Math.max(6,names.length)
  const rowH=height/count
  const leftMargin=(height-leftH*names.length)/2
  const lines=[],inputs=[],outputs=[]
  const font=(str,cap,max)=>`font-size="${Math.min(cap,max/Math.max(Array.from(str).length,1))}"`
  const styles=['#ff6674','#eff2f6','#aab8d0','#e9b9a3']
  const segments=teams.map((team,i)=>{
    const y=rowH*(i+.5)
    const x=outlet+(compact?18:46)
    const title=displayName(teamNames,i)
    const points=team.map((name,j)=>{
      const spot=names.indexOf(name)
      const first=leftMargin+leftH*(spot+.5)
      const captain=captains[i]===name
      const lag=delays.get(name)
      const pulse=playing&&!captain?' incoming':''
      const id='route'+spot
      const color=styles[i]
      const join=y+(j-(team.length-1)/2)*(compact?5:8)
      const span=outlet-inlet
      const d=`M${inlet} ${first} h${span*.08} C${inlet+span*.49} ${first},${outlet-span*.49} ${join},${outlet-span*.08} ${join} H${outlet}`
      const trace=`<g style="--line:${color};--lag:${lag}ms" class="route c${i}${pulse}"><path d="${d}" stroke="#131519" stroke-width="5.5"/>
        <path class="wire" id="${id}" pathLength="1" d="${d}" stroke="${color}" stroke-width="${captain?2.6:1.7}"/>
        <circle cx="${inlet}" cy="${first}" r="4" class="source" fill="${color}"/>
        <circle class="land" cx="${outlet}" cy="${join}" r="3" fill="${color}"/>
        ${pulse?`<circle r="6" fill="white" opacity="0" class="flash">
        <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.03;0.97;1" dur=".88s" begin="${lag}ms"/>
        <animateMotion dur=".88s" path="${d}" begin="${lag}ms" /></circle>`:''}</g>`
      lines.push(trace)
      inputs.push(`<g transform="translate(0 ${first})" fill="white">
        ${compact?'':`<text class="technical" x="0" y="5" fill="#989da6" font-size="15">${String(spot+1).padStart(2,'0')}</text>`}
        <text x="${compact?2:45}" y="8" ${font(name,compact?21:24,compact?94:143)} font-weight="600">${escapeText(name)}</text>
        </g>`)
      return {name,captain,lag,pulse}
    })
    const cols=compact?2:team.length>4?3:team.length
    const rows=Math.ceil(team.length/cols)
    const colWidth=Math.min(compact?112:108,(width-x)/cols)
    const titleY=y+(compact?0:1)-(rows-1)*16
    const titleSize=compact?31:39
    outputs.push(`<g>
      ${i?`<path stroke="#424449" d="M${x} ${rowH*i}H${width}"/>`:''}
      <text x="${x}" y="${titleY-18}" fill="${styles[i]}" font-size="${compact?16:18}" font-weight="600">${teamNames[i]?i+1+'팀 / ':''}${team.length}명</text>
      <text x="${x}" y="${titleY+20}" ${font(title,titleSize,width-x-4)} font-weight="750" fill="white">${escapeText(title)}</text>
      ${points.map(({name,captain,pulse,lag},j)=>{
        const memberX=x+j%cols*colWidth
        const memberY=titleY+54+Math.floor(j/cols)*31
        return `<g class="land${pulse}" style="--lag:${lag}ms">
          ${captain?`<path d="M${memberX} ${memberY-8}l6 -6 6 6 -6 6Z" fill="${styles[i]}"/>`:''}
          <text x="${memberX+(captain?18:0)}" y="${memberY}" ${font(name,compact?20:23,colWidth-(captain?20:5))} font-weight="550" fill="#e3e5e9">${escapeText(name)}</text></g>`
      }).join('')}
    </g>`)
    return team.map(escapeText).join(', ')
  })
  return `<svg class="packets" viewBox="0 -8 ${width} ${height+16}" role="img" aria-label="${segments.map((v,i)=>escapeText(displayName(teamNames,i))+' '+v).join(' / ')}">
    <g fill="none">${lines.join('')}</g>${inputs.join('')}${outputs.join('')}</svg>`
}
