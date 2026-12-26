import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { observationMedia, observationTimeline } from '../observation-media.js'

const ffmpegAvailable=spawnSync('ffmpeg',['-version']).status===0

test('video timelines fit the image budget and stay within chapter boundaries', {skip:!ffmpegAvailable}, async ()=>{
  const [single]=await observationTimeline('monarch-life',[71])
  assert.equal(single.detail,'high')
  assert.match(single.label,/좌상 1:11 \(71초\).*우하 1:12 \(72초\)/)
  const jpeg=spawnSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height',
    '-of','csv=p=0:s=x','pipe:0'],{input:single.bytes,encoding:'utf8'})
  assert.equal(jpeg.status,0)
  assert.equal(jpeg.stdout.trim(),'1024x1024')

  const [reference,context]=await observationTimeline('monarch-life',[71],{includeSingleFrame:true})
  assert.equal(reference.second,71)
  assert.match(reference.label,/관찰 영상 71초/)
  assert.equal(context.label,single.label)

  const pair=await observationTimeline('monarch-life',[69,65])
  assert.equal(pair.length,3)
  assert.match(pair[0].label,/65초/)
  assert.match(pair[1].label,/69초/)
  assert.match(pair[2].label,/65\.8초.*66\.6초.*67\.4초.*68\.2초/)

  const across=await observationTimeline('monarch-life',[14,15])
  assert.equal(across.length,2)
  assert.ok(across.every(frame=>frame.label.includes('서로 다른 챕터')))

  const onlyCurrent=await observationMedia('lima-bean','video',null,60)
  assert.equal(onlyCurrent.length,1)
  assert.match(onlyCurrent[0].label,/58초.*59초.*60초.*61초/)
})
