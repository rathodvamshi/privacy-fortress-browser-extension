import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {predict} from './extension/predict.mjs'

const norm = s => s.normalize('NFKC').trim().toLowerCase()
const loadTs = (path, exports) => {
  const code = stripTypeScriptTypes(readFileSync(path, 'utf8'))
  return code + '\n'
}

// Load chunker + spans + decision into one isolated scope just like build.mjs
const bundle =
  'const norm = ' + norm.toString() + ';\n' +
  loadTs('live/detection/chunker.ts') +
  loadTs('live/detection/spans.ts') +
  loadTs('live/detection/decision.ts') +
  'return { splitIntoChunks, chunkHash, getCachedChunkSpans, setCachedChunkSpans, clearSentenceCache, normalizeSpanType, mergeAndDedupeSpans, riskTierOf, evaluateDecisions, verifyNoCriticalLeak }'

const mod = Function(bundle)()
let passed = 0
const check = (name, fn) => { fn(); passed++; console.log('  PASS:', name) }

console.log('Privacy Fortress v2 Checks')

// 1. Build artifacts
check('extension build artifacts exist', () => {
  assert.ok(existsSync('extension/background.js'))
  assert.ok(existsSync('extension/offscreen.js'))
  assert.ok(existsSync('extension/offscreen.html'))
  const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'))
  assert.ok(manifest.permissions.includes('offscreen'), 'missing offscreen permission')
  assert.ok(manifest.content_security_policy.extension_pages.includes("'wasm-unsafe-eval'"), 'missing wasm-unsafe-eval')
  assert.ok(manifest.content_security_policy.extension_pages.includes('https://huggingface.co'), 'missing HF CSP')
})

// 2. Chunker tests
check('chunker splits sentences with exact offsets', () => {
  const text = 'Hello Ramesh. I live in Bhimavaram! Call 9876543210.'
  const chunks = mod.splitIntoChunks(text, 'lbl')
  assert.equal(chunks.length, 3)
  for (const c of chunks) {
    assert.equal(text.slice(c.start, c.end), c.text)
  }
})

check('chunker uses sliding window overlap for long lines', () => {
  const text = 'word '.repeat(300)
  const chunks = mod.splitIntoChunks(text, 'lbl')
  assert.ok(chunks.length >= 2)
  assert.ok(chunks[1].start < chunks[0].end, 'expected window overlap')
})

check('chunker LRU sentence cache hits', () => {
  mod.clearSentenceCache()
  const h = mod.chunkHash('Hello world', 'lbl')
  assert.equal(mod.getCachedChunkSpans(h), null)
  mod.setCachedChunkSpans(h, [{ start: 6, end: 11, value: 'world', type: 'CITY', score: 0.9, source: 'gliner' }])
  const hit = mod.getCachedChunkSpans(h)
  assert.equal(hit.length, 1)
  assert.equal(hit[0].value, 'world')
})

// 3. Spans tests
check('spans normalizes GLiNER labels and filters low confidence', () => {
  assert.equal(mod.normalizeSpanType('phone number'), 'PHONE')
  assert.equal(mod.normalizeSpanType('api key'), 'SECRET')
  assert.equal(mod.normalizeSpanType('bank account'), 'ACCOUNT')
  const text = 'Ramesh went to Bhimavaram'
  const merged = mod.mergeAndDedupeSpans(text, [
    { start: 0, end: 6, value: 'Ramesh', type: 'person', score: 0.92, source: 'gliner' },
    { start: 0, end: 6, value: 'Ramesh', type: 'organization', score: 0.55, source: 'gliner' },
    { start: 15, end: 25, value: 'Bhimavaram', type: 'city', score: 0.30, source: 'gliner' } // below 0.40
  ])
  assert.equal(merged.length, 1)
  assert.equal(merged[0].type, 'PERSON')
})

// 4. 5-Gate Decision Engine tests
check('Gate 0: custom word -> MASK; ignored non-critical -> KEEP; ignored CRITICAL -> LOCKED MASK', () => {
  const text = 'ProjectX and Hyderabad and sk-secret123456'
  const out = mod.evaluateDecisions(text, [
    { start: 0, end: 8, value: 'ProjectX', type: 'PRIVATE', score: 1, source: 'custom', manual: true },
    { start: 13, end: 22, value: 'Hyderabad', type: 'CITY', score: 0.9, source: 'gliner' },
    { start: 27, end: 42, value: 'sk-secret123456', type: 'SECRET', score: 0.99, source: 'gliner', locked: true }
  ], {
    chat: 'chat:1',
    ignored: [{ value: 'Hyderabad', chat: 'chat:1' }, { value: 'sk-secret123456', chat: 'chat:1' }],
    predictFn: predict
  })
  assert.equal(out[0].action, 'mask')
  assert.equal(out[1].action, 'keep')
  assert.equal(out[2].action, 'mask')
  assert.equal(out[2].locked, true)
})

check('Gate 1: CRITICAL tier is always LOCKED MASK', () => {
  const text = 'My password is cat999 and card 4111222233334444'
  const out = mod.evaluateDecisions(text, [
    { start: 15, end: 21, value: 'cat999', type: 'SECRET', score: 0.85, source: 'gliner' },
    { start: 31, end: 47, value: '4111222233334444', type: 'CARD', score: 0.95, source: 'gliner' }
  ], { predictFn: predict })
  for (const d of out) {
    assert.equal(d.tier, 'CRITICAL')
    assert.equal(d.action, 'mask')
    assert.equal(d.locked, true)
  }
})

