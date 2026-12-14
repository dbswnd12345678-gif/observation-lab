import { observationTypes } from './observation-types.js'
import { chapterAt, defaultOrganism, organisms } from './organisms.js'

const el = id => document.getElementById(id)
const steps = [...document.querySelectorAll('[data-step]')]
const panels = [...document.querySelectorAll('[data-panel]')]
const drafts = new Map()
const firstType = Object.keys(observationTypes)[0]
const partFields = ['whole','part']
const assessmentLabels = {objectivity:'객관도',depth:'관찰 수준',type:'관찰 유형'}
const goalLabels = {objectivity:'객관도 높이기',depth:'관찰 수준 높이기',type:'관찰 유형 시도하기'}
const typeButtons = Object.entries(observationTypes).map(([id,type])=>{
  const button = append(el('type-menu'),'button',type.name)
  button.type='button'
  button.onclick=()=>perform(()=>enterPractice(id))
  return [id,button]
})
const lessonFields = ['detail','comparison','change','pattern','reflection']
const origin = {openai:'OpenAI 관찰 코치',independent:'학생 기록',practice:'연습 모드',rag:'AnythingLLM · 검색 근거 있음','no-source':'AnythingLLM · 검색 근거 없음',error:'생성 실패'}
let organism = defaultOrganism
let state
let busy = false
let connected = false

function append(parent,tag,text) {
  const node = document.createElement(tag)
  node.textContent = text
  parent.append(node)
  return node
}
function sources(parent,items) {
  if (!items?.length) return
  const details = append(parent,'details','')
  append(details,'summary',`검색 근거 ${items.length}개`)
  for (const item of items) {
    append(details,'strong',item.title)
    append(details,'pre',item.excerpt)
  }
}
async function api(path,data) {
  const response = await fetch(path,data ? {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  } : undefined)
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}
function storage(action,key,value) {
  try {return sessionStorage[action]('observation-activity-'+key,value)} catch {return null}
}
const recordLimit = {first:1500,notes:2500}

function recordText(kind) {
  return [...el(kind+'-entries').querySelectorAll('textarea')]
    .map(field=>field.value.trim().replace(/\s*\r?\n\s*/g,' '))
    .filter(Boolean).join('\n')
}
function saveRecordDraft(kind) {
  const content = recordText(kind)
  if (kind==='first') state.first=content
  else state.typeDrafts[state.type]=content
}
function updateEntryLabels(kind) {
  const rows = [...el(kind+'-entries').children]
  rows.forEach((row,index)=>{
    const field=row.querySelector('textarea')
    const label=row.querySelector('label')
    const remove=row.querySelector('button')
    const number=index+1
    field.id=`${kind}-observation-${number}`
    label.htmlFor=field.id
    label.textContent=`관찰 ${number}`
    remove.setAttribute('aria-label',`관찰 ${number} 삭제`)
    remove.hidden=rows.length===1 || field.readOnly
  })
}
function addEntry(kind,value='') {
  const container=el(kind+'-entries')
  const row=append(container,'div','')
  row.className='record-entry'
  const header=append(row,'div','')
  header.className='record-entry-header'
  append(header,'label','')
  const remove=append(header,'button','삭제')
  remove.type='button'
  remove.className='quiet remove-record'
  const field=append(row,'textarea','')
  field.rows=2
  field.maxLength=recordLimit[kind]
  field.value=value
  field.oninput=()=>{
    container.querySelectorAll('textarea').forEach(input=>input.setCustomValidity(''))
    saveRecordDraft(kind)
  }
  remove.onclick=()=>{
    const focusTo=row.nextElementSibling?.querySelector('textarea') || row.previousElementSibling?.querySelector('textarea')
    row.remove()
    container.querySelectorAll('textarea').forEach(input=>input.setCustomValidity(''))
    updateEntryLabels(kind)
    saveRecordDraft(kind)
    focusTo?.focus()
  }
  updateEntryLabels(kind)
  return field
}
function loadEntries(kind,value) {
  el(kind+'-entries').replaceChildren()
  for (const line of value.split(/\r?\n/)) addEntry(kind,line)
}
function lockEntries(kind,locked) {
  el(kind+'-add').hidden=locked
  el(kind+'-entries').querySelectorAll('textarea').forEach(field=>{field.readOnly=locked})
  updateEntryLabels(kind)
}
function validatedRecords(kind) {
  const text = recordText(kind)
  const field = el(kind+'-entries').querySelector('textarea')
  field.setCustomValidity(!text ? '관찰한 내용을 하나 이상 적어 주세요.'
    : text.length>recordLimit[kind] ? `관찰 기록 전체를 ${recordLimit[kind]}자 이내로 줄여 주세요.` : '')
  return field.reportValidity() ? text : null
}

