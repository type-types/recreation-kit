import {presenter} from './presenter.js'

export function mountLaugh(el,ctx) {
  const controller = new AbortController()
  let cleanup
  async function load() {
    el.textContent = '문제를 준비하고 있습니다.'
    try {
      const response = await fetch('/laugh.json', {signal:controller.signal})
      if (!response.ok) throw new Error()
      const questions = await response.json()
      if (!controller.signal.aborted) cleanup = showQuestions(el,ctx,questions)
    } catch {
      if (controller.signal.aborted) return
      el.innerHTML = '<p class="foot">문제를 불러오지 못했습니다. <button class="btn">다시 시도</button></p>'
      el.querySelector('button').onclick = load
    }
  }
  load()
  return () => {controller.abort(); cleanup?.()}
}

function showQuestions(el,ctx,questions) {
  const phone = presenter('laugh',ctx.toast)
  el.innerHTML = `<section class="shell laugh">
    ${ctx.heading('웃으면 안되는 게임')}
    <div class="panel laugh-card" aria-live="polite" aria-atomic="true">
      <div class="laugh-number"></div>
      <div class="laugh-content">
        <p class="laugh-question"></p>
        <p id="laugh-answer" hidden></p>
      </div>
    </div>
    <div class="laugh-controls">
      <button class="btn" data-prev>${ctx.icon('back')}이전</button>
      <button class="btn yellow" data-answer aria-controls="laugh-answer">정답 공개</button>
      <button class="btn" data-next></button>
    </div>
  </section>`
  const card = el.querySelector('.laugh-card')
  const prompt = el.querySelector('.laugh-question')
  const answer = el.querySelector('#laugh-answer')
  const reveal = el.querySelector('[data-answer]')
  const prev = el.querySelector('[data-prev]')
  const next = el.querySelector('[data-next]')
  const total = questions.length - 1
  let index = 0

  function setAnswer(visible) {
    answer.hidden = !visible
    answer.textContent = visible ? questions[index][1] : ''
    reveal.textContent = visible ? '정답 숨기기' : '정답 공개'
    reveal.setAttribute('aria-expanded', String(visible))
    phone.update({example:index===0, index:Math.max(0,index-1), total:index?total:1,
      question:questions[index][0], revealed:visible, answer:questions[index][1], detail:questions[index][2]||''})
    if (visible) ctx.tone()
  }

  function show(i) {
    index = i
    const [question] = questions[i]
    card.querySelector('.laugh-number').textContent = i ? `문제 ${i} / ${total}` : '예시 문제'
    prompt.textContent = question
    card.classList.toggle('laugh-long', question.length > 46)
    setAnswer(false)
    prev.disabled = i === 0
    next.innerHTML = i === total ? '처음으로' + ctx.icon('reset') : '다음' + ctx.icon('arrow')
  }

  prev.onclick = () => show(index - 1)
  next.onclick = () => show(index === total ? 0 : index + 1)
  reveal.onclick = () => setAnswer(answer.hidden)
  function onKey(event) {
    if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
        el.hidden || document.querySelector('dialog[open], #volume:not([hidden])')) return
    if (event.key === 'ArrowLeft') prev.click()
    else if (event.key === 'ArrowRight') next.click()
    else if (event.code === 'Space' && event.target === document.body) reveal.click()
    else return
    event.preventDefault()
  }
  show(0)
  document.addEventListener('keydown', onKey)
  return () => {
    document.removeEventListener('keydown', onKey)
    phone.stop()
  }
}
