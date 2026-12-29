export function createPilotData(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS observation_timing (
      id TEXT PRIMARY KEY, student TEXT NOT NULL, run TEXT NOT NULL, activity TEXT,
      organism TEXT NOT NULL, date TEXT NOT NULL, step INTEGER NOT NULL,
      kind TEXT NOT NULL, milliseconds INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS observation_timing_student_date ON observation_timing(student,date);
    CREATE INDEX IF NOT EXISTS observation_records_date ON records(date);
  `)
  const insert = db.prepare('INSERT OR IGNORE INTO observation_timing VALUES (?,?,?,?,?,?,?,?,?)')
  const link = db.prepare('UPDATE observation_timing SET activity=? WHERE student=? AND run=? AND organism=? AND activity IS NULL')
  const byRun = db.prepare('SELECT activity FROM observation_timing WHERE student=? AND run=? AND organism=? AND activity IS NOT NULL LIMIT 1')
  const initialRun = db.prepare(`SELECT id AS activity FROM records WHERE student=? AND mode='initial'
    AND json_extract(input,'$.timingRun')=? AND json_extract(input,'$.organism')=? LIMIT 1`)
  const calls = db.prepare('SELECT call_number AS number,details FROM observation_agent_calls WHERE record_id=? ORDER BY call_number')
  const images = db.prepare('SELECT call_number AS call,stage,position,label,digest FROM observation_image_log WHERE record_id=? ORDER BY call_number,position')
  const revision = db.prepare("SELECT notes FROM observation_checks WHERE activity=? AND kind='revision'")
  const session = db.prepare('SELECT id,organism,finished FROM observation_sessions WHERE id=?')
  const runPattern = /^[a-f0-9-]{36}$/i
  function save(student, raw, activity) {
    if (!runPattern.test(raw.run ?? '') || !Array.isArray(raw.samples) || !raw.samples.length || raw.samples.length>60 ||
        raw.samples.some(sample=>!sample || !runPattern.test(sample.id ?? '') ||
          !Number.isInteger(sample.step) || sample.step<0 || sample.step>4 ||
          !['video','writing','reading','idle','waiting'].includes(sample.kind) ||
          !Number.isInteger(sample.ms) || sample.ms<1 || sample.ms>2000)) return false
    const date=new Date().toISOString()
    const linked=activity ?? byRun.get(student,raw.run,raw.organism)?.activity ?? initialRun.get(student,raw.run,raw.organism)?.activity ?? null
    for (const {id,step,kind,ms} of raw.samples) insert.run(id,student,raw.run,linked,raw.organism,date,step,kind,ms)
    return true
  }
  function exportData({logins,from,to}) {
    const ids=logins.length ? logins.map(()=>'?').join(',') : ''
    const filter=ids ? `AND learners.login IN (${ids})` : ''
    const events=db.prepare(`SELECT records.id,date,mode,input,output,records.student,learners.login
      FROM records LEFT JOIN learners USING(student)
      WHERE date>=? AND date<? ${filter} ORDER BY date,records.rowid`).all(from,to,...logins)
    const timing=db.prepare(`SELECT t.*,learners.login FROM observation_timing t
      LEFT JOIN learners USING(student) WHERE date>=? AND date<? ${filter}
      ORDER BY date,t.rowid`).all(from,to,...logins)
    const activityIds=new Set(timing.map(row=>row.activity).filter(Boolean))
    const records=events.map(row=>{
      const input=JSON.parse(row.input)
      if (input.activity) activityIds.add(input.activity)
      if (input.measurement) {
        const measurements=Array.isArray(input.measurement) ? input.measurement : [input.measurement]
        input.measurement=measurements.map(({jpeg,...metadata})=>metadata)
      }
      return {...row,input,output:JSON.parse(row.output),
        calls:calls.all(row.id).map(({number,details})=>({number,...JSON.parse(details)})),
        images:images.all(row.id)}
    })
    const activities=[...activityIds].map(id=>{
      const activity=session.get(id)
      const saved=revision.get(id)
      return {...activity,id,revision:saved ? JSON.parse(saved.notes) : null}
    })
    return {version:1,from,to,studentIds:logins,exportedAt:new Date().toISOString(),
      timingBasis:'One-second foreground samples. Date is server receipt time. Idle means no recent interaction for at least 60 seconds. Activity revision snapshots may include turns outside the export period.',
      records,timing,activities}
  }
  return {save,exportData,link:(activity,student,run,organism)=>{
    if (runPattern.test(run ?? '')) link.run(activity,student,run,organism)
  }}
}
