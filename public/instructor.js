import { goalLabels, observationTypes } from './observation-types.js'
import { organisms } from './organisms.js'

const el = id => document.getElementById(id)
const lessonFields = ['detail','comparison','change','pattern','reflection']
const origin = {openai:'관찰 AI Agent',independent:'학생 기록',practice:'연습 모드',rag:'AnythingLLM · 검색 근거 있음','no-source':'AnythingLLM · 검색 근거 없음',error:'생성 실패'}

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
async function teacherRequest(authorization,review) {
  const headers = {Authorization:authorization}
  if (review) headers['Content-Type'] = 'application/json'
  const response = await fetch('/api/teacher', {
    headers,
    ...(review ? {method:'POST',body:JSON.stringify(review)} : {})
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

el('teacher-form').onsubmit = async event => {
  event.preventDefault()
  const submit = event.currentTarget.querySelector('button')
  submit.disabled = true
  const status = el('teacher-status')
  const records = el('records')
  records.replaceChildren()
  status.textContent = '기록 조회 중…'
  const authorization = 'Bearer ' + el('teacher-key').value
  try {
    const rows = await teacherRequest(authorization)
    status.textContent = `${rows.length}건`
    for (const row of rows) {
      const card = append(records,'article','')
      append(card,'p','관찰 대상 · ' + (organisms[row.input.organism ?? 'snail']?.name ?? '이전 관찰 자료'))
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
        for (const [axis,progress] of Object.entries(row.output.goals ?? {})) {
          const label=axis==='objectivity' ? '객관도' : '관찰 수준'
          append(card,'p',progress.baseline ? `${label} · ${progress.baseline.score} → 목표 ${progress.target} · 이번 ${progress.current ?? '보류'} · ${progress.achieved ? '달성' : '진행 중'}` : `${label} · 기준 확인 대기`)
          if (progress.baseline) append(card,'p','기준 기록 · '+progress.baseline.text)
          if (progress.achieved) append(card,'p','달성 근거 · '+progress.achieved.text)
        }
        if (row.output.evidence) append(card,'p','판정 근거 · '+row.output.evidence)
        if (row.output.questionRule) {
          append(card,'p',`발문 기준 · OBS-02.${row.output.questionRule}`)
          if (row.output.questionEvidence) append(card,'p','발문에 활용한 학생 기록 · '+row.output.questionEvidence)
        }
        if (row.output.documentReferences?.length) {
          append(card,'p','AI가 조회한 교육 문서')
          const items = append(card,'ul','')
          for (const {id,title,version} of row.output.documentReferences) {
            append(items,'li',`${id} · ${title} · 버전 ${version}`)
          }
          if (row.output.guidanceBasis) append(card,'p','AI가 설명한 적용 이유 · '+row.output.guidanceBasis)
        }
      }
      if (row.output.ratings?.length) {
        const section=append(card,'details','')
        append(section,'summary','문장별 진단')
        for (const item of row.output.ratings) {
          append(section,'pre',`“${item.text}”\n객관도 ${item.objectivity ?? '보류'} · 관찰 수준 ${item.depth ?? '보류'} · 관찰 유형 ${item.types?.join(' / ') || '보류'}`)
        }
        if (row.output.assessment?.type?.detail) append(section,'p',row.output.assessment.type.detail)
      }
      if (row.input.visualEvidence?.length) append(card,'p','AI가 참고한 자료 · '+row.input.visualEvidence.join(' / '))
      if (row.output.sceneChecks?.length) {
        const checks = append(card,'details','')
        append(checks,'summary','문장별 장면 확인')
        for (const check of row.output.sceneChecks) {
          const status={supported:'장면에서 확인됨',unclear:'확인하기 어려움','needs-scenes':'추가 장면 필요',
            unavailable:'AI 확인 결과 없음',unattached:'첨부한 장면 없음'}[check.status]
          const times=check.seconds.map(second=>second+'초').join(', ')
          append(checks,'p',[check.text,[status,times].filter(Boolean).join(' · '),check.detail].filter(Boolean).join('\n'))
        }
      }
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
          await teacherRequest(authorization,{id:row.id,rating:rating.value,comment:comment.value})
          feedback.textContent = '저장했습니다.'
        } catch (error) { feedback.textContent = error.message }
      }
    }
  } catch (error) { status.textContent = error.message }
  finally { submit.disabled = false }
}
