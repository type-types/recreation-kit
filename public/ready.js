// 확정된 팀 정보로만 완료 화면을 만듭니다. 팀원 명단은 다시 표시하지 않습니다.
export function showReady(panel,ctx,state,demo=false){
  const {index,name,photo,self,members}=state
  const who=members[self]?.name
  const card=document.createElement('section')
  card.className='panel join-sheet ready-card c'+index
  card.dataset.phase='published'
  card.setAttribute('role','status')
  card.innerHTML=`<div class="ready-content">
    <div class="ready-badge" aria-hidden="true">
      <svg viewBox="0 0 144 100" fill="none">
        <path class="ready-star" fill="currentColor" d="M20 12Q21 24 32 25Q21 26 20 38Q19 26 8 25Q19 24 20 12M126 51Q127 66 141 67Q127 68 126 83Q125 68 111 67Q125 66 126 51M117 6Q118 15 126 16Q118 17 117 26Q116 17 108 16Q116 15 117 6M19 68Q20 76 27 77Q20 78 19 86Q18 78 11 77Q18 76 19 68"/>
        <circle cx="72" cy="50" r="43" fill="var(--ready-color)" fill-opacity=".11" />
        <circle cx="72" cy="50" r="35" fill="var(--ready-color)"/>
        <path class="ready-check" pathLength="1" d="M55 50L67 62L90 38" stroke="var(--ready-ink)" stroke-width="7.5" stroke-linejoin="round" stroke-linecap="round"/>
      </svg>
    </div>
    <h1 class="ready-title">완료!</h1>
    <p class="ready-message"></p>
    <div class="ready-picture">${photo?'<img alt="우리 팀 사진">':ctx.mascot(index)}</div>
    <div class="ready-name"><span>${index+1}팀</span><bdi></bdi></div>
    ${demo?'<button type="button" class="plain">'+ctx.icon('reset')+' 다시 보기</button>':''}
  </div>`
  card.querySelector('.ready-message').textContent=(who?who+' 님, ':'')+'게임을 시작할 준비가 됐어요!'
  card.querySelector('.ready-name bdi').textContent=name
  if(photo)card.querySelector('img').src=photo
  if(demo)card.querySelector('button').onclick=()=>showReady(panel,ctx,state,true)
  panel.replaceChildren(card)
  window.scrollTo(0,0)
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const confetti=document.createElement('div')
  confetti.className='ready-confetti'
  confetti.setAttribute('aria-hidden','true')
  card.append(confetti)
  for(let i=0;i<36;i++){
    const fleck=document.createElement('i')
    confetti.append(fleck)
    const a=(i*137.5)*Math.PI/180
    const dx=Math.cos(a)*(95+i%5*36),dy=Math.sin(a)*(45+i%7*18)
    const spin=i%2?540:-420
    const pose=(x,y,turn)=>`translate(${x}px,${y}px) rotate(${turn}deg) rotateX(${turn*.69}deg)`
    const flight=fleck.animate([
      {transform:pose(0,0,0),opacity:0},
      {transform:pose(dx*.68,dy-54,spin*.25),opacity:.96,offset:.26},
      {transform:pose(dx*.93,dy+20,spin*.65),opacity:.9,offset:.64},
      {transform:pose(dx,dy+238,spin),opacity:0}
    ],{delay:370+(i%6)*24,duration:1010+(i%7)*110,easing:'ease-out',fill:'both'})
    flight.onfinish=()=>fleck.remove()
  }
}
