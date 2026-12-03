// The airlock: clears people into Preflight, cycles them out, and lists who is in.
//
// Usage:
//   npx tsx src/airlock.ts list
//   npx tsx src/airlock.ts clear <handle or DID>
//   npx tsx src/airlock.ts cycle-out <handle or DID>

import { MemberspacePolicyManager, SpaceManager } from '@atproto/lex-space'
import { login, openPreflight } from './session.js'

type Did = `did:${string}:${string}`

// Resolves a handle to a DID using the public AppView. DIDs pass through.
async function toDid(handleOrDid: string): Promise<Did> {
  if (handleOrDid.startsWith('did:')) return handleOrDid as Did
  const handle = handleOrDid.replace(/^@/, '')
  const res = await fetch(
    `https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`,
  )
  if (!res.ok) throw new Error(`Could not resolve ${handle}`)
  const { did } = (await res.json()) as { did: Did }
  return did
}

async function main() {
  const [command, who] = process.argv.slice(2)
  const client = await login()
  const preflight = await openPreflight(client)
  const members = await SpaceManager.open(client.agent, preflight.uri, {
    policies: [MemberspacePolicyManager],
  })

  switch (command) {
    case 'clear': {
      if (!who) throw new Error('Usage: airlock.ts clear <handle or DID>')
      const did = await toDid(who)
      await members.putMembers([{ did, read: true, write: true }])
      console.log(`Cleared ${who} (${did}) through the airlock.`)
      break
    }
    case 'cycle-out': {
      if (!who) throw new Error('Usage: airlock.ts cycle-out <handle or DID>')
      const did = await toDid(who)
      await members.removeMembers([did])
      console.log(`Cycled ${who} (${did}) out of the airlock.`)
      break
    }
    case 'list':
    case undefined:
      break
    default:
      throw new Error(`Unknown command "${command}". Use list, clear, or cycle-out.`)
  }

  console.log('\nCurrently cleared:')
  let count = 0
  for await (const member of members.members()) {
    count++
    const access = [member.read && 'read', member.write && 'write'].filter(Boolean).join(' + ')
    console.log(`  ${member.did}  (${access})`)
  }
  if (count === 0) console.log('  nobody yet')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
