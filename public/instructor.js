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
const decisionLabels={pending:'판정 대기',deferred:'판정 보류',met:'이번에 달성',retained:'이전 달성 유지',unmet:'이번에는 미달성'}
const stageLabels={ready:'첫 발문',partial:'진행 중',met:'목표 달성',deferred:'판정 보류'}
const modeLabels={guide:'유형별 첫 발문',coach:'재관찰',report:'보고서',initial:'첫 관찰'}
const axisLabels={objectivity:'객관도',depth:'관찰 수준'}
const unrecorded='저장된 정보 없음'

function table(parent,label,columns,style) {
  const wrapper=append(parent,'div','')
  wrapper.className='teacher-table-scroll'
  wrapper.tabIndex=0
  wrapper.setAttribute('role','region')
  wrapper.setAttribute('aria-label',label)
  const grid=append(wrapper,'table','')
  grid.className=style
  grid.setAttribute('aria-label',label)
  const head=append(append(grid,'thead',''),'tr','')
  for (const column of columns) append(head,'th',column).scope='col'
  return append(grid,'tbody','')
}

function goalTable(parent,output) {
  const goals=Object.entries(output.goals ?? {})
  const legacy=output.learningGoal
  if (!goals.length && !legacy) return
  const body=table(parent,'목표별 판정',['목표','이번 판정','채택한 문장','목표 달성 이유','목표 미달성·보류 이유'],'teacher-goals')
  if (!goals.length) {
    const tr=append(body,'tr','')
    append(tr,'th',[goalLabels[legacy.dimension],legacy.title,legacy.criterion].filter(Boolean).join('\n')).scope='row'
    append(tr,'td',[stageLabels[output.status],output.goalScore!=null ? `${output.goalScore}단계` : ''].filter(Boolean).join(' · ') || unrecorded)
    append(tr,'td',output.status==='met' && output.evidence ? output.evidence : unrecorded)
    append(tr,'td',output.status==='met' ? unrecorded : '—')
    append(tr,'td',output.status==='met' ? '—' : unrecorded)
    return
  }
  for (const [axis,progress] of goals) {
    const tr=append(body,'tr','')
    const {baseline,target,current,decision,achieved,detail}=progress
    const targetText=baseline
      ? `${baseline.score} → ${target}단계${baseline.score===target ? ' 유지' : ''}\n기준 기록 · “${baseline.text}”`
      : '출발 단계 확인 대기'
    append(tr,'th',`${axisLabels[axis] ?? axis}\n${targetText}`).scope='row'
    const outcome=decisionLabels[decision?.status] ?? (current!=null ? '진단 기록' : unrecorded)
    append(tr,'td',[outcome,current!=null ? `이번 ${current}단계` : ''].filter(Boolean).join(' · '))
    const adopted=decision?.evidence ?? (!decision && achieved?.text)
    const prior=decision?.status==='retained' || (!decision && achieved)
    append(tr,'td',adopted ? `${prior ? '이전 달성 근거\n' : ''}“${adopted}”` : decision ? '이번에 채택한 문장 없음' : unrecorded)
    const passed=decision?.status==='met' || decision?.status==='retained'
    const reason=decision ? [decision.reason,decision.status!=='retained' ? detail : ''].filter(Boolean).join('\n') : unrecorded
    append(tr,'td',decision?.status==='met' ? reason : achieved ? achieved.reason ?? unrecorded : '—')
    append(tr,'td',passed || (!decision && achieved) ? '—' : reason)
  }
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
    if (!rows.length) return
    const list=table(records,'관찰 기록 목록',['상세','일시','학생','관찰 대상·활동','진행 상태','평가'],'teacher-records')
    for (const row of rows) {
      const type=observationTypes[row.input.practiceType]?.label
      const tr=append(list,'tr','')
      const toggle=append(append(tr,'td',''),'button','상세 보기')
      toggle.type='button'
      toggle.className='teacher-detail-button'
      toggle.setAttribute('aria-expanded','false')
      toggle.setAttribute('aria-controls',`record-${row.id}`)
      append(tr,'td',new Date(row.date).toLocaleString('ko-KR'))
      append(tr,'td',row.student.slice(0,8))
      append(tr,'th',[organisms[row.input.organism ?? 'snail']?.name ?? '이전 관찰 자료',type ?? modeLabels[row.mode] ?? '피드백'].join('\n')).scope='row'
      append(tr,'td',stageLabels[row.output.status] ?? modeLabels[row.mode] ?? '—')
      const reviewCell=append(tr,'td',row.review?.rating ?? '미검토')
      const detailRow=append(list,'tr','')
      detailRow.className='teacher-record-detail'
      detailRow.hidden=true
      const cell=append(detailRow,'td','')
      cell.colSpan=6
      const card=append(cell,'section','')
      card.id=`record-${row.id}`
      toggle.onclick=()=>{
        detailRow.hidden=!detailRow.hidden
        toggle.textContent=detailRow.hidden ? '상세 보기' : '상세 닫기'
        toggle.setAttribute('aria-expanded',String(!detailRow.hidden))
      }
      goalTable(card,row.output)
      append(card,'p',origin[row.output.origin] ?? row.output.origin ?? '')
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
          reviewCell.textContent=rating.value
          feedback.textContent = '저장했습니다.'
        } catch (error) { feedback.textContent = error.message }
      }
    }
  } catch (error) { status.textContent = error.message }
  finally { submit.disabled = false }
}
