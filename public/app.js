const el = id => document.getElementById(id)
const steps = [...document.querySelectorAll('[data-step]')]
const panels = [...document.querySelectorAll('[data-panel]')]
const checks = [...document.querySelectorAll('fieldset input')]
let step = 0
let media = 'photo'
let hasPlayedVideo = false
let reportText = ''

function changeStep(index) {
  step = index
  steps.forEach((button,i) => {
    if (i === step) button.setAttribute('aria-current','step')
    else button.removeAttribute('aria-current')
  })
  panels.forEach((panel,i) => { panel.hidden = i !== step })
  el('back').hidden = step === 0
  el('next').hidden = step === 3
  el('result').hidden = true
}
steps.forEach((button,i) => { button.onclick = () => changeStep(i) })
el('next').onclick = () => {
  if (step === 0 && !el('first').value.trim()) return el('first').reportValidity()
  if (step === 1 && !el('notes').value.trim()) el('notes').value = el('first').value
  changeStep(step + 1)
}
el('first').required = true
el('back').onclick = () => changeStep(step - 1)
const time = checks.find(check => check.value === 'time')
time.disabled = true
el('video').addEventListener('play',() => { hasPlayedVideo = true; time.disabled = false })
document.querySelectorAll('[data-media]').forEach(button => {
  button.onclick = () => {
    media = button.dataset.media
    document.querySelectorAll('[data-media]').forEach(item => item.setAttribute('aria-pressed',String(item === button)))
    el('video').hidden = media !== 'video'
    el('photo').hidden = media !== 'photo'
    if (media === 'photo') el('video').pause()
  }
})
function append(parent, tag, text) {
  const child = document.createElement(tag)
  child.textContent = text
  parent.append(child)
  return child
}
function sources(parent, items) {
  if (!items.length) return
  const details = append(parent,'details','')
  append(details,'summary',`검색 근거 ${items.length}개`)
  items.forEach(item => {
    append(details,'strong',item.title)
    append(details,'pre',item.excerpt)
  })
}
const origin = {practice:'연습 모드',rag:'AnythingLLM · 검색 근거 있음','no-source':'AnythingLLM · 검색 근거 없음',error:'생성 실패'}
async function api(path, options) {
  const response = await fetch(path,options)
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}
async function run(mode) {
  const result = el('result')
  const startStep = step
  result.hidden = false
  result.textContent = '작성 중…'
  el('feedback').disabled = el('report').disabled = true
  if (mode === 'report') el('download').hidden = true
  try {
    const data = await api('/api/' + mode,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({first:el('first').value,notes:el('notes').value,media:hasPlayedVideo ? 'video' : 'photo',types:checks.filter(check => check.checked).map(check => check.value)})
    })
    if (step !== startStep) return
    result.replaceChildren()
    append(result,'strong',origin[data.origin])
    append(result,'pre',data.text)
    sources(result,data.sources)
    if (mode === 'report') {
      reportText = [origin[data.origin],data.text,...data.sources.map(item => item.title + '\n' + item.excerpt)].join('\n\n')
      el('download').hidden = false
    }
  } catch (error) {
    if (step === startStep) result.textContent = error.message
  } finally {
    el('feedback').disabled = el('report').disabled = false
  }
}
el('feedback').onclick = () => run('feedback')
el('report').onclick = () => run('report')
el('download').onclick = () => {
  const url = URL.createObjectURL(new Blob([reportText],{type:'text/plain;charset=utf-8'}))
  const a = document.createElement('a')
  a.href = url
  a.download = '관찰-보고서.txt'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url),1000)
}
api('/api/status').then(status => {
  el('mode').textContent = status.rag ? '논문 자료를 검색해 질문과 보고서를 작성합니다.' : '연습 모드 · 기록에 따라 다음 관찰 질문을 안내합니다.'
  el('teacher-toggle').disabled = !status.teacher
}).catch(error => { el('mode').textContent = error.message })
el('teacher-toggle').onclick = () => {
  el('teacher').hidden = !el('teacher').hidden
  if (!el('teacher').hidden) el('teacher-key').focus()
}
el('teacher-form').onsubmit = async event => {
  event.preventDefault()
  const status = el('teacher-status')
  const records = el('records')
  records.replaceChildren()
  status.textContent = '기록 조회 중…'
  const Authorization = 'Bearer ' + el('teacher-key').value
  try {
    const rows = await api('/api/teacher',{headers:{Authorization}})
    status.textContent = `${rows.length}건`
    for (const row of rows) {
      const card = append(records,'article','')
      append(card,'strong',`${new Date(row.date).toLocaleString('ko-KR')} · ${row.student.slice(0,8)} · ${row.mode === 'report' ? '보고서' : '피드백'} · ${origin[row.output.origin]}`)
      append(card,'pre',`첫 기록\n${row.input.first}\n\n보강한 기록\n${row.input.notes}\n\n답변\n${row.output.text}`)
      sources(card,row.output.sources)
      const rating = append(card,'select','')
      rating.setAttribute('aria-label','답변 적절성')
      for (const value of ['적절','수정 필요','부적절']) append(rating,'option',value)
      if (row.review) rating.value = row.review.rating
      const comment = append(card,'textarea',row.review?.comment || '')
      comment.maxLength = 1500
      comment.setAttribute('aria-label','평가 의견')
      const save = append(card,'button','평가 저장')
      const feedback = append(card,'p','')
      feedback.setAttribute('role','status')
      save.onclick = async () => {
        try {
          await api('/api/teacher',{method:'POST',headers:{Authorization,'Content-Type':'application/json'},body:JSON.stringify({id:row.id,rating:rating.value,comment:comment.value})})
          feedback.textContent = '저장했습니다.'
        } catch (error) { feedback.textContent = error.message }
      }
    }
  } catch (error) { status.textContent = error.message }
}
