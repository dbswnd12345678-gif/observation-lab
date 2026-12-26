import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { chapterAt, organisms, videoMoment } from './public/organisms.js'

const extract = promisify(execFile)
const cache = new Map()
const cacheLimit = 100
const font = [
  '/usr/share/fonts/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/TTF/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
].find(path=>existsSync(path))
const corners = ['좌상','우상','좌하','우하']

function cachedImage(key, args) {
  const cached = cache.get(key)
  if (cached) {
    cache.delete(key)
    cache.set(key,cached)
    return cached
  }
  const pending = extract('ffmpeg',['-v','error',...args,
    '-frames:v','1','-c:v','mjpeg','-threads','1','-q:v','4','-f','image2pipe','pipe:1'
  ],{encoding:'buffer',timeout:12000,maxBuffer:1024*1024}).then(({stdout})=>{
    if (!stdout.length) throw new Error('Video frame unavailable')
    return stdout
  }).catch(error=>{
    if (cache.get(key)===pending) cache.delete(key)
    throw error
  })
  cache.set(key,pending)
  if (cache.size>cacheLimit) cache.delete(cache.keys().next().value)
  return pending
}

function videoInput(organism,time) {
  const path = fileURLToPath(new URL(`./public/${organism}.mp4`,import.meta.url))
  return ['-threads','1','-ss',String(time),'-i',path]
}

function safeTime(entry,time) {
  // Seeking at the last whole second can land on the end of a clip.
  return entry.chapters ? time : Math.min(time,Math.max(0,entry.maxSecond-.25))
}

function timestamp(second) {
  const minutes=Math.floor(second/60)
  const seconds=second-minutes*60
  const label=Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(2).replace(/0+$/,'')
  return `${minutes}:${label.padStart(label.includes('.') ? 3+label.split('.')[1].length : 2,'0')}`
}

async function contactSheet(organism,times,context) {
  const entry=organisms[organism]
  const samples=times.map(time=>safeTime(entry,time))
  const tiles=samples.map((time,index)=>{
    const label=timestamp(time).replace(':','\\:')
    const overlay=font ? `,drawtext=fontfile=${font}:text='${label}':x=12:y=10:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=5` : ''
    return `[${index}:v]scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2,setsar=1${overlay}[tile${index}]`
  })
  const grid='[tile0][tile1][tile2][tile3]xstack=inputs=4:layout=0_0|512_0|0_512|512_512:shortest=1[grid]'
  const bytes=await cachedImage(`sheet:${organism}:${samples.join(',')}`,[
    ...samples.flatMap(time=>videoInput(organism,time)),
    '-filter_complex_threads','1','-filter_complex',[...tiles,grid].join(';'),'-map','[grid]'
  ])
  return {label:`2×2 필름스트립 · ${context} · ${samples.map((time,index)=>`${corners[index]} ${timestamp(time)} (${time}초)`).join(' → ')}`,
    bytes,detail:'high'}
}

export async function observationTimeline(organism,selected,{includeSingleFrame=false}={}) {
  const entry=organisms[organism]
  const [first,second]=[...new Set(selected)].sort((a,b)=>a-b)
  if (first===undefined) return []
  const chapter=chapterAt(entry,first)
  if (second!==undefined) {
    const frames=[observationFrame(organism,first),observationFrame(organism,second)]
    if (chapter!==chapterAt(entry,second)) {
      // An edit is not a continuous observation of one individual.
      return (await Promise.all(frames)).map(image=>({...image,label:`${image.label} · 서로 다른 챕터의 단계별 비교`}))
    }
    const interior=[1,2,3,4].map(step=>Number((first+(second-first)*step/5).toFixed(2)))
    return Promise.all([...frames,contactSheet(organism,interior,`${first}초~${second}초 사이`)])
  }
  const start=chapter?.start ?? 0
  const next=chapter ? entry.chapters[entry.chapters.indexOf(chapter)+1]?.start : undefined
  const end=Math.min(entry.maxSecond,next===undefined ? entry.maxSecond : next-1)
  const times=[-2,-1,0,1].map(offset=>Math.min(end,Math.max(start,first+offset)))
  return Promise.all([...(includeSingleFrame ? [observationFrame(organism,first)] : []),
    contactSheet(organism,times,`기준 ${first}초 전후${chapter ? ` · ${chapter.title}` : ''}`)])
}

export async function observationMedia(organism,media,marks,sceneSecond) {
  if (!Object.hasOwn(organisms,organism)) throw new Error('Unknown observation material')
  if (media !== 'video') {
    const bytes = await readFile(new URL(`./public/${organism}.jpg`,import.meta.url))
    return [{label:'관찰 사진 한 장',bytes}]
  }
  if (organisms[organism].youtubeId) return []
  const selected=[marks?.a,marks?.b].filter(Number.isInteger)
  return observationTimeline(organism,selected.length ? selected : [sceneSecond ?? 0])
}

export async function observationFrame(organism,time) {
  const entry=organisms[organism]
  const sampled=safeTime(entry,time)
  const label=sampled===time ? `${time}초` : `${time}초 표시 직전 장면(${sampled}초)`
  const moment=videoMoment(entry,time)
  const chapterLabel=moment ? ` · 전체 재생 시각 ${moment.playbackTime} · 챕터 '${moment.chapter}' · 챕터 시작 후 ${moment.chapterSecond}초` : ''
  const bytes=await cachedImage(`frame:${organism}:${sampled}`,[
    ...videoInput(organism,sampled),'-vf',"scale='min(768,iw)':-2"
  ])
  return {second:time,label:`관찰 영상 ${label}${chapterLabel}`,bytes,detail:'high'}
}