function nextPracticeType() {
  const ids = Object.keys(observationTypes).filter(id=>observationTypes[id].media!=='video' || state.media==='video')
  const index = ids.indexOf(state.type)
  return [...ids.slice(index+1),...ids.slice(0,index)].find(id=>!state.practices[id]?.notes)
}
function fillPracticeFields(type) {
  const turn = state.practices[type]
  loadEntries('notes',state.typeDrafts[type] ?? turn?.notes ?? '')
  const parts = state.partDraft ?? state.practices.part?.parts ?? {}
  for (const field of partFields) {
    const input = el('notes-'+field)
    input.value=parts[field] ?? ''
    input.setCustomValidity('')
  }
}
function formParts() {
  return Object.fromEntries(partFields.map(field=>[field,el('notes-'+field).value.trim()]))
}
function renderAssessment(assessment) {
  const panel = el('type-assessment')
  panel.hidden=!assessment
  const findings = el('assessment-findings')
  findings.replaceChildren()
  if (!assessment) return
  for (const [id,label] of Object.entries(assessmentLabels)) {
    const item=assessment[id]
    const status={improved:'향상 확인',observed:id==='type' ? '시도 확인' : '관찰 근거 확인',insufficient:'추가 근거 필요'}[item.status]
    const row=append(findings,'div','')
    append(row,'dt',`${label} · ${status}`)
    append(row,'dd',item.detail || (item.evidence ? '아래 문장에서 관찰 근거를 확인했습니다.'
      : '이 항목을 판단할 관찰 근거를 더 기록해 주세요.'))
    if (item.before) append(row,'dd',`이전 “${item.before}”`)
    if (item.evidence) append(row,'dd',`이번 “${item.evidence}”`)
  }
}

function finalObservationRecords() {
  return Object.entries(observationTypes).flatMap(([id,type])=>{
    const turn=state.practices[id]
    if (!turn?.notes) return []
    const notes=turn.parts ? `전체 관찰 · ${turn.parts.whole}\n부분 관찰 · ${turn.parts.part}` : turn.notes
    return [{label:type.label,notes}]
  })
}
function renderFinalObservations(records) {
  const panel=el('report-final')
  panel.replaceChildren()
  if (!records.length) append(panel,'p','제출한 유형별 관찰 기록이 없습니다.')
  for (const {label,notes} of records) {
    append(panel,'h4',label)
    append(panel,'pre',notes)
  }
}

