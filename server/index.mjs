import dns from 'node:dns'
import http from 'node:http'
import { MongoClient } from 'mongodb'

const PORT = Number(process.env.PORT || 8787)
const MONGODB_URI = process.env.MONGODB_URI || ''
const DB_NAME = process.env.DB_NAME || 'privacy_fortress'
const TTL_MS = Math.max(1, Number(process.env.SESSION_TTL_MINUTES || 30)) * 60 * 1000
const ALLOWED_AI = new Set(['chatgpt', 'claude', 'gemini', 'perplexity', 'copilot'])
const MAX_STREAMS_PER_KEY = 16
const STREAM_PING_MS = 25000
const VAULT_PROJECTION = { _id: 0, scope: 1, sessionHash: 1, salt: 1, iv: 1, ciphertext: 1, rev: 1, updatedAt: 1, expiresAt: 1 }

if (!MONGODB_URI) {
  console.error('Missing MONGODB_URI in server/.env')
  process.exit(1)
}

const client = new MongoClient(MONGODB_URI, {
  serverSelectionTimeoutMS: 8000,
  maxPoolSize: 10
})

let db
const indexed = new Set()
const streams = new Map() // key: userId:accountHash:ai -> Set<{ res, clientId }>

function colName(ai) {
  return 'pf_' + ai
}

function streamKey(userId, accountHash, ai) {
  return `${userId}:${accountHash}:${ai}`
}

function broadcast(ai, userId, accountHash, payload, excludeClientId = '') {
  const key = streamKey(userId, accountHash, ai)
  const subs = streams.get(key)
  if (!subs?.size) return 0
  const frame = `data: ${JSON.stringify(payload)}\n\n`
  let sent = 0
  for (const sub of [...subs]) {
    if (excludeClientId && sub.clientId === excludeClientId) continue
    try {
      sub.res.write(frame)
      sent++
    } catch {
      subs.delete(sub)
    }
  }
  if (!subs.size) streams.delete(key)
  return sent
}

const pingTimer = setInterval(() => {
  for (const [key, subs] of [...streams.entries()]) {
    for (const sub of [...subs]) {
      try {
        sub.res.write(': ping\n\n')
      } catch {
        subs.delete(sub)
      }
    }
    if (!subs.size) streams.delete(key)
  }
}, STREAM_PING_MS)
pingTimer.unref?.()

async function getCollection(ai) {
  const name = colName(ai)
  const col = db.collection(name)
  if (!indexed.has(name)) {
    // Compound unique index: User -> Account -> Scope (global|session) -> SessionHash
    await col.createIndex(
      { userId: 1, accountHash: 1, scope: 1, sessionHash: 1 },
      { unique: true, name: 'vault_key_unique' }
    )
    // Sliding TTL index: MongoDB auto-deletes session docs once expiresAt is reached
    await col.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'session_ttl' }
    )
    indexed.add(name)
  }
  return col
}

function send(res, status, data) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization'
  })
  res.end(JSON.stringify(data))
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 2_000_000) throw new Error('Payload too large')
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function validId(s, min = 1, max = 128) {
  return typeof s === 'string' && s.length >= min && s.length <= max && /^[\w.:-]+$/.test(s)
}

function validateBase(body) {
  const { userId, ai, accountHash } = body
  if (!validId(userId, 2, 128)) return 'Invalid userId'
  if (ai !== undefined && !ALLOWED_AI.has(ai)) return 'Unsupported AI platform'
  if (!validId(accountHash, 2, 128)) return 'Invalid accountHash'
  return null
}

function nonNegInt(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0
}

