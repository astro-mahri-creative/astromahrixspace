// Run with: npm test
// Signs real service-auth tokens with throwaway keys and checks that the
// request service accepts valid ones and rejects forged or misdirected ones.

import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Secp256k1Keypair } from '@atproto/crypto'
import { createServiceJwt } from '@atproto/xrpc-server'

const PILOT = 'did:plc:pilotpilotpilotpilotpilo'
const LISTENER = 'did:plc:listenerlistenerlistener'
const SERVICE = 'did:web:preflight.example'

process.env.PILOT_DID = PILOT
process.env.SERVICE_DID = SERVICE
process.env.DATA_FILE = join(await mkdtemp(join(tmpdir(), 'preflight-')), 'requests.json')

const { start, setVerifier, makeVerifier, NSID } = await import('../src/server.js')

const keys = {
  [PILOT]: await Secp256k1Keypair.create(),
  [LISTENER]: await Secp256k1Keypair.create(),
}
const impostor = await Secp256k1Keypair.create()

setVerifier(
  makeVerifier(async (did) => {
    const key = keys[did as keyof typeof keys]
    if (!key) throw new Error(`unknown did ${did}`)
    return key.did()
  }),
)

const server = await start(0)
const port = (server.address() as { port: number }).port
const base = `http://127.0.0.1:${port}/xrpc`

const token = (iss: string, lxm: string, opts: { aud?: string; keypair?: Secp256k1Keypair } = {}) =>
  createServiceJwt({
    iss,
    aud: opts.aud ?? SERVICE,
    lxm,
    keypair: opts.keypair ?? keys[iss as keyof typeof keys],
  })

async function call(method: string, nsid: string, jwt?: string, body?: unknown) {
  const res = await fetch(`${base}/${nsid}`, {
    method,
    headers: {
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, body: (await res.json()) as Record<string, any> }
}

let passed = 0
async function check(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`ok  ${name}`)
}

try {
  await check('rejects a request with no token', async () => {
    const r = await call('POST', NSID.request, undefined, { message: 'hi' })
    assert.equal(r.status, 401)
  })

  await check('rejects a token signed by the wrong key (forged identity)', async () => {
    const r = await call('POST', NSID.request, await token(LISTENER, NSID.request, { keypair: impostor }), {
      message: 'let me in',
    })
    assert.equal(r.status, 401)
  })

  await check('rejects a token issued for another service', async () => {
    const r = await call('POST', NSID.request, await token(LISTENER, NSID.request, { aud: 'did:web:other.example' }), {})
    assert.equal(r.status, 401)
  })

  await check('rejects a token issued for a different method', async () => {
    const r = await call('POST', NSID.request, await token(LISTENER, NSID.list), {})
    assert.equal(r.status, 401)
  })

  await check('accepts a valid clearance request with a message', async () => {
    const r = await call('POST', NSID.request, await token(LISTENER, NSID.request), {
      message: 'I make beats too, would love to hear Madness',
    })
    assert.equal(r.status, 201)
    assert.equal(r.body.alreadyPending, false)
  })

  await check('a repeat request updates the pending one instead of duplicating', async () => {
    const r = await call('POST', NSID.request, await token(LISTENER, NSID.request), { message: 'updated note' })
    assert.equal(r.status, 200)
    assert.equal(r.body.alreadyPending, true)
  })

  await check('a listener cannot read the request list', async () => {
    const r = await call('GET', NSID.list, await token(LISTENER, NSID.list))
    assert.equal(r.status, 403)
  })

  await check('the pilot sees the pending request with its latest message', async () => {
    const r = await call('GET', NSID.list, await token(PILOT, NSID.list))
    assert.equal(r.status, 200)
    assert.equal(r.body.requests.length, 1)
    assert.equal(r.body.requests[0].did, LISTENER)
    assert.equal(r.body.requests[0].message, 'updated note')
  })

  await check('a listener cannot resolve requests', async () => {
    const r = await call('POST', NSID.resolve, await token(LISTENER, NSID.resolve), { did: LISTENER, action: 'approve' })
    assert.equal(r.status, 403)
  })

  await check('the pilot can approve a request, which removes it from the list', async () => {
    const r = await call('POST', NSID.resolve, await token(PILOT, NSID.resolve), { did: LISTENER, action: 'approve' })
    assert.equal(r.status, 200)
    const list = await call('GET', NSID.list, await token(PILOT, NSID.list))
    assert.equal(list.body.requests.length, 0)
  })

  await check('after a request is resolved, the same person can ask again', async () => {
    const r = await call('POST', NSID.request, await token(LISTENER, NSID.request), { message: 'again' })
    assert.equal(r.status, 201)
  })

  console.log(`\n${passed} checks passed`)
} finally {
  server.close()
}