function render() {
  steps.forEach((button,i)=>{
    button.disabled = busy || i>state.unlocked
    if (i===state.step) button.setAttribute('aria-current','step')
    else button.removeAttribute('aria-current')
  })
  panels.forEach((panel,i)=>{panel.hidden=i!==state.step})
  el('organism').disabled = busy
  lockEntries('first',busy || Boolean(state.id))
  const target = observationTypes[state.type]
  const turn = state.practices[state.type]
  el('type-menu').hidden=!state.id
  for (const [id,button] of typeButtons) {
    button.hidden=observationTypes[id].media==='video' && state.media!=='video'
    button.disabled=busy || (state.finished && !state.practices[id])
    button.textContent=observationTypes[id].name + (state.practices[id]?.status==='met' ? ' ✓' : '')
    if (state.step===2 && id===state.type) button.setAttribute('aria-current','true')
    else button.removeAttribute('aria-current')
  }
  el('type-title').textContent=target.label
  const goal = turn?.goal
  el('type-goal').textContent=goal ? `이번 목표 · ${goalLabels[goal.dimension]}\n${goal.title}` : target.goal
  el('type-criterion').hidden=!goal
  el('type-criterion').textContent=goal ? `도달 조건 · ${goal.criterion}` : ''
  const isPart = state.type==='part'
  const notesLocked = busy || state.finished || !turn
  lockEntries('notes',notesLocked || isPart)
  el('notes-entries').hidden=isPart
  el('part-entries').hidden=!isPart
  for (const field of partFields) el('notes-'+field).readOnly=notesLocked
  el('legacy-part-notes').hidden=!isPart || !turn?.notes || Boolean(turn.parts)
  el('legacy-part-text').textContent=isPart && !turn?.parts ? turn?.notes ?? '' : ''
  const embedded = Boolean(organisms[organism].youtubeId)
  el('media-scope').textContent=embedded ? 'AI는 입력한 시점과 관찰 기록을 바탕으로 안내합니다. 영상 장면은 직접 확인하지 않습니다.'
    : state.media==='video' ? 'AI는 영상에서 표시한 시점과 일부 대표 장면을 확인합니다.'
    : 'AI가 아래 기록과 함께 관찰 사진을 확인합니다.'
  el('first-review').textContent=el('report-first').textContent=state.first
  if (state.step===3) renderFinalObservations(finalObservationRecords())
  el('coach').disabled=busy || !connected || state.finished || !turn || (target.media==='video' && state.media!=='video')
  el('retry-guide').hidden=Boolean(turn) || busy || state.finished || !connected
  el('report').disabled=busy || !connected
  el('report').hidden=state.finished
  el('restart').hidden=!state.finished
  el('restart').disabled=busy
  el('download').hidden=!state.report
  el('back').hidden=state.step===0
  const nextType = state.step===2 ? nextPracticeType() : null
  el('next').hidden=state.step===3 || (state.step===2 && !state.finished && !turn?.notes)
  el('back').disabled=el('next').disabled=busy
  el('next').textContent=nextType && !state.finished ? '다음 유형 · '+observationTypes[nextType].name
    : ['관찰 시작','첫 기록 제출','관찰 보고서'][state.step] || ''
  el('coach-result').hidden=!turn && !state.coachPending
  el('coach-result').setAttribute('aria-busy',String(Boolean(state.coachPending)))
  el('coach-role').textContent=turn?.status && turn.status!=='ready' ? '기록 확인' : '첫 질문'
  el('coach-message').textContent=state.coachPending
    ? (turn ? '이 유형의 관찰 목표와 기록을 확인하고 있어요…' : '이 유형의 첫 질문을 준비하고 있어요…')
    : turn?.text || ''
  const statusLabel = {partial:'목표에 더 가까워지고 있어요',met:goal?.dimension==='type' ? '관찰 유형 시도 확인' : '목표 달성',deferred:'근거를 더 확인해요'}[turn?.status]
  el('type-status').hidden=!statusLabel || state.coachPending
  el('type-status').textContent=statusLabel ? (turn.evidence ? `${statusLabel} · 근거 “${turn.evidence}”` : statusLabel) : ''
  renderAssessment(!state.coachPending ? turn?.assessment : null)
  el('result').hidden=!state.report || state.step!==3
  el('result').textContent=state.report || ''
  el('activity-status').textContent=state.status || ''
  el('video-marks').hidden=state.media!=='video'
  el('native-marks').hidden=embedded
  el('external-marks').hidden=!embedded
  for (const key of ['a','b']) el('external-mark-'+key).readOnly=busy || state.finished
  const stamp = value=>{
    if (value==null) return '미표시'
    const chapter=chapterAt(organisms[organism],value)
    return chapter ? `${chapter.title} ${formatTime(value)}` : formatTime(value)
  }
  el('time-marks').textContent=`첫 시점 ${stamp(state.marks.a)} · 둘째 시점 ${stamp(state.marks.b)}`
}
function changeStep(step) {
  state.step=step
  state.status=''
  render()
}
function renderChapters(entry) {
  const bar=el('video-chapters')
  const sources=el('chapter-sources')
  bar.replaceChildren()
  sources.replaceChildren()
  bar.hidden=sources.hidden=!entry.chapters
  el('media-credit').parentElement.hidden=Boolean(entry.chapters)
  if (!entry.chapters) return
  const video=el('video')
  for (const chapter of entry.chapters) {
    const button=append(bar,'button',`${formatTime(chapter.start)} · ${chapter.title}`)
    button.type='button'
    button.dataset.start=chapter.start
    button.onclick=()=>{
      video.currentTime=chapter.start
      updateActiveChapter()
    }
    const source=append(sources,'li','')
    const link=append(source,'a',`${chapter.title} · ${chapter.credit}`)
    link.href=chapter.source
    link.target='_blank'
    link.rel='noreferrer'
  }
}
function updateActiveChapter() {
  const entry=organisms[organism]
  const chapter=chapterAt(entry,el('video').currentTime)
  for (const button of el('video-chapters').children) {
    if (chapter?.start===Number(button.dataset.start)) button.setAttribute('aria-current','true')
    else button.removeAttribute('aria-current')
  }
}
el('video').addEventListener('timeupdate',updateActiveChapter)