function logSync(msg) {
  console.log(`[${new Date().toISOString()}] [SYNC] ${msg}`)
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {})
  const url = new URL(req.url || '/', `http://localhost:${PORT}`)

  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      await db.command({ ping: 1 })
      logSync('HEALTH ok')
      return send(res, 200, { ok: true, db: DB_NAME, ttlMinutes: TTL_MS / 60000 })
    }

    if (req.method === 'GET' && url.pathname === '/stats') {
      const t0 = Date.now()
      await db.command({ ping: 1 })
      const dbPingMs = Date.now() - t0
      let activeStreams = 0
      for (const subs of streams.values()) activeStreams += subs.size
      return send(res, 200, {
        ok: true,
        uptimeSec: Math.round(process.uptime()),
        activeStreams,
        streamKeys: streams.size,
        collections: [...indexed],
        dbPingMs
      })
    }

    // Real-time zero-PII SSE stream per (userId, accountHash, ai)
    if (req.method === 'GET' && url.pathname === '/vault/stream') {
      const userId = url.searchParams.get('userId') || ''
      const accountHash = url.searchParams.get('accountHash') || ''
      const ai = url.searchParams.get('ai') || ''
      const clientId = (url.searchParams.get('clientId') || '').slice(0, 64)
      if (!validId(userId, 2, 128) || !validId(accountHash, 2, 128) || !ALLOWED_AI.has(ai)) {
        return send(res, 400, { error: 'Invalid stream parameters' })
      }
      const key = streamKey(userId, accountHash, ai)
      let subs = streams.get(key)
      if (!subs) {
        subs = new Set()
        streams.set(key, subs)
      }
      if (subs.size >= MAX_STREAMS_PER_KEY) {
        return send(res, 429, { error: 'Too many active streams' })
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'connection': 'keep-alive',
        'x-accel-buffering': 'no',
        'access-control-allow-origin': '*'
      })
      res.flushHeaders?.()
      res.write(': connected\n\n')
      const sub = { res, clientId }
      subs.add(sub)
      logSync(`STREAM + ${colName(ai)} subs=${subs.size}`)
      const cleanup = () => {
        subs.delete(sub)
        if (!subs.size) streams.delete(key)
      }
      req.on('close', cleanup)
      res.on('close', cleanup)
      return
    }

    if (req.method !== 'POST') {
      logSync(`404 ${req.method} ${url.pathname}`)
      return send(res, 404, { error: 'Not found' })
    }
    const body = await readJson(req)
    const err = validateBase(body)
    if (err) {
      logSync(`400 ${url.pathname} ${err}`)
      return send(res, 400, { error: err })
    }

    const { userId, ai, accountHash, scope, sessionHash, salt, iv, ciphertext } = body
    const clientId = typeof body.clientId === 'string' ? body.clientId.slice(0, 64) : ''

    // Delete ALL vault docs for this account across every AI collection
    if (url.pathname === '/vault/delete-account') {
      let total = 0
      for (const name of ALLOWED_AI) {
        const del = await db.collection(colName(name)).deleteMany({ userId, accountHash })
        total += del.deletedCount || 0
        broadcast(name, userId, accountHash, { type: 'wipe', ai: name, sessionHash: null }, clientId)
      }
      logSync(`DELETE_ACCOUNT total=${total}`)
      return send(res, 200, { ok: true, deletedCount: total })
    }

    // List only the AI platforms that actually have vault docs for this account (zero PII)
    if (url.pathname === '/vault/ais') {
      const used = []
      for (const name of ALLOWED_AI) {
        const col = db.collection(colName(name))
        const count = await col.countDocuments({ userId, accountHash })
        if (count > 0) used.push({ ai: name, docs: count })
      }
      logSync(`AIS count=${used.length}`)
      return send(res, 200, { ok: true, used })
    }

    if (!ALLOWED_AI.has(ai)) return send(res, 400, { error: 'Unsupported AI platform' })
    const col = await getCollection(ai)

    // Store encrypted blob (zero server-side decryption!) with optional optimistic rev check
    if (url.pathname === '/vault/put') {
      if (scope !== 'session' && scope !== 'global') {
        return send(res, 400, { error: 'scope must be session or global' })
      }
      if (scope === 'session' && !validId(sessionHash, 2, 128)) {
        return send(res, 400, { error: 'sessionHash required for session scope' })
      }
      if (typeof iv !== 'string' || typeof ciphertext !== 'string' || !iv || !ciphertext) {
        return send(res, 400, { error: 'Encrypted iv and ciphertext are required' })
      }
      const hasBaseRev = body.baseRev !== undefined && body.baseRev !== null
      if (hasBaseRev && !nonNegInt(body.baseRev)) {
        return send(res, 400, { error: 'baseRev must be a non-negative integer' })
      }

      const now = new Date()
      const filter = {
        userId,
        accountHash,
        scope,
        sessionHash: scope === 'session' ? sessionHash : null
      }
      const update = {
        $set: {
          iv,
          ciphertext,
          salt: typeof salt === 'string' ? salt : null,
          updatedAt: now,
          ...(scope === 'session' ? { expiresAt: new Date(now.getTime() + TTL_MS) } : { expiresAt: null })
        },
        $inc: { rev: 1 },
        $setOnInsert: { createdAt: now }
      }

      let result = null
      try {
        if (hasBaseRev && body.baseRev === 0) {
          result = await col.findOneAndUpdate(
            { ...filter, rev: { $exists: false } },
            update,
            { upsert: true, returnDocument: 'after', projection: { rev: 1, updatedAt: 1, expiresAt: 1 } }
          )
        } else if (hasBaseRev && body.baseRev > 0) {
          result = await col.findOneAndUpdate(
            { ...filter, rev: body.baseRev },
            update,
            { upsert: false, returnDocument: 'after', projection: { rev: 1, updatedAt: 1, expiresAt: 1 } }
          )
          if (!result) {
            const existing = await col.findOne(filter, { projection: VAULT_PROJECTION })
            if (existing) {
              logSync(`409 ${colName(ai)} scope=${scope} base=${body.baseRev} cur=${existing.rev}`)
              return send(res, 409, { ok: false, conflict: true, current: existing })
            }
            // Doc expired (TTL) or deleted — re-create cleanly
            result = await col.findOneAndUpdate(
              filter,
              update,
              { upsert: true, returnDocument: 'after', projection: { rev: 1, updatedAt: 1, expiresAt: 1 } }
            )
          }
        } else {
          result = await col.findOneAndUpdate(
            filter,
            update,
            { upsert: true, returnDocument: 'after', projection: { rev: 1, updatedAt: 1, expiresAt: 1 } }
          )
        }
      } catch (e) {
        if (e?.code === 11000) {
          const existing = await col.findOne(filter, { projection: VAULT_PROJECTION })
          if (existing) {
            logSync(`409 ${colName(ai)} scope=${scope} race cur=${existing.rev}`)
            return send(res, 409, { ok: false, conflict: true, current: existing })
          }
        }
        throw e
      }

      const rev = result?.rev ?? 1
      const sent = broadcast(
        ai,
        userId,
        accountHash,
        { type: 'put', ai, scope, sessionHash: filter.sessionHash, rev, updatedAt: result?.updatedAt || now },
        clientId
      )
      logSync(`PUT ${colName(ai)} scope=${scope} rev=${rev}${sent ? ` push=${sent}` : ''}`)
      return send(res, 200, { ok: true, collection: colName(ai), ...result })
    }

    // Lightweight sidebar index (metadata only — no ciphertext sent!)
    if (url.pathname === '/vault/index') {
      const gMeta = await col.findOne(
        { userId, accountHash, scope: 'global', sessionHash: null },
        { projection: { _id: 0, rev: 1, updatedAt: 1 } }
      )
      const sMeta = await col.find(
        { userId, accountHash, scope: 'session' },
        { projection: { _id: 0, sessionHash: 1, rev: 1, updatedAt: 1, expiresAt: 1 } }
      ).sort({ updatedAt: -1 }).limit(100).toArray()
      logSync(`INDEX ${colName(ai)} global=${gMeta ? 1 : 0} sessions=${sMeta.length}`)
      return send(res, 200, {
        ok: true,
        hasGlobal: !!gMeta,
        globalRev: gMeta?.rev || 0,
        globalUpdatedAt: gMeta?.updatedAt || null,
        sessions: sMeta
      })
    }

    // Fetch a single encrypted vault item on demand (global OR one sessionHash)
    if (url.pathname === '/vault/get-one') {
      if (scope !== 'global' && scope !== 'session') {
        return send(res, 400, { error: 'scope must be global or session' })
      }
      if (scope === 'session' && !validId(sessionHash, 2, 128)) {
        return send(res, 400, { error: 'sessionHash required' })
      }
      const doc = await col.findOne(
        { userId, accountHash, scope, sessionHash: scope === 'session' ? sessionHash : null },
        { projection: VAULT_PROJECTION }
      )
      logSync(`GET_ONE ${colName(ai)} scope=${scope} found=${doc ? 1 : 0}`)
      return send(res, 200, { ok: true, doc: doc || null })
    }

    // List encrypted global + all session vaults for this AI + account (decrypted ONLY in browser RAM)
    if (url.pathname === '/vault/list') {
      const gDoc = await col.findOne(
        { userId, accountHash, scope: 'global', sessionHash: null },
        { projection: VAULT_PROJECTION }
      )
      const sessions = await col.find(
        { userId, accountHash, scope: 'session' },
        { projection: VAULT_PROJECTION }
      ).sort({ updatedAt: -1 }).limit(100).toArray()
      logSync(`LIST ${colName(ai)} global=${gDoc ? 1 : 0} sessions=${sessions.length}`)
      return send(res, 200, { ok: true, global: gDoc || null, sessions })
    }

    // Fetch encrypted session + global blobs (decrypted ONLY in user's browser RAM)
    if (url.pathname === '/vault/get') {
      const queries = [{ userId, accountHash, scope: 'global', sessionHash: null }]
      if (validId(sessionHash, 2, 128)) {
        queries.push({ userId, accountHash, scope: 'session', sessionHash })
      }
      const docs = await col.find(
        { $or: queries },
        { projection: VAULT_PROJECTION }
      ).toArray()
      const gDoc = docs.find(d => d.scope === 'global') || null
      const sDoc = docs.find(d => d.scope === 'session') || null
      const gRev = nonNegInt(body.globalRev) ? body.globalRev : 0
      const sRev = nonNegInt(body.sessionRev) ? body.sessionRev : 0
      const gUnchanged = !!gDoc && gRev > 0 && gDoc.rev === gRev
      const sUnchanged = !sDoc || (sRev > 0 && sDoc.rev === sRev)
      if (gUnchanged && sUnchanged && (gDoc || !body.sessionHash)) {
        return send(res, 200, { ok: true, unchanged: true })
      }
      logSync(`GET ${colName(ai)} found=${docs.length}`)
      return send(res, 200, {
        ok: true,
        global: gUnchanged ? null : gDoc,
        session: sUnchanged ? null : sDoc,
        globalUnchanged: gUnchanged,
        sessionUnchanged: sUnchanged
      })
    }

    // Delete a single session vault, global vault, or wipe all vaults for this AI + account
    if (url.pathname === '/vault/delete') {
      if (body.wipeAll === true) {
        const del = await col.deleteMany({ userId, accountHash })
        const sent = broadcast(ai, userId, accountHash, { type: 'wipe', ai, sessionHash: null }, clientId)
        logSync(`WIPE ${colName(ai)} deleted=${del.deletedCount}${sent ? ` push=${sent}` : ''}`)
        return send(res, 200, { ok: true, deletedCount: del.deletedCount })
      }
      if (body.scope === 'global') {
        const del = await col.deleteOne({ userId, accountHash, scope: 'global', sessionHash: null })
        const sent = broadcast(ai, userId, accountHash, { type: 'delete', ai, scope: 'global', sessionHash: null }, clientId)
        logSync(`DEL ${colName(ai)} scope=global deleted=${del.deletedCount}${sent ? ` push=${sent}` : ''}`)
        return send(res, 200, { ok: true, deletedCount: del.deletedCount })
      }
      if (!validId(sessionHash, 2, 128)) {
        return send(res, 400, { error: 'sessionHash required' })
      }
      const del = await col.deleteOne({ userId, accountHash, scope: 'session', sessionHash })
      const sent = broadcast(ai, userId, accountHash, { type: 'delete', ai, sessionHash }, clientId)
      logSync(`DEL ${colName(ai)} scope=session deleted=${del.deletedCount}${sent ? ` push=${sent}` : ''}`)
      return send(res, 200, { ok: true, deletedCount: del.deletedCount })
    }

    return send(res, 404, { error: 'Not found' })
  } catch (e) {
    console.error('Vault API error:', e.message)
    return send(res, e.message === 'Payload too large' ? 413 : 500, { error: e.message === 'Payload too large' ? 'Payload too large' : 'Internal server error' })
  }
})

async function shutdown(sig) {
  logSync(`SHUTDOWN ${sig}`)
  clearInterval(pingTimer)
  for (const subs of streams.values()) {
    for (const sub of subs) {
      try { sub.res.end() } catch {}
    }
  }
  streams.clear()
  server.close()
  try { await client.close() } catch {}
  process.exit(0)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

async function start() {
  try {
    await client.connect()
  } catch (err) {
    if (err?.code === 'ECONNREFUSED' && String(err?.syscall || '').includes('querySrv')) {
      dns.setServers(['8.8.8.8', '1.1.1.1'])
      await client.connect()
    } else {
      throw err
    }
  }
  db = client.db(DB_NAME)
  await db.command({ ping: 1 })
  server.listen(PORT, () => {
    console.log(`Privacy Fortress sync API listening on http://localhost:${PORT} (DB: ${DB_NAME}, TTL: ${TTL_MS / 60000}m)`)
  })
}

start().catch(err => {
  console.error('Failed to connect to MongoDB Atlas:', err.message)
  process.exit(1)
})
