import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const origin = process.env.ANYTHINGLLM_URL?.replace(/\/$/, '')
const password = process.env.ANYTHINGLLM_SETUP_PASSWORD
if (!password) process.exit(0)
const config = join(process.env.DATA_DIR || 'data', 'rag-config.json')

async function request(path, { token, data, form } = {}) {
  const headers = token ? { Authorization: 'Bearer ' + token } : {}
  if (data) headers['Content-Type'] = 'application/json'
  const response = await fetch(origin + path, {
    method: data || form ? 'POST' : 'GET',
    headers,
    body: form || (data && JSON.stringify(data)),
    signal: AbortSignal.timeout(180000)
  })
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`)
  return response.json()
}

try {
  const session = await request('/api/request-token', { data: { password } })
  if (!session.token) throw new Error('No administrator session')
  let saved
  try { saved = JSON.parse(readFileSync(config, 'utf8')) } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (!saved) {
    const result = await request('/api/system/generate-api-key', {
      token: session.token, data: { name: '관찰실 웹앱' }
    })
    if (!result.apiKey?.secret) throw new Error('No integration key')
    saved = { key: result.apiKey.secret, slug: null, indexed: false }
    writeFileSync(config, JSON.stringify(saved), { mode: 0o600 })
  }
  if (!saved.slug) {
    const result = await request('/api/v1/workspace/new', {
      token: saved.key, data: { name: 'Observation Lab', chatMode: 'query' }
    })
    if (!result.workspace?.slug) throw new Error('No workspace slug')
    saved.slug = result.workspace.slug
    writeFileSync(config, JSON.stringify(saved), { mode: 0o600 })
  }
  if (!saved.indexed) {
    const form = new FormData()
    const guide = readFileSync(new URL('./research/observation-guide.md', import.meta.url))
    form.set('file', new Blob([guide], { type: 'text/plain' }), 'observation-research-guide.txt')
    form.set('addToWorkspaces', saved.slug)
    const result = await request('/api/v1/document/upload', { token: saved.key, form })
    if (!result.success) throw new Error('Document indexing unsuccessful')
    saved.indexed = true
    writeFileSync(config, JSON.stringify(saved), { mode: 0o600 })
  }
  console.log('Observation RAG workspace and index are ready.')
} catch (error) {
  console.error('Observation RAG setup failed:', error.message, error.cause?.code || '')
  process.exitCode = 1
}