function showMaterial(id,entry) {
  const video = el('video')
  const photo = el('photo')
  const player = el('youtube-video')
  const embedded = Boolean(entry.youtubeId)
  const isVideo = entry.media === 'video'
  state.media = isVideo ? 'video' : 'photo'
  video.pause()
  video.hidden = !isVideo || embedded
  player.hidden = !embedded
  photo.hidden = isVideo
  el('media-kind').textContent = isVideo ? '관찰 영상' : '관찰 사진'
  el('expand-photo').hidden = isVideo
  const videoNote = entry.videoNote ?? (embedded
    ? '영상이 재생되지 않으면 아래 박물관 원문에서 시청할 수 있습니다.'
    : entry.audio ? '원본 소리가 들어 있어요. 재생기의 스피커 버튼으로 음량을 조절할 수 있어요.'
    : '이 영상의 원본에는 소리가 없어요.')
  el('video-audio').hidden = !isVideo || !videoNote
  el('video-audio').textContent = videoNote
  if (embedded) {
    photo.removeAttribute('src')
    video.removeAttribute('src')
    video.load()
    player.src = `https://www.youtube.com/embed/${entry.youtubeId}`
    for (const key of ['a','b']) {
      const input = el('external-mark-'+key)
      input.value = state.marks[key]==null ? '' : formatTime(state.marks[key])
      input.setCustomValidity('')
    }
  } else {
    player.removeAttribute('src')
    if (isVideo) {
      photo.removeAttribute('src')
      video.src = `/${id}.mp4`
      if (entry.chapters && state.sceneSecond) video.currentTime=state.sceneSecond
    } else {
      video.removeAttribute('src')
      video.load()
      photo.src = `/${id}.jpg`
      photo.alt = entry.alt
      el('expand-photo').href = photo.src
    }
  }
  renderChapters(entry)
  updateActiveChapter()
  render()
}
async function perform(action) {
  if (busy) return
  busy=true
  state.status='처리 중이에요…'
  render()
  try {await action();state.status=''} catch (error) {state.status=error.message}
  finally {busy=false;render()}
}
async function selectOrganism(id) {
  organism=id
  const entry=organisms[id]
  state=drafts.get(id) || {step:0,unlocked:1,first:'',type:firstType,practices:{},typeDrafts:{},media:entry.media,marks:{a:null,b:null},finished:false}
  const saved=storage('getItem',id)
  if (!drafts.has(id) && saved) {
    try {
      Object.assign(state,await api('/api/activity?id='+encodeURIComponent(saved)))
      state.step=state.finished || Object.hasOwn(state.checks ?? {},'pattern') ? 3 : 2
      state.unlocked=state.step===3 || finalObservationRecords().length ? 3 : 2
    } catch {storage('removeItem',id)}
  }
  drafts.set(id,state)
  el('subject').textContent='생명 과학 · '+entry.name
  el('lesson-title').textContent=entry.title
  el('lesson-description').textContent=entry.description
  el('lesson-opening').textContent=entry.opening
  el('media-credit').textContent=entry.credit
  el('media-credit').href=entry.source
  loadEntries('first',state.first)
  fillPracticeFields(state.type)
  showMaterial(id,entry)
}