check('Gate 2: PARTIAL minimal disclosure for email domain and IFSC bank prefix', () => {
  const emailText = 'What is the email provider of ramesh@gmail.com?'
  const emailOut = mod.evaluateDecisions(emailText, [
    { start: 30, end: 46, value: 'ramesh@gmail.com', type: 'EMAIL', score: 0.96, source: 'gliner' }
  ], { predictFn: predict })
  assert.equal(emailOut[0].action, 'partial')
  assert.equal(emailOut[0].partialValue, 'gmail.com')

  const ifscText = 'Which bank is SBIN0001234?'
  const ifscOut = mod.evaluateDecisions(ifscText, [
    { start: 14, end: 25, value: 'SBIN0001234', type: 'IFSC', score: 0.95, source: 'gliner' }
  ], { predictFn: predict })
  assert.equal(ifscOut[0].action, 'partial')
  assert.equal(ifscOut[0].partialValue, 'SBIN')
})

check('Gate 2: branch lookup or restriction blocks PARTIAL and forces MASK', () => {
  const text = 'Which branch is SBIN0001234? Please hide my details.'
  const out = mod.evaluateDecisions(text, [
    { start: 16, end: 27, value: 'SBIN0001234', type: 'IFSC', score: 0.95, source: 'gliner' }
  ], { predictFn: predict })
  assert.equal(out[0].action, 'mask')
})

check('Gate 3: public weather in city -> KEEP; personal live in city -> MASK; mixed -> REVIEW', () => {
  const t1 = 'What is the weather in Hyderabad today?'
  const d1 = mod.evaluateDecisions(t1, [
    { start: 23, end: 32, value: 'Hyderabad', type: 'CITY', score: 0.94, source: 'gliner' }
  ], { predictFn: predict })
  assert.equal(d1[0].action, 'keep')

  const t2 = 'I live in Hyderabad near the metro.'
  const d2 = mod.evaluateDecisions(t2, [
    { start: 10, end: 19, value: 'Hyderabad', type: 'CITY', score: 0.94, source: 'gliner' }
  ], { predictFn: predict })
  assert.equal(d2[0].action, 'mask')

  const t3 = 'I live in Hyderabad, what is the weather today?'
  const d3 = mod.evaluateDecisions(t3, [
    { start: 10, end: 19, value: 'Hyderabad', type: 'CITY', score: 0.94, source: 'gliner' }
  ], { predictFn: predict })
  assert.equal(d3[0].action, 'review')
})

check('Gate 4: cross-document consistency prevents leaking masked value elsewhere', () => {
  const text = 'I live in Hyderabad. What is the weather in Hyderabad today?'
  const out = mod.evaluateDecisions(text, [
    { start: 10, end: 19, value: 'Hyderabad', type: 'CITY', score: 0.95, source: 'gliner' },
    { start: 44, end: 53, value: 'Hyderabad', type: 'CITY', score: 0.95, source: 'gliner' }
  ], { predictFn: predict })
  assert.equal(out[0].action, 'mask')
  assert.equal(out[1].action, 'mask')
})

check('verifyNoCriticalLeak catches leaked secrets and passes clean output', () => {
  const decisions = [
    { start: 0, end: 10, value: 'superkey99', type: 'SECRET', tier: 'CRITICAL', action: 'mask', riskScore: 1, utilityScore: 0, confidence: 1, reason: 'locked', locked: true, source: 'gliner' }
  ]
  assert.equal(mod.verifyNoCriticalLeak('use [secret1]', decisions).length, 0)
  assert.equal(mod.verifyNoCriticalLeak('use superkey99', decisions).length, 1)
})

check('spans prefers full name span over partial engine match and merges adjacent PERSON tokens', () => {
  const t1 = 'This is vamshi nayak'
  const m1 = mod.mergeAndDedupeSpans(t1, [
    { start: 8, end: 14, value: 'vamshi', type: 'PERSON', score: 0.9, source: 'engine' },
    { start: 8, end: 20, value: 'vamshi nayak', type: 'person', score: 0.72, source: 'gliner' }
  ])
  assert.equal(m1.length, 1)
  assert.equal(m1[0].value, 'vamshi nayak')

  const m2 = mod.mergeAndDedupeSpans(t1, [
    { start: 8, end: 14, value: 'vamshi', type: 'PERSON', score: 0.9, source: 'engine' },
    { start: 15, end: 20, value: 'nayak', type: 'person', score: 0.8, source: 'gliner' }
  ])
  assert.equal(m2.length, 1)
  assert.equal(m2[0].value, 'vamshi nayak')
})

check('Gate 2: PARTIAL minimal disclosure for DOB year and phone country code', () => {
  const dobText = 'What generation is someone with dob 14/05/1999?'
  const dobOut = mod.evaluateDecisions(dobText, [
    { start: 36, end: 46, value: '14/05/1999', type: 'DOB', score: 0.9, source: 'gliner' }
  ], { predictFn: predict })
  assert.equal(dobOut[0].action, 'partial')
  assert.equal(dobOut[0].partialValue, '1999')

  const phoneText = 'Which country code is +91 9876543210?'
  const phoneOut = mod.evaluateDecisions(phoneText, [
    { start: 22, end: 36, value: '+91 9876543210', type: 'PHONE', score: 0.92, source: 'gliner' }
  ], { predictFn: predict })
  assert.equal(phoneOut[0].action, 'partial')
  assert.equal(phoneOut[0].partialValue, '+91')
})

console.log(`\nAll ${passed} v2 checks passed!`)
