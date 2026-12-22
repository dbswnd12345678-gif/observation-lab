import assert from 'node:assert/strict'
import test from 'node:test'
import { createAgent } from '../observation-agent.js'

test('separates video count classification, verification and the next coaching goal', async () => {
  const requests = []
  const text = '떡잎 사이에 새잎이 두 장 보인다.'
  const question = '떡잎에서 보이는 모습을 숫자 없이 설명해 한 문장으로 남겨 볼까요?'
  const agent = createAgent({key:'test',fetcher:async (_url, options)=>{
    const request = JSON.parse(options.body)
    const name = request.text.format.name
    const input = JSON.parse(request.input[0].content[0].text)
    requests.push({name,input,instructions:request.instructions})
    let result
    if (name==='observation_evaluation') {
      const types=input.notes.startsWith('떡잎은') ? ['정성'] : ['정량']
      result = {
        anchor:null,observationFocus:'떡잎',specificGap:null,quantificationBlocked:false,
        typeEvidence:input.notes ? [0] : [],typeDetail:'',
        ratings:input.notes ? [{index:0,types,objectivity:input.activeGoal==='objectivity' ? 3 : null,depth:null}] : [],
        objectivity:{index:input.notes ? 0 : null,detail:'',achievementSummary:''},
        depth:{index:null,detail:'',achievementSummary:''}
      }
    } else {
      assert.equal(name,'observation_coaching')
      result = {feedback:'떡잎을 다른 부분과 구분해 관찰했어요.',question}
    }
    return {ok:true,json:async()=>({status:'completed',output:[
      {content:[{type:'output_text',text:JSON.stringify(result)}]}
    ]})}
  }})
  const base = {subject:'리마콩',type:'measurement',media:'video',visuals:[],
    first:text,initialRatings:[],learning:{recent:[]}}
  const submit = (notes,previous,status,trace=[]) => agent.practice({...base,notes,previous,trace,
    rows:notes ? [{text:notes,seconds:status==='supported' ? [75] : []}] : [],
    sceneEvidence:notes ? [{index:0,text:notes,status}] : []})

  const guide = await submit('',null)
  assert.equal(guide.question,question)
  const qualitative = await submit('떡잎은 연한 초록색이다.',guide,'supported')
  assert.equal(qualitative.typeDecision.status,'met')
  assert.equal(requests.at(-1).input.nextType,'정량')
  assert.doesNotMatch(qualitative.text,/관찰의 객관도를 높여/)

  const trace=[]
  const unverified = await submit(text,qualitative,'unattached',trace)
  assert.deepEqual(trace.map(step=>step.stage),['goal_selection','evaluation','goal_decision','response_selection'])
  assert.equal(trace.at(-1).source,'server_fallback')
  assert.equal(trace.at(-1).reason,'quantity_not_verified')
  assert.ok(unverified.ratings[0].types.includes('정량'))
  assert.equal(unverified.typeDecision.status,'deferred')
  assert.match(unverified.question,/장면.*첨부/)

  const quantitative = await submit(text,unverified,'supported')
  assert.equal(quantitative.typeDecision.status,'met')
  assert.equal(quantitative.nextGoal,'objectivity')
  assert.equal(quantitative.questionRule,null)
  assert.match(quantitative.transition,/관찰의 객관도를 높여/)
  assert.ok(quantitative.text.indexOf(quantitative.transition)<quantitative.text.indexOf(quantitative.question))
  assert.doesNotMatch(requests.at(-1).instructions,/그렇게 느끼거나 생각하게 한 모습/)
  const approximate = await submit('잎의 노란 부분은 대략 삼분의 이 정도다.',quantitative,'unclear')
  assert.match(approximate.question,/대략적인 비율을 관찰 문장으로/)
  assert.doesNotMatch(approximate.text,/확인하기 어려운 이유를.*적어/)
  assert.equal(approximate.goals.objectivity.achieved,null)
  const baseline = await submit(text,quantitative,'supported')
  assert.equal(baseline.transition,'')
  assert.equal(baseline.goals.objectivity.baseline.score,3)
  assert.equal(baseline.goals.objectivity.decision.status,'pending')
  assert.equal(baseline.goals.objectivity.achieved,null)
  const achieved = await submit(text,baseline,'supported')
  assert.equal(achieved.nextGoal,'depth')
  assert.match(achieved.transition,/객관도 목표를 달성했어요.*관찰 수준을 높여/)
  const followUp = await submit(text,achieved,'supported')
  assert.equal(followUp.transition,'')
  assert.ok(requests.every(call=>['observation_evaluation','observation_coaching'].includes(call.name)))
})