el('organism').onchange=event=>perform(()=>selectOrganism(event.target.value))
steps.forEach((button,i)=>{button.onclick=()=>i===2 ? perform(()=>enterPractice(state.type)) : changeStep(i)})
for (const kind of ['first','notes']) el(kind+'-add').onclick=()=>addEntry(kind).focus()
for (const field of partFields) el('notes-'+field).oninput=()=>{
  for (const key of partFields) el('notes-'+key).setCustomValidity('')
  state.partDraft=formParts()
}
el('back').onclick=()=>state.step===3 ? perform(()=>enterPractice(state.type)) : changeStep(state.step-1)
el('next').onclick=()=> {
  if (state.step===1 && !state.id) {
    const first=validatedRecords('first')
    if (!first) return
    return perform(async()=>{
      Object.assign(state,await api('/api/start',{first,organism,sceneSecond:activeVideoSecond()}))
      storage('setItem',organism,state.id)
      state.unlocked = 2
      await enterPractice(firstType)
    })
  }
  if (state.step===1 && state.id) return perform(()=>enterPractice(state.type))
  if (state.step===2 && !state.finished) {
    const nextType = nextPracticeType()
    if (nextType) return perform(()=>enterPractice(nextType))
  }
  const target = state.step + 1
  state.unlocked=Math.max(state.unlocked,target)
  changeStep(target)
}
function formatTime(seconds) {
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`
}
for (const key of ['a','b']) {
  el('mark-'+key).onclick=()=>{
    if (state.media!=='video' || el('video').readyState<1) return
    el('video').pause()
    state.marks[key]=Math.min(Math.floor(el('video').currentTime),organisms[organism].maxSecond)
    render()
  }
  el('external-mark-'+key).oninput=event=>{
    const field=event.target
    const value=field.value.trim()
    const match=value.match(/^(\d{1,2}):([0-5]\d)$/)
    const time=match ? Number(match[1])*60+Number(match[2]) : null
    const valid=time!==null && time<=organisms[organism].maxSecond
    field.setCustomValidity(value && !valid ? '시점을 분:초 형식으로 입력해 주세요.' : '')
    state.marks[key]=valid ? time : null
    render()
  }
}
function activeVideoSecond() {
  if (!organisms[organism].chapters) return undefined
  const video=el('video')
  video.pause()
  state.sceneSecond=Math.min(Math.floor(video.currentTime),organisms[organism].maxSecond)
  return state.sceneSecond
}
function currentInput() {
  return {activity:state.id,media:state.media,marks:state.marks,sceneSecond:activeVideoSecond()}
}
async function requestPractice(notes='',parts) {
  state.coachPending=true
  render()
  try {
    const previousId=state.practices[state.type]?.id
    const result=await api('/api/practice',{...currentInput(),type:state.type,notes,parts,previousId})
    state.practices[state.type]=result
    if (notes || parts) state.unlocked=Math.max(state.unlocked,3)
  } finally {
    state.coachPending=false
  }
}
async function enterPractice(type) {
  state.type=type
  if (observationTypes[type].media==='video' && state.media!=='video') return
  fillPracticeFields(type)
  changeStep(2)
  await coachAvailability
  if (connected && !state.finished && !state.practices[type]) await requestPractice()
}
el('retry-guide').onclick=()=>perform(()=>requestPractice())
el('coach').onclick=()=>{
  if (organisms[organism].youtubeId && ['a','b'].some(key=>!el('external-mark-'+key).reportValidity())) return
  if (state.type==='part') {
    const parts=formParts()
    for (const field of partFields) {
      if (!parts[field]) {
        const input=el('notes-'+field)
        input.setCustomValidity(field==='whole' ? '전체의 특징을 적어 주세요.' : '부분의 위치와 특징을 적어 주세요.')
        return input.reportValidity()
      }
    }
    if (parts.whole.length + parts.part.length + 1 > recordLimit.notes) {
      const input=el('notes-part')
      input.setCustomValidity('전체와 부분의 기록을 합쳐 2500자 이내로 줄여 주세요.')
      return input.reportValidity()
    }
    return perform(()=>requestPractice('',parts))
  }
  const notes=validatedRecords('notes')
  if (!notes) return
  return perform(()=>requestPractice(notes))
}
el('report').onclick=()=>perform(async()=>{
  const report=await api('/api/report',currentInput())
  state.report=report.text
  state.finished=true
})
el('download').onclick=()=>{
  const final=finalObservationRecords().map(({label,notes})=>`${label}\n${notes}`).join('\n\n')
  const text=final ? `최종 관찰 기록\n\n${final}\n\n${state.report}` : state.report
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url
  a.download=organisms[organism].name+'-관찰-보고서.txt'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
el('restart').onclick=()=>perform(async()=>{
  drafts.delete(organism)
  storage('removeItem',organism)
  await selectOrganism(organism)
})
busy=true
await selectOrganism(organism)
busy=false
render()
const coachAvailability = api('/api/status').then(status=>{
  connected=status.direct
  el('mode').textContent=connected ? '' : '기록은 저장할 수 있어요. AI 질문을 준비 중이에요.'
  el('teacher-toggle').disabled=!status.teacher
  render()
}).catch(error=>{el('mode').textContent=error.message})
await coachAvailability
if (state.id && state.step===2 && !state.finished && !state.practices[state.type]) {
  await perform(()=>enterPractice(state.type))
}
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
      append(card,'p','관찰 대상 · ' + organisms[row.input.organism ?? 'snail'].name)
      append(card,'strong',`${new Date(row.date).toLocaleString('ko-KR')} · ${row.student.slice(0,8)} · ${row.mode === 'guide' ? '유형별 첫 발문' : row.mode === 'coach' ? '재관찰 발문' : row.mode === 'report' ? '보고서' : row.mode === 'initial' ? '첫 관찰' : '피드백'} · ${origin[row.output.origin] ?? row.output.origin}`)
      append(card,'pre',`첫 기록\n${row.input.first}\n\n보강한 기록\n${row.input.notes}\n\n답변\n${row.output.text}`)
      if (row.mode === 'coach') {
        if (typeof row.output.historyUsed === 'boolean') append(card,'p',row.output.historyUsed ? 'MCP로 학생 이력 조회' : 'MCP 이력 조회 없음')
        if (row.input.previous) append(card,'pre','앞 발문\n' + row.input.previous.question)
        if (row.input.response) append(card,'pre','발문에 보낸 관찰\n' + row.input.response)
        if (row.output.goal) {
          const {goal,goalTitle,goalCondition,progress,evidence,strength,diagnosis,versions} = row.output
          const statuses = {started:'목표 시작',met:'앞 목표 달성',partial:'앞 목표 일부 충족',unmet:'앞 목표 보완 필요',deferred:'앞 목표 판단 보류'}
          append(card,'p',`지도 목표 · ${goal} ${goalTitle} · ${statuses[progress]} · 지원 ${strength}`)
          append(card,'p','도달 조건 · ' + goalCondition)
          if (evidence) append(card,'p','앞 목표 판단 근거 · ' + evidence)
          const axes = ['sense','manipulation','measurement','space','quantity','time','comparison']
          for (const item of diagnosis) append(card,'pre',`“${item.evidence}”\n${item.reason}\n객관도 ${item.objectivity ?? '보류'} · 수준 ${item.depth ?? '보류'} · ${axes.map(key=>item[key]).filter(Boolean).join(' / ')}`)
          append(card,'p','문서 버전 · ' + Object.entries(versions).map(([name,version])=>name+' '+version).join(' · '))
        }
      }
      if (row.input.lesson) {
        const labels = ['전체와 부분','비교와 수량','시간에 따른 변화','규칙성','다음 관찰 목표']
        lessonFields.forEach((field,index) => {
          if (row.input.lesson[field]) append(card,'pre',labels[index] + '\n' + row.input.lesson[field])
        })
      }
      if (row.input.marks) {
        const {a,b} = row.input.marks
        append(card,'p',`영상 시점 · ${a ?? '미표시'} / ${b ?? '미표시'} (초)`)
      }
      if (row.input.practiceType) {
        const type=observationTypes[row.input.practiceType]
        const stageStatus={ready:'첫 발문',partial:'일부 충족',met:'목표 달성',deferred:'판정 보류'}[row.output.status]
        append(card,'p',`${type.label} · ${stageStatus}`)
        const goal=row.output.learningGoal
        if (goal) {
          append(card,'p',`목표 · ${goalLabels[goal.dimension]} · ${goal.title}`)
          append(card,'p','도달 조건 · '+goal.criterion)
          if (goal.baseline) append(card,'p','출발 기록 · '+goal.baseline)
          if (goal.baselineScore !== null) append(card,'p',`진단 · ${goal.baselineScore} → ${row.output.goalScore ?? '보류'}`)
        }
        if (row.output.evidence) append(card,'p','판정 근거 · '+row.output.evidence)
        if (row.output.documentReferences?.length) {
          append(card,'p','AI가 조회한 교육 문서')
          const items = append(card,'ul','')
          for (const {id,title,version} of row.output.documentReferences) {
            append(items,'li',`${id} · ${title} · 버전 ${version}`)
          }
          if (row.output.guidanceBasis) append(card,'p','AI가 설명한 적용 이유 · '+row.output.guidanceBasis)
        }
      }
      if (row.input.visualEvidence?.length) append(card,'p','AI가 참고한 자료 · '+row.input.visualEvidence.join(' / '))
      if (row.input.checks?.evidence) append(card,'pre','근거 확인\n'+row.input.checks.evidence)
      if (row.input.checks?.pattern) append(card,'pre','공통점과 변화\n'+row.input.checks.pattern)
      if (row.output.model) append(card,'p','모델 · '+row.output.model)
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
