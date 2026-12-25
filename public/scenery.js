const copies=(count,draw)=>Array.from({length:count},(_,i)=>draw(i)).join('')

function christmas(w,rand){
  return copies(3,i=>`<g class="snow snow${i}">${copies(Math.round(w/32),()=>`<circle cx="${rand()*w}" cy="${rand()*1170-270}" r="${1.3+i*1.4}" fill="#ffffff" opacity="${.4+rand()*.5}"/>`)}</g>`)
}

function routing(w){
  return `<g stroke-width="1.4" fill="none">${copies(13,i=>{
    const path=`M0 ${88+i*19}C${w*.37} ${88+i*19} ${w*.32} ${750+i*12} ${w} ${750+i*12}`
    const stroke=i%4?'#9eb5d1':'#ff596e'
    return `<path d="${path}" stroke="${stroke}" opacity=".19"/><path class="signal" stroke="${stroke}" d="${path}" opacity=".72" stroke-dasharray="7 1700" style="animation-delay:-${i*1.8}s"/>`
  })}</g>`
}

export function renderScene(theme){
  const bg=document.getElementById('scenery')
  const draw={winter:christmas,packet:routing}[theme]
  if(!draw){bg.replaceChildren();return}
  let seed=42
  const random=()=>{seed=(seed*16807)%2147483647;return seed/2147483647}
  const w=Math.max(480,Math.min(2200,Math.round(innerWidth*900/innerHeight)))
  bg.innerHTML=`<svg viewBox="0 0 ${w} 900" preserveAspectRatio="none" aria-hidden="true">${draw(w,random)}</svg>`
}
