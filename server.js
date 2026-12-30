import { createPilotData } from './pilot-data.js'
import { availableTypeSteps, observationTypes, practiceTypeIds, typeStepLabel } from './public/observation-types.js'
import { observationFrame, observationMedia, observationTimeline } from './observation-media.js'
import { choosePracticeGoal, createAgent, isRephraseRequest, practiceGuideVersion, practiceProgressReply, rephraseObservation, restoreObjectiveBaseline, observationStepGuidance, multipleTargetsQuestion, studentVideoText, traceStep } from './observation-agent.js'
import { organisms, videoMoment } from './public/organisms.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createServer } from 'node:http'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createReadStream, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const directory = process.env.DATA_DIR || 'data'
mkdirSync(directory, { recursive:true })
const db = new DatabaseSync(join(directory,'records.sqlite'))
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY, student TEXT NOT NULL, date TEXT NOT NULL,
    mode TEXT NOT NULL, input TEXT NOT NULL, output TEXT NOT NULL, review TEXT
  );
  CREATE INDEX IF NOT EXISTS records_student ON records(student,date);
  CREATE TABLE IF NOT EXISTS observation_agent_calls (
    record_id TEXT NOT NULL, call_number INTEGER NOT NULL, details TEXT NOT NULL,
    PRIMARY KEY(record_id,call_number)
  );
  CREATE TABLE IF NOT EXISTS observation_image_blobs (
    digest TEXT PRIMARY KEY, jpeg BLOB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS observation_image_log (
    record_id TEXT NOT NULL, call_number INTEGER NOT NULL, position INTEGER NOT NULL,
    stage TEXT NOT NULL, label TEXT NOT NULL, digest TEXT NOT NULL,
    PRIMARY KEY(record_id,call_number,position)
  );
  CREATE TABLE IF NOT EXISTS observation_sessions (
    id TEXT PRIMARY KEY, student TEXT NOT NULL, organism TEXT NOT NULL,
    first TEXT NOT NULL, latest TEXT NOT NULL, latest_turn TEXT, finished INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS observation_checks (
    activity TEXT NOT NULL, kind TEXT NOT NULL, notes TEXT NOT NULL,
    PRIMARY KEY(activity,kind)
  );
  CREATE TABLE IF NOT EXISTS learners (
    student TEXT PRIMARY KEY, login TEXT UNIQUE NOT NULL, code_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS learner_sessions (
    token_hash TEXT PRIMARY KEY, student TEXT NOT NULL, expires INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS observation_sessions_student ON observation_sessions(student,organism);
`)
const files = {
  '/':['index.html','text/html; charset=utf-8'], '/app.js':['app.js','text/javascript; charset=utf-8'],
  '/agent-logs':['instructor.html','text/html; charset=utf-8'],
  '/instructor':['instructor.html','text/html; charset=utf-8'], '/instructor.js':['instructor.js','text/javascript; charset=utf-8'],
  '/observation-types.js':['observation-types.js','text/javascript; charset=utf-8'],
  '/measurement-tool.js':['measurement-tool.js','text/javascript; charset=utf-8'],
  '/style.css':['style.css','text/css; charset=utf-8'], '/organisms.js':['organisms.js','text/javascript; charset=utf-8'],
  ...Object.fromEntries(Object.entries(organisms).flatMap(([id,entry])=>[
    ...(entry.media !== 'video' ? [[`/${id}.jpg`,[`${id}.jpg`,'image/jpeg']]] : []),
    ...(entry.media !== 'photo' && !entry.youtubeId ? [[`/${id}.mp4`,[`${id}.mp4`,'video/mp4']]] : [])
  ]))
}
const imageLogContext=new AsyncLocalStorage()
const insertImage=db.prepare('INSERT OR IGNORE INTO observation_image_blobs VALUES (?,?)')
const insertImageLog=db.prepare('INSERT INTO observation_image_log VALUES (?,?,?,?,?,?)')
const insertCall=db.prepare('INSERT INTO observation_agent_calls VALUES (?,?,?)')
function logImages(details,images) {
  const log=imageLogContext.getStore()
  if (!log) return
  const call=++log.call
  const started=performance.now()
  try {
    images.forEach(({label,jpeg},position)=>{
      const bytes=Buffer.from(jpeg,'base64')
      const digest=createHash('sha256').update(bytes).digest('hex')
      insertImage.run(digest,bytes)
      insertImageLog.run(log.id,call,position,details.stage,label,digest)
    })
    insertCall.run(log.id,call,JSON.stringify({...details,imageCount:images.length,
      storageMs:Math.round(performance.now()-started)}))
  } catch (error) {
    console.error('Observation image log failed:',error.message)
  }
}
function logStudentImages(id,images,records) {
  imageLogContext.enterWith({id,call:0})
  logImages({stage:'student',attachedScenes:records?.map(({seconds})=>seconds)},images.map(({label,bytes})=>({label,jpeg:bytes.toString('base64')})))
}
const agent = createAgent({key:process.env.OPENAI_API_KEY,model:process.env.OPENAI_MODEL,onCall:logImages})
const teacherKey = process.env.TEACHER_KEY
const active = new Set()
const newSession = db.prepare('INSERT INTO observation_sessions (id,student,organism,first,latest) VALUES (?,?,?,?,?)')
const readSession = db.prepare('SELECT * FROM observation_sessions WHERE id = ? AND student = ?')
const advanceSession = db.prepare('UPDATE observation_sessions SET latest = ?, latest_turn = ? WHERE id = ? AND student = ? AND finished = 0')
const finishSession = db.prepare('UPDATE observation_sessions SET finished = 1 WHERE id = ? AND student = ? AND finished = 0')
const writeCheck = db.prepare(`INSERT INTO observation_checks (activity,kind,notes) VALUES (?,?,?)
  ON CONFLICT(activity,kind) DO UPDATE SET notes=excluded.notes`)
const clearDraft = db.prepare("DELETE FROM observation_checks WHERE activity = ? AND kind = 'draft'")
const readChecks = db.prepare('SELECT kind,notes FROM observation_checks WHERE activity = ?')
const readPracticeHistory = db.prepare(`SELECT id,input,output FROM records WHERE student = ? AND mode IN ('guide','coach','help')
  AND json_extract(input,'$.activity') = ? AND json_extract(input,'$.practiceType') IS NOT NULL ORDER BY date,rowid`)
const readType = db.prepare(`SELECT id,input,output FROM records WHERE student = ? AND mode IN ('guide','coach')
  AND json_extract(input,'$.activity') = ? AND json_extract(input,'$.practiceType') = ? ORDER BY date DESC,rowid DESC LIMIT 1`)
function parsedPractice(row) {
  return row ? {id:row.id,input:JSON.parse(row.input),output:JSON.parse(row.output)} : null
}
const recentLearning = db.prepare(`SELECT input,output FROM records WHERE student=? AND mode IN ('guide','coach','help')
  AND json_extract(input,'$.practiceType') IS NOT NULL AND json_extract(input,'$.activity') = ?
  ORDER BY date DESC,rowid DESC LIMIT 8`)
const previousLearning = db.prepare(`SELECT input,output FROM records WHERE student=? AND mode IN ('coach','help')
  AND json_extract(input,'$.practiceType') IS NOT NULL AND json_extract(input,'$.activity') <> ?
  ORDER BY date DESC,rowid DESC LIMIT 5`)
function learningContext(session) {
  const summarize = ({input,output})=>({
    subject:organisms[input.organism]?.name,type:observationTypes[input.practiceType]?.label,
    observation:input.notes?.slice(0,350),studentQuestion:input.help?.slice(0,550),
    reply:output.text?.slice(0,650),difficulty:output.difficulty,
    achieved:[...(output.typeAchievement ? ['type'] : []),
      ...Object.entries(output.goals ?? {}).filter(([,goal])=>goal.achieved).map(([axis])=>axis)]
  })
  return {
    recent:recentLearning.all(session.student,session.id).reverse().map(parsedPractice).map(summarize),
    earlierTopics:previousLearning.all(session.student,session.id).reverse().map(parsedPractice).map(summarize)
  }
}
const recentSubmitted = db.prepare(`SELECT input FROM records WHERE student=? AND mode='coach'
  AND json_extract(input,'$.activity')=? AND json_extract(input,'$.practiceType') IS NOT NULL
  AND length(json_extract(input,'$.notes'))>0 ORDER BY date DESC,rowid DESC LIMIT 6`)
function observationHelpContext(session,entry,{type,axis,revision}={}) {
  revision ??= JSON.parse(readChecks.all(session.id).find(row=>row.kind==='revision')?.notes ?? '{}')
  const practice=practiceTypeIds.map(id=>{
    const output=parsedPractice(readType.get(session.student,session.id,id))?.output
    const steps=availableTypeSteps(id,entry.media,!entry.youtubeId)
    return {
      type:observationTypes[id].label,
      status:output?.status==='met' ? '완료' : output?.canContinue ? '보류하고 이동 가능'
        : output ? '진행 중' : '시작 전',
      completed:steps.filter(step=>output?.typeProgress?.[step]).map(typeStepLabel),
      remaining:output?.status==='met' ? [] : steps.filter(step=>!output?.typeProgress?.[step]).map(typeStepLabel),
      unavailable:observationTypes[id].steps.filter(step=>!steps.includes(step)).map(typeStepLabel)
    }
  })
  const revisionStages=Object.fromEntries(['objectivity','depth'].map(key=>[
    key,revision.before || revision[key]?.met ? '완료' : revision[key]?.skipped ? '선택할 기록 없음'
      : key===axis || revision[key] ? '진행 중' : '시작 전'
  ]))
  return {
    subject:entry.title,media:entry.media,canMeasure:!entry.youtubeId,
    currentStage:type ? observationTypes[type]?.label : axis==='depth' ? '관찰 수준 높이기' : '객관도 높이기',
    progress:{freeObservation:'제출 완료',practice,revision:revisionStages,
      report:session.finished ? '완료' : readReport.get(session.student,session.id) ? '중간 보고서 생성' : '받기 전'},
    observations:{
      free:session.first,
      recent:recentSubmitted.all(session.student,session.id).reverse().map(({input})=>{
        const record=JSON.parse(input)
        return {type:observationTypes[record.practiceType]?.label,text:record.notes.slice(0,500)}
      }),
      revisions:['objectivity','depth'].flatMap(key=>revision[key]?.after
        ? [{axis:key,before:revision[key].before,after:revision[key].after}] : [])
    }
  }
}
function rowsFor(records,text) {
  return records ?? text.split(/\r?\n/).map(text=>text.trim()).filter(Boolean).map(text=>({text,seconds:[]}))
}
function videoStamp(entry,value) {
  return Number.isInteger(value) && value>=0 && value<=entry.maxSecond ? value : null
}
function observationRows(entry,raw,text) {
  if (!Array.isArray(raw)) return null
  const rows = raw.map(row=>{
    if (typeof row?.text!=='string' || !Array.isArray(row.seconds) || row.seconds.length>2 ||
        row.seconds.some(second=>videoStamp(entry,second)===null || entry.media!=='video' || entry.youtubeId)) return null
    return {text:row.text.trim(),seconds:[...new Set(row.seconds)]}
  })
  return rows.every(row=>row?.text) && rows.map(row=>row.text).join('\n')===text ? rows : null
}
function attachCurrentScene(entry,records,text,second) {
  if (entry.media!=='video' || entry.youtubeId || second===null || !text) return records
  return rowsFor(records,text).map(row=>row.seconds.length ? row : {...row,seconds:[second],automaticScene:true})
}
function measurementAttempt(last,session,type) {
  if (!last) return null
  const linked=last.input.measurementFollowup ??
    (confirmsPreviousMeasurement(last.input.notes ?? '') ? last.output.debugTrace?.previousId : undefined)
  const attempt=linked ? parsedPractice(readTurn.get(linked,session.student)) : last
  if (!attempt || attempt.input.activity!==session.id || attempt.input.practiceType!==type) return null
  const {input,output}=attempt
  const labels=(input.visualEvidence ?? []).filter(label=>label.startsWith('학생이 표시한 측정'))
  const record=input.records?.find(row=>row.seconds.length===2)
  if (!record || (!input.measurement?.length && labels.length<2)) return null
  return {id:linked ?? attempt.id,record,measurement:input.measurement,labels,checks:output.sceneChecks}
}

function confirmsPreviousMeasurement(text) {
  return /(?:같은|동일한)\s*(?:부분|위치|지점|곳|가닥|뿌리)/u.test(text) &&
    /(?:표시|확인|비교|측정)/u.test(text) && !/\d|\n/u.test(text)
}

function firstComparisonScenes(entry,records,first) {
  const attached = records?.find(row=>row.seconds.length===2)
  if (attached) return {text:attached.text,seconds:attached.seconds,source:'attached'}
  for (const text of first.split(/\r?\n/)) {
    const times = [...text.matchAll(/(?<![\d.])(?:(\d{1,3}):([0-5]\d)(?![\d.])|(?:(\d{1,3})\s*분\s*)?(\d{1,4})\s*초)/g)]
      .map(([,minutes,seconds,koreanMinutes,koreanSeconds])=>60*Number(minutes ?? koreanMinutes ?? 0)+Number(seconds ?? koreanSeconds))
    const seconds = [...new Set(times)]
    if (seconds.length===2 && seconds.every(second=>videoStamp(entry,second)!==null)) {
      return {text:text.trim(),seconds,source:'mentioned'}
    }
  }
}
async function checkAttachedScenes(organism,records,measurements=[],includePhoto=false) {
  if (!records) return undefined
  const entry = organisms[organism]
  const photo=entry.media!=='video'
  if (entry.youtubeId || (photo && !includePhoto)) return undefined
  const findings = records.map(({text,seconds,automaticScene},index)=>({index,text,seconds,automaticScene,status:seconds.length ? 'unavailable' : 'unattached',detail:''}))
  if (!agent) return findings
  const groups = []
  for (const row of findings.filter(row=>photo || row.seconds.length)) {
    const seconds=[...row.seconds].sort((a,b)=>a-b)
    const key=seconds.join(',')
    const existing=groups.find(group=>group.key===key && group.rows.length<6)
    if (existing) existing.rows.push(row)
    else groups.push({key,rows:[row],seconds})
  }
  for (let offset=0;offset<groups.length;offset+=3) {
    await Promise.all(groups.slice(offset,offset+3).map(async group=>{
      try {
        const images = photo ? await observationMedia(organism,entry.media) : await observationTimeline(organism,group.seconds,{includeSingleFrame:true})
        const matching = photo ? measurements : measurements.filter(image=>group.seconds.includes(image.second))
        const items = group.rows.map(({index,text,seconds})=>({index,text,seconds}))
        const reviewed = await agent.reviewScenes(entry.title,items,[...images,...matching])
        for (const row of group.rows) {
          const item = reviewed.find(item=>item.index===row.index)
          if (item && ['supported','unclear','needs-scenes'].includes(item.status)) {
            row.status=item.status==='supported' &&
              (item.measurementStatus==='unclear' || item.changeStatus==='unclear') ? 'unclear' : item.status
            if (matching.length) {
              row.measurementStatus=item.measurementStatus
              row.changeStatus=item.changeStatus
            }
            const countClaims=(item.countClaims ?? []).filter(claim=>claim.text.trim() && row.text.includes(claim.text))
            if (countClaims.length) row.countClaims=countClaims
            if (row.status==='supported' && countClaims.some(claim=>['unclear','contradicted'].includes(claim.status))) row.status='unclear'
            row.detail=item.detail.trim().slice(0,350)
            row.regions=(item.regions ?? []).filter(({second,x,y,width,height})=>
              (photo ? second===null : row.seconds.includes(second) && images.some(image=>image.second===second)) &&
              [x,y,width,height].every(Number.isFinite) && x>=0 && y>=0 &&
              width>0 && height>0 && x+width<=100 && y+height<=100
            ).slice(0,2)
          }
        }
      } catch (error) {
        console.error('Observation scene review failed:',error.message)
      }
    }))
  }
  return findings
}
const diagnosisText = /객관도|관찰\s*수준|수준\s*[12]|관찰\s*유형\s*[·:：]|(?:정량|정성|비교|부분|전체|시간\s*의존적)\s*관찰(?:로|에\s*해당)|[0-3]\s*(?:점|단계)\s*(?:→|에서|로\s*판정)/
function learnerSummary(text='') {
  return text.split(/(?<=[.!?。])\s+|\n+/).filter(line=>!diagnosisText.test(line)).join(' ').trim()
}
function publicPractice(id,output,input) {
  if (!input.help && output.typeAchievement) {
    output={...output,status:'met',nextGoal:null,transition:'',nextGoalSupport:'',extraObjectivity:false}
  }
  output=restoreObjectiveBaseline(output)
  const studentText=input.media==='video' ? studentVideoText : text=>text
  if (input.help) return {id,help:input.help,text:studentText(output.text),scene:input.scene}
  if (output.status==='ready' && Object.hasOwn(observationTypes,input.practiceType)) {
    const step=availableTypeSteps(input.practiceType,input.media,!organisms[input.organism]?.youtubeId)
      .find(step=>!output.typeProgress?.[step])
    if (step) output={...output,transition:observationStepGuidance(step),...(step==='단순' ? {feedback:''} : {})}
  } else if (input.practiceType==='quantity' && output.nextGoal==='type' &&
      output.typeProgress?.단일 && !output.typeProgress?.다수 && output.transition) {
    output={...output,transition:'',nextGoalSupport:'',question:multipleTargetsQuestion}
  }
  const achievedGoals=[]
  if (output.typeAchievement) achievedGoals.unshift('type')
  const legacyGoal=output.learningGoal?.dimension
  if (!output.goals && output.status==='met' && ['objectivity','depth'].includes(legacyGoal)) achievedGoals.push(legacyGoal)
  const goalCount=achievedGoals.length || (!output.goals && output.status==='met' ? 1 : 0)
  const [opening,...details]=(output.text ?? '').split(/\n+/)
  const previousQuestion=[opening,...details].flatMap(line=>line.match(/[^.!?？]+[?？]/g) ?? [])
    .map(line=>line.trim().replace(/^(객관도|관찰 수준)\s*·\s*/, '')).filter(line=>!diagnosisText.test(line)).at(-1)
  const feedback=output.feedback ?? (/^자유 관찰 · “.*”$/.test(opening) ? opening : learnerSummary(opening.replace(/[^.!?？]+[?？]/g,'')))
  const question=input.practiceType==='part' && output.status==='ready' && !output.spatialCoverage && !output.typeProgress
    ? '전체 모습이나 더 살펴보고 싶은 한 부분을 골라 직접 본 특징을 관찰 문장으로 적어 볼까요?'
    : learnerSummary(output.question ?? previousQuestion ?? '')
  const text=[output.introduction,/^자유 관찰 · “.*”$/.test(feedback) ? feedback : learnerSummary(feedback),output.transition,
    output.transition && output.nextGoalSupport ? learnerSummary(output.nextGoalSupport) : null,
    output.status==='met' ? output.goals?.depth?.decision?.status==='met'
      ? '관찰 수준 목표를 달성했어요.' : `${observationTypes[input.practiceType]?.label ?? '이 유형의 관찰'} 목표를 모두 달성했어요.`
      : output.nextGoal==='choice' ? null : question || '자료를 다시 살펴보고 지금 직접 확인한 내용을 관찰 문장으로 적어 볼까요?']
    .filter(Boolean).join('\n\n')
  const goalEvidence=Object.fromEntries(achievedGoals.flatMap(axis=>{
    const achieved=axis==='type' ? output.typeAchievement : output.goals?.[axis]?.achieved
    return achieved?.text ? [[axis,{text:achieved.text,summary:studentText(learnerSummary(achieved.summary))}]] : []
  }))
  const observationFeedback=input.notes ? {
    highlights:output.highlights?.map(spans=>spans.map(span=>({...span,explanation:studentText(span.explanation)}))),
    sceneLimits:Object.fromEntries((output.sceneChecks ?? [])
      .filter(check=>['unclear','needs-scenes'].includes(check.status))
      .map(check=>[check.index,studentText(check.detail?.trim()) || (check.status==='needs-scenes'
        ? '다른 시점의 장면이 있어야 변화를 확인할 수 있어요.'
        : '이 장면에서는 기록한 내용을 확실히 구분하기 어려워요.')]))
  } : undefined
  return {id,text:studentText(text),status:output.status,goalCount,achievedGoals,goalEvidence,typeProgress:output.typeProgress,
    nextGoal:output.nextGoal,extraObjectivity:output.extraObjectivity,
    goalStages:Object.fromEntries(['objectivity','depth'].map(axis=>{
      const goal=output.goals?.[axis]
      return [axis,{from:goal?.baseline?.score ?? null,to:goal?.target ?? null,reached:goal?.achieved?.score ?? null}]
    })),canContinue:output.canContinue===true,notes:input.notes,parts:input.parts,
    scene:input.scene,records:input.records,observationFeedback,
    sceneRegions:input.notes ? (output.sceneChecks ?? []).flatMap(check=>
      check.regions ?? []) : undefined}
}
function publicReport(report,first,later=[]) {
  const publicRating=({text,objectivity,depth,types})=>({text,objectivity:objectivity ?? null,depth:depth ?? null,types:types ?? []})
  const entry=report?.report
  const firstRatings=(entry?.first ?? rowsFor(undefined,first)).map(publicRating)
  const submissions=entry?.later.map(({type,ratings})=>({label:type,notes:ratings})) ?? later
  return {
    first:firstRatings.map(row=>row.text),firstRatings,
    later:submissions.map(({label,notes})=>({label,notes:notes.map(row=>row.text),ratings:notes.map(publicRating)})),
    changes:(entry?.changes ?? []).map(({before,after,explanation})=>({before,after,explanation:learnerSummary(explanation)})),
    next:[],limits:learnerSummary(entry?.limits)
  }
}
const readReport = db.prepare("SELECT output FROM records WHERE student = ? AND mode = 'report' AND json_extract(input,'$.activity') = ? ORDER BY date DESC LIMIT 1")
const readTurn = db.prepare('SELECT input,output FROM records WHERE id = ? AND student = ?')
const updateRecordOutput = db.prepare('UPDATE records SET output=? WHERE id=? AND student=?')
async function initialRatings(session,entry,initial=readTurn.get(session.id,session.student)) {
  const input=JSON.parse(initial?.input ?? '{}')
  const output=JSON.parse(initial?.output ?? '{}')
  if (output.ratings) return output.ratings
  const visuals=entry.media==='photo' ? await observationMedia(session.organism,entry.media) : []
  visuals.push(...(measurementVisuals(input.measurement,entry) ?? []))
  const ratings=await agent.diagnoseRecords({subject:entry.title,media:entry.media,
    rows:rowsFor(input.records,session.first),sceneEvidence:output.sceneChecks,visuals})
  if (initial) updateRecordOutput.run(JSON.stringify({...output,ratings}),session.id,session.student)
  return ratings
}
const pilotData=createPilotData(db)
const addRecord = db.prepare('INSERT INTO records (id,student,date,mode,input,output) VALUES (?,?,?,?,?,?)')
const recentWork = db.prepare(`SELECT output FROM records WHERE student = ? AND mode = 'coach'
  AND json_extract(input,'$.activity') IS NOT NULL AND json_extract(input,'$.activity') != ?
  AND json_extract(output,'$.origin') = 'openai'
  ORDER BY date DESC LIMIT 6`)

function send(res, code, value) {
  res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
  res.end(JSON.stringify(value))
}
const hashSecret=value=>createHash('sha256').update(value).digest('hex')
const readLearnerSession=db.prepare(`SELECT learners.student,login FROM learner_sessions JOIN learners USING(student)
  WHERE token_hash=? AND expires>?`)
const readLearner=db.prepare('SELECT student,login FROM learners WHERE login=?')
const readLearnerActivities=db.prepare(`SELECT id,organism,finished FROM observation_sessions
  WHERE student=? ORDER BY rowid DESC`)
function observerCookie(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)observer=([\da-f-]{36})(?:;|$)/)?.[1]
}
function learnerToken(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)learner=([\da-f]{64})(?:;|$)/)?.[1]
}
function currentLearner(req) {
  const token=learnerToken(req)
  return token ? readLearnerSession.get(hashSecret(token),Date.now()) : null
}
function setLearnerCookie(res,token,maxAge) {
  const secure=process.env.RAILWAY_ENVIRONMENT ? '; Secure' : ''
  res.setHeader('Set-Cookie',`learner=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`)
}
function learnerProfile(learner) {
  if (!learner) return {learner:null}
  const activities={}
  for (const {id,organism,finished} of readLearnerActivities.all(learner.student)) {
    activities[organism] ??= {id,finished:Boolean(finished)}
  }
  const recent=db.prepare(`SELECT json_extract(input,'$.organism') AS organism FROM records
    WHERE student=? AND mode IN ('initial','guide','coach','help','report') ORDER BY date DESC,rowid DESC LIMIT 1`).get(learner.student)
  return {learner:{login:learner.login,activities,recentOrganism:recent?.organism}}
}
function studentId(req, res) {
  const learner=currentLearner(req)
  if (learner) return learner.student
  const token = observerCookie(req)
  if (token && !db.prepare('SELECT 1 FROM learners WHERE student=?').get(token)) return token
  const id = randomUUID()
  const secure = process.env.RAILWAY_ENVIRONMENT ? '; Secure' : ''
  res.setHeader('Set-Cookie', `observer=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure}`)
  return id
}
function authorized(req) {
  const supplied = Buffer.from(req.headers.authorization || '')
  const expected = Buffer.from(`Bearer ${teacherKey}`)
  return Boolean(teacherKey && supplied.length === expected.length && timingSafeEqual(supplied, expected))
}
function measurementVisual(measurement,entry) {
  if (!measurement || entry.youtubeId) return null
  const {jpeg,kind,value,second}=measurement
  const measurements=measurement.measurements ?? [{kind,value}]
  const maximumByKind=new Map([['angle',180],['length',16384],['area',16384**2],['polygon-area',16384**2]])
  if (typeof jpeg!=='string' || jpeg.length>480000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(jpeg) ||
      !Array.isArray(measurements) || !measurements.length || measurements.length>32 ||
      measurements.some(item=>!item || !Number.isFinite(item.value) || item.value<0 ||
        (!maximumByKind.has(item.kind) || item.value>maximumByKind.get(item.kind) ||
          item.kind!=='angle' && !Number.isInteger(item.value)))) return null
  if (entry.media==='video' ? (!Number.isFinite(second) || second<0 || second>=entry.maxSecond+1) : second!==null) return null
  const bytes=Buffer.from(jpeg,'base64')
  if (bytes[0]!==255 || bytes[1]!==216 || bytes.at(-2)!==255 || bytes.at(-1)!==217) return null
  const time=second===null ? '' : ` · 영상 ${Math.floor(second)}초`
  const labels=measurements.map(({kind,value})=>kind==='angle'
    ? `화면상 각도 ${value}° (두 번째 점이 꼭짓점)`
    : kind==='polygon-area' ? `원본 이미지에서 둘러싼 다각형의 면적 ${value} px²`
    : kind==='area' ? `원본 이미지에서 표시한 원의 면적 ${value} px²`
    : `원본 이미지에서 두 점 사이 길이 ${value} px`)
  return {bytes,second:Math.floor(second ?? 0),detail:'high',label:`학생이 표시한 측정 · ${labels.join(' / ')}${time}`}
}
function measurementVisuals(input,entry) {
  if (input===undefined) return []
  const scenes=Array.isArray(input) ? input : [input]
  if (scenes.length>2 || new Set(scenes.map(scene=>scene?.second)).size!==scenes.length) return null
  const visuals=scenes.map(scene=>measurementVisual(scene,entry))
  return visuals.every(Boolean) ? visuals : null
}
async function body(req,maxLength=25000) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > maxLength) throw new Error('입력이 너무 깁니다.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

createServer(async (req,res) => {
  const url = new URL(req.url,'http://localhost')
  const {pathname:path} = url
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; object-src 'none'; frame-src https://www.youtube.com; frame-ancestors 'none'; base-uri 'none'")
  if (req.method === 'GET' && path === '/health') return send(res,200,{ok:true})
  if (path==='/api/learner' && req.method==='GET') return send(res,200,learnerProfile(currentLearner(req)))
  if (path==='/api/learner' && req.method==='POST') {
    let raw
    try {raw=await body(req)} catch {return send(res,400,{error:'입력 형식을 확인해 주세요.'})}
    if (raw?.action==='logout') {
      const token=learnerToken(req)
      if (token) db.prepare('DELETE FROM learner_sessions WHERE token_hash=?').run(hashSecret(token))
      setLearnerCookie(res,'',0)
      return send(res,200,{ok:true})
    }
    const login=typeof raw?.login==='string' ? raw.login.trim().toLowerCase() : ''
    if (!/^[a-z0-9_-]{3,32}$/.test(login)) {
      return send(res,400,{error:'학생 ID는 영문, 숫자, 밑줄, 하이픈으로 3~32자 입력해 주세요.'})
    }
    let learner=readLearner.get(login)
    if (raw.action==='register' || (raw.action==='start' && !learner)) {
      if (currentLearner(req)) return send(res,409,{error:'새 계정을 만들려면 먼저 로그아웃해 주세요.'})
      if (learner) return send(res,409,{error:'이미 사용 중인 학생 ID입니다.'})
      const student=randomUUID()
      const observer=observerCookie(req)
      db.exec('BEGIN')
      try {
        // Keep the legacy column compatible with existing SQLite databases.
        db.prepare("INSERT INTO learners (student,login,code_hash) VALUES (?,?,'')").run(student,login)
        if (observer && !db.prepare('SELECT 1 FROM learners WHERE student=?').get(observer)) {
          db.prepare('UPDATE records SET student=? WHERE student=?').run(student,observer)
          db.prepare('UPDATE observation_sessions SET student=? WHERE student=?').run(student,observer)
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      learner={student,login}
    } else if (!learner || !['login','start'].includes(raw.action)) return send(res,401,{error:'등록된 학생 ID를 입력해 주세요.'})
    const token=randomBytes(32).toString('hex')
    const maxAge=60*60*24*30
    db.prepare('DELETE FROM learner_sessions WHERE expires<=?').run(Date.now())
    db.prepare('INSERT INTO learner_sessions VALUES (?,?,?)').run(hashSecret(token),learner.student,Date.now()+maxAge*1000)
    setLearnerCookie(res,token,maxAge)
    return send(res,200,learnerProfile(learner))
  }
  if (req.method === 'GET' && Object.hasOwn(files,path)) {
    try {
      const [file,type] = files[path]
      const url = new URL(`./public/${file}`,import.meta.url)
      if (type === 'video/mp4') {
        const size = statSync(url).size
        const match = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
        if (!req.headers.range) {
          res.writeHead(200,{'Content-Type':type,'Content-Length':size,'Accept-Ranges':'bytes'})
          return createReadStream(url).pipe(res)
        }
        const start = match?.[1] ? Number(match[1]) : Math.max(0,size-Number(match?.[2]))
        const end = match?.[1] && match[2] ? Math.min(Number(match[2]),size-1) : size-1
        if (!match || start > end || !Number.isFinite(start)) {
          res.writeHead(416,{'Content-Range':`bytes */${size}`})
          return res.end()
        }
        res.writeHead(206,{'Content-Type':type,'Content-Range':`bytes ${start}-${end}/${size}`,'Content-Length':end-start+1,'Accept-Ranges':'bytes'})
        return createReadStream(url,{start,end}).pipe(res)
      }
      const data = readFileSync(url)
      if (path === '/') studentId(req,res)
      if (['/','/instructor','/agent-logs','/instructor.js','/app.js','/style.css'].includes(path)) res.setHeader('Cache-Control','no-cache')
      res.writeHead(200,{'Content-Type':type,'Content-Length':data.length})
      return res.end(data)
    } catch { return send(res,404,{error:'파일을 찾을 수 없습니다.'}) }
  }
  if (req.method==='GET' && path==='/api/scene-frame') {
    const id = url.searchParams.get('organism')
    const entry = Object.hasOwn(organisms,id) ? organisms[id] : null
    const value = url.searchParams.get('second')
    const second = value && /^\d+$/.test(value) && entry ? videoStamp(entry,Number(value)) : null
    if (second===null || entry.media!=='video' || entry.youtubeId) return send(res,404,{error:'장면을 찾을 수 없습니다.'})
    try {
      const {bytes} = await observationFrame(id,second)
      res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':bytes.length,'Cache-Control':'public, max-age=3600'})
      return res.end(bytes)
    } catch {
      return send(res,404,{error:'장면을 불러오지 못했습니다.'})
    }
  }
  if (req.method === 'GET' && path === '/api/status') return send(res,200,{direct:Boolean(agent),teacher:Boolean(teacherKey)})
  if (req.method==='GET' && path==='/api/teacher/images') {
    if (!authorized(req)) return send(res,401,{error:'교수자 키를 확인해 주세요.'})
    res.setHeader('Cache-Control','private, no-store')
    const id=url.searchParams.get('id')
    const record=id && db.prepare('SELECT mode,output FROM records WHERE id=?').get(id)
    if (!record) return send(res,404,{error:'기록을 찾을 수 없습니다.'})
    const digest=url.searchParams.get('image')
    if (digest===null) {
      return send(res,200,db.prepare(`SELECT call_number AS call,stage,label,digest FROM observation_image_log
        WHERE record_id=? ORDER BY call_number,position`).all(id))
    }
    const isReplyImage=record.mode==='revision-review' &&
      JSON.parse(record.output).images?.some(image=>image.digest===digest)
    const image=db.prepare(`SELECT jpeg FROM observation_image_blobs WHERE digest=? AND (? OR EXISTS
      (SELECT 1 FROM observation_image_log WHERE record_id=? AND digest=?))`).get(digest,Number(Boolean(isReplyImage)),id,digest)
    if (!image) return send(res,404,{error:'이미지를 찾을 수 없습니다.'})
    res.writeHead(200,{'Content-Type':'image/jpeg'})
    return res.end(image.jpeg)
  }
  if (req.method==='GET' && path==='/api/pilot-export') {
    if (!authorized(req)) return send(res,401,{error:'교수자 키를 확인해 주세요.'})
    const parseDate=(key,days)=>{
      const value=url.searchParams.get(key) ?? ''
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
      const midnight=Date.parse(value+'T00:00:00Z')
      if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0,10)!==value) return NaN
      return midnight-9*3600000+days*86400000
    }
    const from=parseDate('from',0), to=parseDate('to',1)
    const logins=[...new Set((url.searchParams.get('students') ?? '').split(/[\s,]+/).filter(Boolean))]
    if (!(from<to) || logins.length>100 || logins.some(login=>!/^[-\w]{3,32}$/.test(login))) {
      return send(res,400,{error:'조회 기간과 학생 ID를 확인해 주세요.'})
    }
    return send(res,200,pilotData.exportData({logins,from:new Date(from).toISOString(),to:new Date(to).toISOString()}))
  }
  if (req.method==='GET' && path==='/api/agent-logs') {
    if (!authorized(req)) return send(res,401,{error:'교수자 키를 확인해 주세요.'})
    res.setHeader('Cache-Control','private, no-store')
    const id=url.searchParams.get('id')
    if (id!==null) {
      if (!db.prepare('SELECT 1 FROM records WHERE id=?').get(id)) return send(res,404,{error:'기록을 찾을 수 없습니다.'})
      return send(res,200,db.prepare(`SELECT call_number AS call,details FROM observation_agent_calls
        WHERE record_id=? ORDER BY call_number`).all(id).map(({call,details})=>({call,...JSON.parse(details)})))
    }
    const paged=url.searchParams.has('page') || url.searchParams.has('q')
    const query=(url.searchParams.get('q') ?? '').trim().toLowerCase()
    const requestedPage=Math.max(1,Math.trunc(Number(url.searchParams.get('page'))) || 1)
    const candidates=db.prepare(`SELECT recent.id,recent.student,recent.date,recent.mode,recent.record_order,
      learners.login AS studentLogin,json_extract(recent.input,'$.organism') AS organism,
      json_extract(recent.input,'$.practiceType') AS practiceType, CASE WHEN recent.mode='coach' THEN (
      SELECT count(*) FROM records AS prior
      WHERE prior.student=recent.student AND prior.mode='coach'
        AND json_extract(prior.input,'$.activity')=json_extract(recent.input,'$.activity')
        AND json_extract(prior.input,'$.practiceType')=json_extract(recent.input,'$.practiceType')
        AND (prior.date<recent.date OR (prior.date=recent.date AND prior.rowid<=recent.record_order))
    ) END AS turn FROM (
      SELECT rowid AS record_order,id,student,date,mode,input
      FROM records ORDER BY date DESC,rowid DESC LIMIT ?
    ) AS recent LEFT JOIN learners ON learners.student=recent.student
    ORDER BY recent.date DESC,recent.record_order DESC`).all(paged ? 5000 : 200)
    const matching=query ? candidates.filter(row=>{
      const topic=organisms[row.organism]
      const type=observationTypes[row.practiceType]?.label
      return [row.id,row.student,row.studentLogin,topic?.name,topic?.title,type,row.turn && `${row.turn}번째 제출`]
        .filter(Boolean).join(' ').toLowerCase().includes(query)
    }) : candidates
    const total=matching.length
    const pageSize=100
    const page=Math.min(requestedPage,Math.max(1,Math.ceil(total/pageSize)))
    const selected=paged ? matching.slice((page-1)*pageSize,page*pageSize) : matching
    const readPayload=db.prepare('SELECT input,output FROM records WHERE id=?')
    const rows=selected.map(({organism,practiceType,...row})=>{
      const payload=readPayload.get(row.id)
      const {measurement,...input}=JSON.parse(payload.input)
      return {...row,input,output:JSON.parse(payload.output)}
    })
    return send(res,200,paged ? {rows,total,page,pageSize} : rows)
  }
  if (path === '/api/teacher') {
    if (!authorized(req)) return send(res,401,{error:'교수자 키를 확인해 주세요.'})
    if (req.method === 'GET') {
      const rows = db.prepare('SELECT id,student,date,mode,input,output FROM records ORDER BY date DESC,rowid DESC LIMIT 200').all()
      res.setHeader('Cache-Control','private, no-store')
      return send(res,200,rows.map(row=>{
        const {measurement,...input}=JSON.parse(row.input)
        const {debugTrace,...output}=JSON.parse(row.output)
        return {...row,input,output}
      }))
    }
    if (req.method === 'POST') {
      try {
        const {id,rating,comment} = await body(req)
        if (typeof id !== 'string' || !['적절','수정 필요','부적절'].includes(rating) || typeof comment !== 'string' || comment.length > 1500) throw new Error()
        const result = db.prepare('UPDATE records SET review = ? WHERE id = ?').run(JSON.stringify({rating,comment}),id)
        return send(res,result.changes ? 200 : 404,{ok:Boolean(result.changes)})
      } catch { return send(res,400,{error:'평가 내용을 확인해 주세요.'}) }
    }
  }
  if (req.method==='GET' && path==='/api/revision-image') {
    const activity=url.searchParams.get('activity')
    const digest=url.searchParams.get('image')
    const session=readSession.get(activity,studentId(req,res))
    const saved=session && readChecks.all(session.id).find(check=>check.kind==='revision')
    const revision=saved ? JSON.parse(saved.notes) : {}
    const hasImage=['objectivity','depth'].some(axis=>{
      const result=revision[axis]
      return result && [result,...(result.previousAttempts ?? [])].some(attempt=>
        attempt.images?.some(image=>image.digest===digest))
    })
    const image=hasImage && db.prepare('SELECT jpeg FROM observation_image_blobs WHERE digest=?').get(digest)
    if (!image) return send(res,404,{error:'검토 이미지를 찾을 수 없습니다.'})
    res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'private, no-store'})
    return res.end(image.jpeg)
  }
  if (req.method === 'GET' && path === '/api/activity') {
    const student = studentId(req,res)
    const row = readSession.get(url.searchParams.get('id'),student)
    if (!row) return send(res,404,{error:'관찰 활동을 찾을 수 없습니다.'})
    const saved = row.latest_turn ? readTurn.get(row.latest_turn,student) : null
    const turn = saved ? JSON.parse(saved.output) : null
    const used = saved ? JSON.parse(saved.input) : null
    const report = row.finished ? readReport.get(student,row.id) : null
    const {draft,...checks} = Object.fromEntries(readChecks.all(row.id).map(c=>[c.kind,c.notes]))
    const initial = readTurn.get(row.id,student)
    const initialInput = initial ? JSON.parse(initial.input) : {}
    const scene = used?.scene ?? initialInput.scene
    const practiceHistory = {}
    const practices = {}
    let practiceType
    for (const item of readPracticeHistory.all(student,row.id).map(parsedPractice)) {
      const {id,input,output}=item
      const turn=publicPractice(id,output,input)
      const history=practiceHistory[input.practiceType] ??= []
      history.push(turn)
      if (input.help || row.finished || output.guideVersion===practiceGuideVersion) practiceType=input.practiceType
      if (!input.help && (row.finished || output.guideVersion===practiceGuideVersion)) practices[input.practiceType]=turn
    }
    const savedReport = report ? JSON.parse(report.output) : null
    return send(res,200,{id:row.id,first:row.first,sceneSecond:scene?.videoSecond,latest:row.finished ? row.latest : draft || row.latest,finished:Boolean(row.finished),
      checks,practiceType,firstRecords:initialInput.records,
      practices,practiceHistory,revision:checks.revision ? JSON.parse(checks.revision) : null,
      ...(turn ? {media:used.media,marks:used.marks || {a:null,b:null}} : {}),
      ...(savedReport ? {report:publicReport(savedReport,row.first,Object.entries(practiceHistory).flatMap(([type,history])=>
        history.filter(turn=>turn.notes).map(turn=>({label:observationTypes[type].label,notes:rowsFor(turn.records,turn.notes)}))))} : {})})
  }
  if (req.method==='POST' && path==='/api/pilot-timing') {
    const learner=currentLearner(req)
    if (!learner) return send(res,401,{error:'학생 로그인이 필요해요.'})
    let raw
    try {raw=await body(req,12000)} catch {return send(res,400,{error:'활동 시간 기록을 확인해 주세요.'})}
    const session=raw?.activity ? readSession.get(raw.activity,learner.student) : null
    if (!raw || !Object.hasOwn(organisms,raw.organism) || (raw.activity && session?.organism!==raw.organism) ||
        !pilotData.save(learner.student,raw,session?.id)) {
      return send(res,400,{error:'활동 시간 기록을 확인해 주세요.'})
    }
    return send(res,200,{ok:true})
  }
  if (req.method === 'POST' && ['/api/start','/api/coach','/api/work','/api/report','/api/practice','/api/revision'].includes(path)) {
    const student = studentId(req,res)
    let raw
    try {raw = await body(req,['/api/start','/api/practice','/api/revision'].includes(path) ? 1000000 : 25000)} catch {return send(res,400,{error:'입력 형식을 확인해 주세요.'})}
    if (!raw || typeof raw !== 'object') return send(res,400,{error:'입력 형식을 확인해 주세요.'})
    if (path === '/api/start') {
      const first = typeof raw.first === 'string' ? raw.first.trim() : ''
      if (!first || first.length > 1500 || !Object.hasOwn(organisms,raw.organism)) {
        return send(res,400,{error:'관찰 대상과 첫 기록을 확인해 주세요.'})
      }
      const id = randomUUID()
      const entry = organisms[raw.organism]
      const measured=measurementVisuals(raw.measurement,entry)
      if (!measured) {
        return send(res,400,{error:'측정 장면을 확인해 주세요.'})
      }
      const scene = videoMoment(entry,videoStamp(entry,raw.sceneSecond))
      const suppliedRecords = observationRows(entry,raw.records,first)
      if (raw.records!==undefined && !suppliedRecords) return send(res,400,{error:'각 관찰 문장에 붙인 장면을 확인해 주세요.'})
      const records = attachCurrentScene(entry,suppliedRecords,first,videoStamp(entry,raw.sceneSecond))
      logStudentImages(id,measured,suppliedRecords)
      const sceneChecks = await checkAttachedScenes(raw.organism,records,measured)
      newSession.run(id,student,raw.organism,first,first)
      pilotData.link(id,student,raw.timingRun,raw.organism)
      addRecord.run(id,student,new Date().toISOString(),'initial',
        JSON.stringify({organism:raw.organism,first,notes:'',activity:id,scene,records,measurement:raw.measurement,
          timingRun:typeof raw.timingRun==='string' ? raw.timingRun.slice(0,36) : undefined}),
        JSON.stringify({origin:'independent',text:'첫 관찰 기록을 저장했어요.',sources:[],sceneChecks}))
      return send(res,201,{id,first,latest:first,firstRecords:records})
    }
    const session = typeof raw.activity === 'string' ? readSession.get(raw.activity,student) : null
    if (!session) return send(res,404,{error:'처음 관찰 기록을 먼저 제출해 주세요.'})
    if (path==='/api/work' && raw.kind==='reflection') {
      const {record,judgment,reason}=raw.value ?? {}
      if (!session.finished || typeof record!=='string' || !/^(first|later)-\d+(?:-\d+)?$/.test(record) ||
          !['verifiable','partial','inference'].includes(judgment) || typeof reason!=='string' || !reason.trim() || reason.length>650) {
        return send(res,400,{error:'점검할 관찰 문장, 판단, 근거를 확인해 주세요.'})
      }
      writeCheck.run(session.id,'reflection',JSON.stringify({record,judgment,reason:reason.trim()}))
      return send(res,200,{ok:true})
    }
    if (session.finished) return send(res,409,{error:'이미 마친 관찰 활동입니다.'})
    if (active.has(session.id)) return send(res,409,{error:'앞 요청을 처리하고 있어요.'})
    if (path === '/api/work') {
      if (!['draft','evidence','pattern'].includes(raw.kind) || typeof raw.value !== 'string' ||
          raw.value.length > (raw.kind === 'draft' ? 2500 : 650)) {
        return send(res,400,{error:'검토 기록을 확인해 주세요.'})
      }
      writeCheck.run(session.id,raw.kind,raw.value.trim())
      return send(res,200,{ok:true})
    }
    const entry = organisms[session.organism]
    const media = entry.media ?? (raw.media === 'video' ? 'video' : 'photo')
    let marks = media === 'video' ? {a:videoStamp(entry,raw.marks?.a),b:videoStamp(entry,raw.marks?.b)} : null
    const sceneSecond = media==='video' ? videoStamp(entry,raw.sceneSecond) : null
    const scene = sceneSecond===null ? undefined : videoMoment(entry,sceneSecond) ?? {videoSecond:sceneSecond}
    let markedScenes = entry.chapters ? {a:videoMoment(entry,marks.a),b:videoMoment(entry,marks.b)} : undefined
    const notes = typeof raw.notes === 'string' ? raw.notes.trim() : ''
    if (path === '/api/practice') {
      const type = raw.type
      const parts = type==='part' && raw.parts ? {
        whole: typeof raw.parts.whole==='string' ? raw.parts.whole.trim() : '',
        part: typeof raw.parts.part==='string' ? raw.parts.part.trim() : ''
      } : undefined
      const submittedNotes=notes || (parts ? [parts.whole,parts.part].filter(Boolean).join('\n') : '')
      const submittedHelp=typeof raw.help==='string' ? raw.help.trim() : ''
      if (Object.hasOwn(raw,'help') && (!submittedHelp || submittedHelp.length>1000 || submittedNotes || raw.records!==undefined)) {
        return send(res,400,{error:'질문을 1,000자 이내로 적어 주세요.'})
      }
      const rephrase=isRephraseRequest(submittedHelp || submittedNotes)
      const practiceNotes=rephrase ? '' : submittedNotes
      const help=rephrase ? submittedHelp || submittedNotes : submittedHelp
      if (!Object.hasOwn(observationTypes,type) || practiceNotes.length > 2500 ||
          (observationTypes[type].media === 'video' && media !== 'video')) {
        return send(res,400,{error:'이 관찰에 필요한 자료와 기록을 확인해 주세요.'})
      }
      const suppliedRecords = rephrase ? undefined : observationRows(entry,raw.records,practiceNotes)
      if (!rephrase && raw.records!==undefined && !suppliedRecords) return send(res,400,{error:'각 관찰 문장에 붙인 장면을 확인해 주세요.'})
      let records = attachCurrentScene(entry,suppliedRecords,practiceNotes,sceneSecond)
      const latest = parsedPractice(readType.get(student,session.id,type))
      const last = latest?.output.guideVersion===practiceGuideVersion
        ? {...latest,output:restoreObjectiveBaseline(latest.output)} : null
      const usesTime = type==='time' || type==='temporal'
      if (Object.hasOwn(raw,'goalChoice')) {
        const output=last && raw.previousId===last.id && !session.finished && !submittedNotes && !help
          ? choosePracticeGoal(last.output,raw.goalChoice) : null
        if (!output) return send(res,409,{error:'현재 관찰 목표에서 다음 활동을 다시 선택해 주세요.'})
        const id=randomUUID()
        const input={activity:session.id,organism:session.organism,practiceType:type,media,goalChoice:raw.goalChoice}
        addRecord.run(id,student,new Date().toISOString(),'guide',JSON.stringify(input),JSON.stringify(output))
        return send(res,200,publicPractice(id,output,input))
      }
      if (practiceNotes && last?.output.nextGoal==='choice') {
        return send(res,409,{error:'현재 관찰 목표에서 다음 활동을 선택해 주세요.'})
      }
      if (!practiceNotes && !help && last) return send(res,200,publicPractice(last.id,last.output,last.input))
      if ((raw.previousId ?? null) !== (last?.id ?? null) || ((practiceNotes || help) && !last)) {
        return send(res,409,{error:'먼저 이 관찰의 질문을 확인해 주세요. 필요하면 화면을 새로 고쳐 주세요.'})
      }
      const id = randomUUID()
      const mode = help ? 'help' : practiceNotes ? 'coach' : 'guide'
      const progressReply=help && last ? practiceProgressReply(help,last.output) : null
      if (rephrase || progressReply) {
        const text=progressReply || rephraseObservation({type,media,canAttachScenes:!entry.youtubeId,previous:last.output})
        const input={activity:session.id,organism:session.organism,practiceType:type,media,help}
        const output={text,origin:'practice',debugTrace:{version:1,requestType:'help',previousId:last.id,
          build:process.env.RAILWAY_GIT_COMMIT_SHA ?? null,
          steps:[{stage:'response_selection',operation:'rephraseObservation',status:'completed',
            source:'server_template',reason:progressReply ? 'current_goal_requested' : 'rephrase_requested'}]}}
        addRecord.run(id,student,new Date().toISOString(),mode,JSON.stringify(input),JSON.stringify(output))
        return send(res,200,publicPractice(id,output,input))
      }
      let measured=measurementVisuals(raw.measurement,entry)
      if (raw.measurement!==undefined && (!measured || mode!=='coach')) {
        return send(res,400,{error:'측정 장면을 확인해 주세요.'})
      }
      logStudentImages(id,measured,suppliedRecords)
      const attempt=measurementAttempt(last,session,type)
      const followup=attempt && !measured.length && !suppliedRecords?.some(row=>row.seconds.length) &&
        confirmsPreviousMeasurement(practiceNotes)
      const assessmentNotes=followup ? `${attempt.record.text} ${practiceNotes}` : practiceNotes
      if (followup) {
        records=[{text:assessmentNotes,seconds:attempt.record.seconds}]
        measured=measurementVisuals(attempt.measurement,entry) ?? []
      }
      const pairedRecords = records && usesTime ? records.filter(row=>row.seconds.length===2) : undefined
      if (records && entry.media==='video' && !entry.youtubeId) {
        const seconds = records.find(row=>row.seconds.length===2)?.seconds ??
          records.find(row=>row.seconds.length)?.seconds ?? []
        marks={a:seconds[0] ?? null,b:seconds[1] ?? null}
        markedScenes=entry.chapters ? {a:videoMoment(entry,marks.a),b:videoMoment(entry,marks.b)} : undefined
      }
      const debugTrace={version:1,requestType:mode,previousId:last?.id ?? null,
        build:process.env.RAILWAY_GIT_COMMIT_SHA ?? null,steps:[]}
      const input={activity:session.id,organism:session.organism,first:session.first,notes:practiceNotes,
        help:help || undefined,parts,practiceType:type,media,scene,
        records:followup ? [{...records[0],text:practiceNotes}] : records,
        measurement:measured.length && !followup ? raw.measurement : undefined,
        measurementFollowup:followup ? attempt.id : undefined}
      const trace=debugTrace.steps
      if (followup) trace.push({stage:'measurement_context',operation:'linkPreviousMeasurement',
        status:'completed',sourceId:attempt.id,seconds:attempt.record.seconds,imageCount:measured.length})
      const saveFailure=()=>addRecord.run(id,student,new Date().toISOString(),'error',JSON.stringify(input),
        JSON.stringify({origin:'error',text:'',debugTrace}))
      if (!agent) {
        trace.push({stage:'setup',operation:'createAgent',status:'failed',error:'agent_unavailable'})
        saveFailure()
        return send(res,503,{error:'AI 코치를 준비 중이에요.'})
      }
      active.add(session.id)
      try {
        const learning=learningContext(session)
        if (help) {
          const asksProgress=/(?:진행\s*(?:상황|상태|정도)|어디까지\s*(?:했|왔|진행)|어(?:떤|떠한)\s*(?:상황|단계)|(?:현재|지금)\s*(?:목표|단계))/u.test(help)
          const asksAboutMaterial=/(?:사진|영상|화면|장면|이미지|보이)/u.test(help)
          const includeCurrentMedia=!asksProgress || asksAboutMaterial
          const selected=sceneSecond===null ? null : {a:sceneSecond}
          const attemptImages=measurementVisuals(attempt?.measurement,entry) ?? []
          const latestAttempt={
            observation:last.input.notes,question:last.output.question,feedback:last.output.feedback,
            reply:last.output.text,sceneChecks:last.output.sceneChecks,nextGoal:last.output.nextGoal,
            measurement:attempt ? {observation:attempt.record.text,seconds:attempt.record.seconds,
              labels:attempt.labels,sceneChecks:attempt.checks} : undefined
          }
          const visuals=await traceStep(trace,'media','observationMedia',
            async ()=>{
              const currentImages=includeCurrentMedia ? await observationMedia(session.organism,media,selected,sceneSecond) : []
              return [...currentImages,...attemptImages]
            },
            images=>({imageCount:images.length,includeCurrentMedia,previousMeasurementImages:attemptImages.length}))
          input.visualEvidence=visuals.map(item=>item.label)
          const output=await agent.help({subject:entry.title,type,media,canAttachScenes:!entry.youtubeId,help,first:session.first,scene:includeCurrentMedia ? scene : undefined,visuals,learning,
            goals:last.output.goals,typeAchievement:last.output.typeAchievement,previousQuestion:last.output.question,latestAttempt,
            activityContext:observationHelpContext(session,entry,{type}),trace})
          addRecord.run(id,student,new Date().toISOString(),mode,JSON.stringify(input),JSON.stringify({...output,debugTrace}))
          return send(res,200,publicPractice(id,output,input))
        }
        const firstRecord = readTurn.get(session.id,student)
        const firstInput = firstRecord ? JSON.parse(firstRecord.input) : null
        const firstScene = firstInput?.scene
        const firstComparison = type==='time' && !practiceNotes && !entry.youtubeId
          ? firstComparisonScenes(entry,firstInput?.records,session.first) : undefined
        const firstSceneEvidence = firstRecord ? JSON.parse(firstRecord.output).sceneChecks : undefined
        const previewMarks = firstComparison
          ? {a:firstComparison.seconds[0],b:firstComparison.seconds[1]} : marks
        const [sceneChecks,visuals,firstRatings] = await Promise.all([
          traceStep(trace,'scene_check','checkAttachedScenes',()=>checkAttachedScenes(session.organism,assessmentNotes ? rowsFor(records,assessmentNotes) : records,measured,true),
            checks=>({scenes:checks?.map(({index,seconds,automaticScene,status,measurementStatus,changeStatus,countClaims})=>({index,seconds,automaticScene,status,measurementStatus,changeStatus,countClaims}))})),
          traceStep(trace,'media','observationMedia',async ()=>{
            if (mode==='guide' && media==='video') return []
            const images=await observationMedia(session.organism,media,previewMarks,sceneSecond)
            return [...images,...measured]
          },
            images=>({imageCount:images.length})),
          traceStep(trace,'baseline','initialRatings',()=>initialRatings(session,entry,firstRecord),
            ratings=>({recordCount:ratings.length,cached:Boolean(firstRecord && JSON.parse(firstRecord.output).ratings)}))
        ])
        const otherFocuses = practiceNotes ? [] : Object.entries(observationTypes).flatMap(([otherType,{label}])=>{
          if (otherType===type) return []
          const previous=parsedPractice(readType.get(student,session.id,otherType))
          const focus=previous?.output.observationFocus
          return focus ? [{type:label,focus}] : []
        })
        let spatialCoverage=last?.output.spatialCoverage
        if (type==='part' && last && !spatialCoverage) {
          const olderRatings=readPracticeHistory.all(student,session.id).map(parsedPractice).reverse()
            .filter(turn=>turn.input.practiceType==='part').flatMap(turn=>turn.output.ratings ?? [])
          spatialCoverage=Object.fromEntries(Object.entries({whole:'전체',part:'부분'}).flatMap(([scope,label])=>{
            const evidence=olderRatings.find(row=>row.objectivity>=1 && row.types?.includes(label))
            return evidence ? [[scope,evidence.text]] : []
          }))
        }
        Object.assign(input,{marks,markedScenes,visualEvidence:visuals.map(item=>item.label)})
        const priorPracticeRatings=practiceNotes && last && !last.output.goals?.objectivity?.baseline
          ? readPracticeHistory.all(student,session.id).reverse().map(parsedPractice)
            .filter(turn=>turn.input.practiceType===type && turn.input.notes)
            .flatMap(turn=>turn.output.ratings ?? [])
          : []
        const output = await agent.practice({type,typeOnly:true,subject:entry.title,first:session.first,trace,
          notes:assessmentNotes,spatialCoverage,media,canAttachScenes:!entry.youtubeId,marks,visuals,scene:mode==='guide' && media==='video' ? undefined : scene,markedScenes,firstScene,otherFocuses,learning,
          sceneEvidence:sceneChecks,firstSceneEvidence,pairedRecords,firstComparison,initialRatings:firstRatings,priorPracticeRatings,
          rows:rowsFor(records,assessmentNotes),measurementFollowup:followup ? practiceNotes : undefined,
          previous:last ? {text:last.output.text,question:last.output.question,notes:last.input.notes,goals:last.output.goals,extraObjectivity:last.output.extraObjectivity,
            typeAchievement:last.output.typeAchievement,typeProgress:last.output.typeProgress,assessment:last.output.assessment,
            sceneChecks:last.output.sceneChecks,questionRule:last.output.questionRule,questionEvidence:last.output.questionEvidence,quantitativeFallback:last.output.quantitativeFallback} : null})
        db.exec('BEGIN')
        try {
          addRecord.run(id,student,new Date().toISOString(),mode,JSON.stringify(input),JSON.stringify({...output,sceneChecks,debugTrace,studentText:publicPractice(id,output,input).text}))
          if (practiceNotes) advanceSession.run(practiceNotes,id,session.id,student)
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
        return send(res,200,publicPractice(id,{...output,sceneChecks},input))
      } catch (error) {
        console.error('Observation type practice failed:',error.message)
        if (!trace.some(step=>step.status==='failed')) {
          trace.push({stage:'request',operation:'POST /api/practice',status:'failed',error:'processing_error'})
        }
        try {saveFailure()} catch (saveError) {
          console.error('Observation failure record could not be saved:',saveError.message)
        }
        return send(res,502,{error:'AI 안내를 받지 못했어요. 잠시 후 다시 시도해 주세요.'})
      } finally {active.delete(session.id)}
    }
    if (path === '/api/revision') {
      const existing=readChecks.all(session.id).find(check=>check.kind==='revision')
      const revision=existing ? JSON.parse(existing.notes) : {}
      const complete=result=>result?.met || result?.skipped
      const nextOrder=1+Math.max(0,...(revision.help ?? []).map(turn=>turn.order ?? 0),
        ...['objectivity','depth'].flatMap(key=>{
          const last=revision[key]
          return last ? [last,...(last.previousAttempts ?? [])].map(turn=>turn.order ?? 0) : []
        }))
      const axis=complete(revision.objectivity) ? 'depth' : 'objectivity'
      if (typeof revision.before==='string' || complete(revision.depth)) return send(res,200,{revision,candidates:[]})
      if (!agent) return send(res,503,{error:'AI 코치를 준비 중이에요.'})
      const guidance=raw.action==='guidance'
      const revisionId=randomUUID()
      const started=performance.now()
      const logRevision=(mode,input,output)=>addRecord.run(revisionId,student,new Date().toISOString(),mode,
        JSON.stringify({activity:session.id,organism:session.organism,axis,...input}),
        JSON.stringify({...output,debugTrace:{requestType:mode,build:process.env.RAILWAY_GIT_COMMIT_SHA ?? null,
          steps:[{stage:'revision',operation:mode,status:mode==='revision-error' ? 'failed' : 'completed',
            durationMs:Math.round(performance.now()-started)}]}}))

      if (!guidance) active.add(session.id)
      try {
        const initial=readTurn.get(session.id,student)
        const firstInput=JSON.parse(initial?.input ?? '{}')
        const firstRatings=await initialRatings(session,entry,initial)
        const history=readPracticeHistory.all(student,session.id).map(parsedPractice)
        const sources=[{id:session.id,input:{...firstInput,notes:session.first},ratings:firstRatings},
          ...history.filter(item=>item.input.notes).map(({id,input,output})=>({id,input,ratings:output.ratings ?? []}))]
        const choices=sources.flatMap(({id,input,ratings})=>rowsFor(input.records,input.notes).flatMap((row,index)=>{
          const rating=ratings.find(item=>item.text===row.text)
          const baseline=rating?.[axis]
          if (!Number.isInteger(baseline) || (axis==='depth' ? baseline!==1 || row.text===revision.objectivity?.before : baseline<0 || baseline>2)) return []
          return [{source:id,index,text:row.text,baseline,row,input}]
        }))
        const candidates=choices.map(({source,index,text,baseline,row})=>({source,index,text,baseline,second:row.seconds?.[0]}))
        if (raw.action==='options') return send(res,200,{revision,candidates})
        if (raw.axis!==axis) return send(res,409,{error:'현재 목표를 다시 확인해 주세요.'})
        if (raw.action==='skip' && !choices.length) {
          revision[axis]={skipped:true,order:nextOrder}
        } else {
          const choice=choices.find(item=>item.source===raw.source && item.index===raw.index)
          if (guidance) {
            if (!choice) return send(res,400,{error:'현재 목표에 맞는 문장을 골라 주세요.'})
            const {diagnosis,limitation}=await imageLogContext.run({id:revisionId,call:0},()=>
              agent.explainRevisionBaseline({text:choice.text,axis,baseline:choice.baseline}))
            logRevision('revision-guidance',{source:choice.source,index:choice.index,notes:choice.text},
              {text:[diagnosis,limitation].filter(Boolean).join('\n'),baseline:choice.baseline})
            return send(res,200,{diagnosis:diagnosis.trim(),limitation:limitation?.trim()})
          }
          const shownGuidance=choice && ['diagnosis','question'].every(key=>
            typeof raw.shownGuidance?.[key]==='string' && raw.shownGuidance[key].trim())
            ? {source:choice.source,index:choice.index,
                diagnosis:raw.shownGuidance.diagnosis.trim().slice(0,1000),
                question:raw.shownGuidance.question.trim().slice(0,1000)}
            : undefined
          let revisionNotes=notes
          if (raw.action==='help') {
            const question=typeof raw.question==='string' ? raw.question.trim() : ''
            if (!question || question.length>1000 || (raw.source!==undefined && !choice)) {
              return send(res,400,{error:'질문을 1,000자 이내로 적어 주세요.'})
            }
            const last=revision[axis]
            const previousReview=last && !last.skipped && (!choice || (last.source===choice.source && last.index===choice.index))
              ? {text:last.after,score:last.score,feedback:last.feedback,highlights:last.highlights} : undefined
            const recentHelp=(revision.help ?? []).filter(turn=>turn.axis===axis)
              .slice(-4).map(({question,reply})=>({question,reply}))
            const guidance=shownGuidance ?? [last,...(last?.previousAttempts ?? []).slice().reverse(),
              ...(revision.help ?? []).filter(turn=>turn.axis===axis).slice().reverse()]
              .map(turn=>turn?.shownGuidance).find(item=>item &&
                (!choice || (item.source===choice.source && item.index===choice.index)))
            const {intent,reply}=await imageLogContext.run({id:revisionId,call:0},()=>
              agent.helpRevision({axis,text:choice?.text ?? last?.before,baseline:choice?.baseline ?? last?.baseline,
                question,previousReview,recentHelp,guidance,canMeasure:!entry.youtubeId,
                activityContext:observationHelpContext(session,entry,{axis,revision})}))
            if (intent==='observation' && choice && question!==choice.text) {
              revisionNotes=question
            } else {
              const answer=reply.trim() || (intent==='observation'
                ? choice ? '선택한 원래 문장에 새로 확인한 내용을 덧붙인 뒤 다시 보내 주세요.'
                  : '검토할 원래 관찰 기록을 먼저 선택한 뒤 이 문장을 보내 주세요.'
                : '')
              if (!answer) return send(res,502,{error:'도움말을 받지 못했어요. 다시 시도해 주세요.'})
              revision.help=[...(revision.help ?? []),{axis,question,reply:answer,order:nextOrder,shownGuidance}]
              writeCheck.run(session.id,'revision',JSON.stringify(revision))
              logRevision('revision-help',{help:question,source:choice?.source,index:choice?.index},
                {text:answer,intent,order:nextOrder})
              return send(res,200,{revision})
            }
          }
          const newImages=measurementVisuals(raw.measurement,entry)
          if (!choice || !revisionNotes || revisionNotes.length>2500 || revisionNotes===choice.text || !newImages) {
            return send(res,400,{error:'목표에 맞는 문장을 고르고 다듬은 기록과 첨부 장면을 확인해 주세요.'})
          }
          const newSeconds=[...new Set(newImages.map(image=>image.second))]
          const seconds=media==='photo' ? [] : newSeconds.length ? newSeconds
            : choice.row.seconds?.length ? choice.row.seconds : sceneSecond===null ? [] : [sceneSecond]
          const visuals=media==='video' ? entry.youtubeId ? [] : await observationTimeline(session.organism,seconds,{includeSingleFrame:true})
            : await observationMedia(session.organism,media)
          const originalImages=(measurementVisuals(choice.input.measurement,entry) ?? [])
            .filter(image=>media==='photo' || seconds.includes(image.second))
          const reviewedImages=[...visuals,...originalImages,...newImages]
          const target=choice.baseline+1
          const {score,feedback,highlights=[],regions=[]}=await imageLogContext.run(
            {id:revisionId,call:raw.action==='help' ? 1 : 0},()=>agent.reviewRevision({subject:entry.title,axis,baseline:choice.baseline,target,
              before:choice.text,after:revisionNotes,visuals:reviewedImages}))
          const spans=highlights.flatMap(({quote,kind,explanation})=>{
            const start=quote.trim() ? revisionNotes.indexOf(quote) : -1
            return start<0 ? [] : [{start,end:start+quote.length,quote,kind,explanation}]
          }).sort((a,b)=>a.start-b.start)
          const boxes=regions.filter(({imageIndex,x,y,width,height})=>
            Number.isInteger(imageIndex) && imageIndex>=0 && imageIndex<reviewedImages.length &&
            [x,y,width,height].every(Number.isFinite) && x>=0 && y>=0 &&
            width>0 && height>0 && x+width<=100 && y+height<=100
          ).slice(0,2)
          const images=reviewedImages.flatMap(({label,bytes},index)=>{
            if (label.startsWith('2×2 필름스트립')) return []
            const digest=createHash('sha256').update(bytes).digest('hex')
            insertImage.run(digest,bytes)
            return [{label,digest,regions:boxes.filter(box=>box.imageIndex===index)}]
          })
          const previous=revision[axis]
          const {previousAttempts=[],...lastAttempt}=previous ?? {}
          revision[axis]={order:nextOrder,previousAttempts:previous ? [...previousAttempts,lastAttempt] : [],before:choice.text,after:revisionNotes,source:choice.source,index:choice.index,
            baseline:choice.baseline,target,score,feedback,highlights:spans,images,shownGuidance,met:score>=target}
        }
        writeCheck.run(session.id,'revision',JSON.stringify(revision))
        const {previousAttempts,...review}=revision[axis]
        logRevision('revision-review',{notes:review.after,source:review.source,index:review.index,
          ...(raw.action==='help' ? {help:raw.question} : {})},{...review,text:review.feedback})
        return send(res,200,{revision,reviewed:raw.action!=='skip'})
      } catch (error) {
        console.error('Observation revision failed:',error.message)
        if (raw.action!=='options') logRevision('revision-error',{notes:notes || undefined,help:raw.question},
          {text:'기록 검토 요청을 처리하지 못했습니다.'})
        return send(res,502,{error:'기록을 확인하지 못했어요. 다시 시도해 주세요.'})
      } finally {
        if (!guidance) active.delete(session.id)
      }
    }
    const input = {activity:session.id,organism:session.organism,first:session.first,notes,media,marks}
    const saved = session.latest_turn ? readTurn.get(session.latest_turn,student) : null
    const prior = saved ? JSON.parse(saved.output) : null
    const id = randomUUID()
    logStudentImages(id,[])
    const date = new Date().toISOString()
    const checks = Object.fromEntries(readChecks.all(session.id).filter(c=>c.notes && !['draft','reflection','revision'].includes(c.kind)).map(c=>[c.kind,c.notes]))
    if (!agent) return send(res,503,{error:'AI 코치 설정을 준비 중이에요. 관찰 기록은 작성할 수 있어요.'})
    if (path === '/api/report') {
      const finished=raw.preview!==true
      const submitted = readPracticeHistory.all(student,session.id).map(parsedPractice).filter(item=>item.input.notes)
      active.add(session.id)
      try {
        const legacy = !submitted.length && saved ? parsedPractice({...saved,id:session.latest_turn}) : null
        if (legacy?.input.notes) submitted.push(legacy)
        const firstRatings = await initialRatings(session,entry)
        const later = []
        for (let offset=0;offset<submitted.length;offset+=2) {
          const batch=await Promise.all(submitted.slice(offset,offset+2).map(async ({input,output})=>{
            const type=observationTypes[input.practiceType]?.label ?? '다시 관찰'
            const ratings=output.ratings ?? await agent.diagnoseRecords({subject:entry.title,media,
              rows:rowsFor(input.records,input.notes),sceneEvidence:output.sceneChecks})
            return {type,notes:input.notes,ratings,goals:output.goals}
          }))
          later.push(...batch)
        }
        const output = await agent.report({subject:entry.name,firstRatings,later})
        db.exec('BEGIN')
        try {
          if (finished) finishSession.run(session.id,student)
          const reportNotes = later.map(record=>`${record.type}\n${record.notes}`).join('\n\n')
          addRecord.run(id,student,date,'report',JSON.stringify({...input,notes:reportNotes,checks}),JSON.stringify(output))
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
        return send(res,200,{id,finished,report:publicReport(output,session.first)})
      } catch (error) {
        console.error('Observation report failed:',error.message)
        return send(res,502,{error:'AI 보고서를 만들지 못했어요. 관찰 기록을 유지했으니 다시 시도해 주세요.'})
      } finally {
        active.delete(session.id)
      }
    }
    if (!notes || notes.length > 2500) return send(res,400,{error:'관찰 기록을 확인해 주세요.'})
    if ((raw.previousId ?? null) !== session.latest_turn) return send(res,409,{error:'새로 고침하여 가장 최근 관찰을 다시 열어 주세요.'})
    const history = recentWork.all(student,session.id).map(row=>JSON.parse(row.output))
      .filter(row=>row.progress === 'met' && row.evidence)
      .slice(0,3).map(row=>({goal:row.previousGoal,evidence:row.evidence.slice(0,150)}))
    active.add(session.id)
    try {
      const visuals = await observationMedia(session.organism,media,marks,sceneSecond)
      const output = await agent.coach({
        first:session.first,observation:notes,subject:organisms[session.organism].title,media,marks,history,visuals,checks,
        previous:prior ? {goal:prior.goal,attempts:prior.attempts,question:prior.question,observation:session.latest} : null
      })
      db.exec('BEGIN')
      try {
        addRecord.run(id,student,date,'coach',JSON.stringify({...input,visualEvidence:visuals.map(item=>item.label)}),JSON.stringify(output))
        advanceSession.run(notes,id,session.id,student)
        clearDraft.run(session.id)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return send(res,200,{id,text:learnerSummary(output.text),progress:output.progress})
    } catch (error) {
      console.error('Direct observation agent failed:',error.message)
      return send(res,502,{error:'AI 질문을 만들지 못했어요. 작성한 기록을 확인하고 다시 시도해 주세요.'})
    } finally {
      active.delete(session.id)
    }
  }
  return send(res,404,{error:'주소를 확인해 주세요.'})
}).listen(Number(process.env.PORT || 3000),'::',() => {
  console.log(agent ? 'Observation agent: direct OpenAI ready' : 'Observation agent: practice only')
})
