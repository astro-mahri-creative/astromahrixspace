// Preflight request service: receives clearance requests from people who are
// not yet in the space, and lets the pilot review them from the Cockpit.
//
// Identity is proven with AT Protocol service auth: the caller's own PDS signs
// a short-lived token naming this service and the method being called, and
// this service checks that signature against the caller's DID document.
// Nobody can send a request in someone else's name.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { IdResolver } from '@atproto/identity'
import { verifyJwt } from '@atproto/xrpc-server'

const PORT = Number(process.env.PORT ?? 3000)
const SERVICE_DID = process.env.SERVICE_DID ?? 'did:web:preflight.astromahri.space'
const PILOT_DID = process.env.PILOT_DID ?? ''
const DATA_FILE = process.env.DATA_FILE ?? '/data/requests.json'
const MAX_MESSAGE = 500
const MAX_PENDING = 500

export const NSID = {
  request: 'space.astromahri.preflight.requestClearance',
  list: 'space.astromahri.preflight.listRequests',
  resolve: 'space.astromahri.preflight.resolveRequest',
} as const

export type ClearanceRequest = {
  did: string
  message: string
  createdAt: string
  status: 'pending' | 'approved' | 'dismissed'
  resolvedAt?: string
}

// ---------- Storage (a small JSON file in a Docker volume) ----------

let requests: ClearanceRequest[] = []

async function load() {
  try {
    requests = JSON.parse(await readFile(DATA_FILE, 'utf8'))
  } catch {
    requests = []
  }
}

let saving: Promise<void> = Promise.resolve()
function save(): Promise<void> {
  // Writes one at a time, to a temporary file first, so a crash never leaves a half-written file.
  saving = saving.then(async () => {
    await mkdir(dirname(DATA_FILE), { recursive: true })
    const tmp = `${DATA_FILE}.tmp`
    await writeFile(tmp, JSON.stringify(requests, null, 2))
    await rename(tmp, DATA_FILE)
  })
  return saving
}

// ---------- Auth ----------

const idResolver = new IdResolver()

type Verifier = (token: string, lxm: string) => Promise<string>

// Returns the caller's DID if the token is valid for this service and method.
export function makeVerifier(
  getSigningKey: (did: string, forceRefresh: boolean) => Promise<string>,
): Verifier {
  const audiences = new Set([SERVICE_DID, `${SERVICE_DID}#preflight`])
  return async (token, lxm) => {
    const payload = await verifyJwt(token, null, lxm, (iss, forceRefresh) =>
      getSigningKey(iss.split('#')[0], forceRefresh),
    )
    if (!audiences.has(payload.aud)) throw new Error('Token was not issued for Preflight')
    return payload.iss.split('#')[0]
  }
}

let verify: Verifier = makeVerifier((did, forceRefresh) =>
  idResolver.did.resolveAtprotoKey(did, forceRefresh),
)

export function setVerifier(v: Verifier) {
  verify = v
}

// ---------- HTTP ----------

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 10_000) throw new HttpError(413, 'Request is too large')
  }
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    throw new HttpError(400, 'Body must be JSON')
  }
}

async function caller(req: IncomingMessage, lxm: string): Promise<string> {
  const header = req.headers.authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) throw new HttpError(401, 'Sign in to send a request')
  try {
    return await verify(token, lxm)
  } catch (err) {
    throw new HttpError(401, `Could not verify your identity: ${err instanceof Error ? err.message : err}`)
  }
}

async function requirePilot(req: IncomingMessage, lxm: string) {
  const did = await caller(req, lxm)
  if (!PILOT_DID || did !== PILOT_DID) throw new HttpError(403, 'Only the pilot can do that')
}

export async function handle(req: IncomingMessage, res: ServerResponse) {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')

    if (req.method === 'GET' && url.pathname === '/xrpc/_health') {
      return send(res, 200, { ok: true, pending: requests.filter((r) => r.status === 'pending').length })
    }

    // Someone who is not cleared asks for access, with an optional message.
    if (req.method === 'POST' && url.pathname === `/xrpc/${NSID.request}`) {
      const did = await caller(req, NSID.request)
      const body = await readJson(req)
      const message = String(body.message ?? '').trim().slice(0, MAX_MESSAGE)
      const existing = requests.find((r) => r.did === did)
      if (existing?.status === 'pending') {
        existing.message = message || existing.message
        existing.createdAt = new Date().toISOString()
        await save()
        return send(res, 200, { status: 'pending', alreadyPending: true })
      }
      if (requests.filter((r) => r.status === 'pending').length >= MAX_PENDING) {
        throw new HttpError(429, 'The request queue is full right now. Try again later.')
      }
      requests = requests.filter((r) => r.did !== did)
      requests.push({ did, message, createdAt: new Date().toISOString(), status: 'pending' })
      await save()
      return send(res, 201, { status: 'pending', alreadyPending: false })
    }

    // The pilot reviews pending requests.
    if (req.method === 'GET' && url.pathname === `/xrpc/${NSID.list}`) {
      await requirePilot(req, NSID.list)
      const pending = requests
        .filter((r) => r.status === 'pending')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      return send(res, 200, { requests: pending })
    }

    // The pilot marks a request approved (after clearing them) or dismissed.
    if (req.method === 'POST' && url.pathname === `/xrpc/${NSID.resolve}`) {
      await requirePilot(req, NSID.resolve)
      const body = await readJson(req)
      const did = String(body.did ?? '')
      const action = body.action === 'approve' ? 'approved' : body.action === 'dismiss' ? 'dismissed' : null
      if (!did || !action) throw new HttpError(400, 'Send a did and an action of approve or dismiss')
      const found = requests.find((r) => r.did === did)
      if (!found) throw new HttpError(404, 'No request from that account')
      found.status = action
      found.resolvedAt = new Date().toISOString()
      await save()
      return send(res, 200, { status: action })
    }

    send(res, 404, { error: 'Not found' })
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500
    if (status === 500) console.error(err)
    send(res, status, { error: err instanceof Error ? err.message : String(err) })
  }
}

export async function start(port = PORT) {
  await load()
  if (!PILOT_DID) console.warn('PILOT_DID is not set; the Cockpit will not be able to read requests.')
  const server = createServer(handle)
  await new Promise<void>((resolve) => server.listen(port, resolve))
  const address = server.address()
  const actual = typeof address === 'object' && address ? address.port : port
  console.log(`Preflight request service listening on ${actual} as ${SERVICE_DID}`)
  return server
}
