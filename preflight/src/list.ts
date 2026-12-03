// Lists the tracks in Preflight and my own comments on them.
//
// Usage:
//   npx tsx src/list.ts

import { login, openPreflight, track, comment } from './session.js'

function formatPosition(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = String(totalSeconds % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
}

async function main() {
  const client = await login()
  const preflight = await openPreflight(client)
  console.log(`Space: ${preflight.uri}\n`)

  const { records: tracks } = await preflight.list(track.$type, { limit: 100 })
  if (tracks.length === 0) {
    console.log('No tracks yet. Add one with src/add-track.ts.')
  }
  for (const { rkey, valid, value } of tracks) {
    if (!valid) continue
    const version = value.version ? ` (${value.version})` : ''
    console.log(`TRACK  ${value.title}${version}  [${rkey}]`)
  }

  const { records: comments } = await preflight.list(comment.$type, { limit: 100 })
  for (const { valid, value } of comments) {
    if (!valid) continue
    console.log(`  ${formatPosition(value.positionMs)}  ${value.text}  (on ${value.track})`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
