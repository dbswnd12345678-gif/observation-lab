import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { chapterAt, organisms, videoMoment } from './public/organisms.js'

const extract = promisify(execFile)
const cache = new Map()

function frame(organism, time) {
  const id = `${organism}:${time}`
  if (!cache.has(id)) {
    const path = fileURLToPath(new URL(`./public/${organism}.mp4`,import.meta.url))
    const pending = extract('ffmpeg',[
      '-v','error','-threads','1','-ss',String(time),'-i',path,
      '-frames:v','1','-vf',"scale='min(768,iw)':-2",'-c:v','mjpeg','-threads','1','-q:v','4','-f','image2pipe','pipe:1'
    ],{encoding:'buffer',timeout:8000,maxBuffer:600000}).then(({stdout})=>{
      if (!stdout.length) throw new Error('Video frame unavailable')
      return stdout
    }).catch(error=>{cache.delete(id);throw error})
    cache.set(id,pending)
  }
  return cache.get(id)
}

export async function observationMedia(organism,media,marks,sceneSecond,{onlyPair=false}={}) {
  if (!Object.hasOwn(organisms,organism)) throw new Error('Unknown observation material')
  if (media !== 'video') {
    const bytes = await readFile(new URL(`./public/${organism}.jpg`,import.meta.url))
    return [{label:'관찰 사진 한 장',bytes}]
  }
  const entry = organisms[organism]
  const {maxSecond,youtubeId,chapters} = entry
  if (youtubeId) return []
  const selected = [...new Set([marks?.a,marks?.b].filter(Number.isInteger))]
  const current = chapterAt(entry,sceneSecond ?? selected[0] ?? 0)
  const start = current?.start ?? 0
  const end = (current ? chapters[chapters.indexOf(current)+1]?.start : undefined) ?? maxSecond
  const defaults = [.2,.5,.8].map(fraction=> Math.floor(start+(end-start)*fraction))
  if (current) defaults.unshift(sceneSecond ?? selected[0] ?? start)
  else if (selected.length) {
    const distance = time=>Math.min(...selected.map(mark=>Math.abs(time-mark)))
    defaults.sort((a,b)=>distance(b)-distance(a))
  }
  const times = [...new Set((onlyPair || chapters) && selected.length===2 ? selected : [...selected,...defaults])].slice(0,3).sort((a,b)=>a-b)
  return Promise.all(times.map(time=>observationFrame(organism,time)))
}

export async function observationFrame(organism,time) {
  const entry = organisms[organism]
  // The last whole second may coincide with the end of a clip.
  const safeTime = entry.chapters ? time : Math.min(time,entry.maxSecond-.25)
  const label = safeTime === time ? `${time}초` : `${time}초 표시 직전 장면(${safeTime}초)`
  const moment=videoMoment(entry,time)
  const chapterLabel=moment ? ` · 전체 재생 시각 ${moment.playbackTime} · 챕터 '${moment.chapter}' · 챕터 시작 후 ${moment.chapterSecond}초` : ''
  return {label:`관찰 영상 ${label}${chapterLabel}`,bytes:await frame(organism,safeTime)}
}
