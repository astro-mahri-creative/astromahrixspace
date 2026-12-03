// Uploads an audio file and adds it to Preflight as a track.
//
// Usage:
//   npx tsx src/add-track.ts <audio file> "<title>" ["<version>"] ["<notes>"]
//
// Example:
//   npx tsx src/add-track.ts ./audio/madness.mp3 "Madness" "mix 3" "Is the hook too long?"

import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { currentDatetimeString } from '@atproto/lex'
import { login, openPreflight, track } from './session.js'

const AUDIO_TYPES: Record<string, `${string}/${string}`> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
}

async function main() {
  const [filePath, title, version, notes] = process.argv.slice(2)
  if (!filePath || !title) {
    console.error('Usage: npx tsx src/add-track.ts <audio file> "<title>" ["<version>"] ["<notes>"]')
    process.exit(1)
  }

  const encoding = AUDIO_TYPES[extname(filePath).toLowerCase()]
  if (!encoding) {
    console.error(`Unsupported file type. Use one of: ${Object.keys(AUDIO_TYPES).join(', ')}`)
    process.exit(1)
  }

  const data = await readFile(filePath)
  const sizeMb = (data.byteLength / 1_000_000).toFixed(1)
  if (data.byteLength > 100_000_000) {
    console.error(`File is ${sizeMb} MB. The PDS limit is 100 MB, so export an MP3 or M4A instead.`)
    process.exit(1)
  }

  const client = await login()
  const preflight = await openPreflight(client)

  console.log(`Uploading ${title} (${sizeMb} MB) to my PDS...`)
  const upload = await client.uploadBlob(new Uint8Array(data), { encoding })

  const { uri } = await preflight.create(
    track.$build({
      title,
      ...(version ? { version } : {}),
      ...(notes ? { notes } : {}),
      audio: upload.body.blob,
      createdAt: currentDatetimeString(),
    }),
  )

  console.log(`Added "${title}" to Preflight.`)
  console.log(uri)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
