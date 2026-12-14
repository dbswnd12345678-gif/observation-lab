import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { organisms } from './public/organisms.js'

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

export async function observationMedia(organism,media,marks) {
  if (!Object.hasOwn(organisms,organism)) throw new Error('Unknown observation material')
  if (media !== 'video') {
    const bytes = await readFile(new URL(`./public/${organism}.jpg`,import.meta.url))
    return [{label:'관찰 사진 한 장',bytes}]
  }
  const {maxSecond,youtubeId} = organisms[organism]
  if (youtubeId) return []
  const selected = [...new Set([marks?.a,marks?.b].filter(Number.isInteger))]
  const defaults = [Math.round(maxSecond*.2),Math.round(maxSecond*.5),Math.round(maxSecond*.8)]
    .sort((a,b)=>(selected.length ? Math.min(...selected.map(t=>Math.abs(b-t)))-Math.min(...selected.map(t=>Math.abs(a-t))) : a-b))
  const times = [...new Set([...selected,...defaults])].slice(0,3).sort((a,b)=>a-b)
  const frames = []
  for (const time of times) {
    // A mark may land exactly on the end of a clip. Preserve the mark and label the actual sampled frame.
    const safeTime = Math.min(time,maxSecond-.25)
    const label = safeTime === time ? `${time}초` : `${time}초 표시 직전 장면(${safeTime}초)`
    frames.push({label:`관찰 영상 ${label}`,bytes:await frame(organism,safeTime)})
  }
  return frames
}
