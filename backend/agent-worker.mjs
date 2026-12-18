import { readFileSync } from 'node:fs'
import { createAgent, practiceGuideVersion } from '../observation-agent.js'
import { observationTypes } from '../public/observation-types.js'
import { organisms } from '../public/organisms.js'
import { observationFrame, observationMedia } from '../observation-media.js'

try {
  const { operation, material, media, marks, seconds, sceneSecond, onlyPair, data } =
    JSON.parse(readFileSync(0, 'utf8'))
  let result
  if (operation === 'metadata') result = { organisms, observationTypes, practiceGuideVersion }
  else if (operation === 'frame') {
    result = (await observationFrame(material, sceneSecond)).bytes.toString('base64')
  } else {
    const agent = createAgent({key:process.env.OPENAI_API_KEY,model:process.env.OPENAI_MODEL})
    if (!agent || !['practice','help','report','reviewScenes','diagnoseRecords','coach'].includes(operation)) {
      throw new Error('Observation agent operation unavailable')
    }
    const visuals = seconds
      ? await Promise.all(seconds.map(second=>observationFrame(material,second)))
      : material ? await observationMedia(material,media,marks,sceneSecond,{onlyPair}) : []
    result = operation === 'reviewScenes'
      ? await agent.reviewScenes(data.subject,data.records,visuals)
      : await agent[operation]({...data,visuals})
    if (material && operation !== 'reviewScenes') result = {result, sources:visuals.map(image=>image.label)}
  }
  process.stdout.write(JSON.stringify(result))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
