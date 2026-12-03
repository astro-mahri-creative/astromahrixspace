// Talking to the Preflight space: tracks, audio, and the airlock.

import { Client, currentDatetimeString, getBlobCidString } from '@atproto/lex'
import {
  MemberspacePolicyManager,
  SpaceClient,
  SpaceManager,
  listSpaces,
  memberspace,
} from '@atproto/lex-space'
import * as lex from '../../src/lexicons/space.js'
import { HANDLE_RESOLVER, PILOT_HANDLE, PILOT_PDS } from './config.js'

export const preflightType = lex.astromahri.preflight.main
export const track = lex.astromahri.preflight.track
export const comment = lex.astromahri.preflight.comment

export type Comment = {
  author: string
  rkey: string
  track: string
  trackVersion?: string
  positionMs: number
  text: string
  createdAt: string
}

type Did = `did:${string}:${string}`
type Mime = `${string}/${string}`
const SKEY = 'self'

export type Track = {
  rkey: string
  title: string
  version?: string
  notes?: string
  durationMs?: number
  createdAt: string
  audioCid: string
  audioType: string
  artworkCid?: string
  artworkType?: string
}

export async function resolveHandle(handle: string, service = HANDLE_RESOLVER): Promise<Did> {
  const clean = handle.trim().replace(/^@/, '')
  if (clean.startsWith('did:')) return clean as Did
  const res = await fetch(
    `${service}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(clean)}`,
  )
  if (!res.ok) throw new Error(`Could not find ${clean}. Check the handle and try again.`)
  return ((await res.json()) as { did: Did }).did
}

export async function handleFor(did: string): Promise<string> {
  try {
    const res = await fetch(
      `${HANDLE_RESOLVER}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`,
    )
    if (!res.ok) return did
    return ((await res.json()) as { handle?: string }).handle ?? did
  } catch {
    return did
  }
}

export function pilotDid(): Promise<Did> {
  return resolveHandle(PILOT_HANDLE, PILOT_PDS)
}

export class Preflight {
  readonly client: Client
  readonly space: SpaceClient<typeof preflightType>
  readonly pilot: Did

  private constructor(client: Client, space: SpaceClient<typeof preflightType>, pilot: Did) {
    this.client = client
    this.space = space
    this.pilot = pilot
  }

  // Opens the pilot's Preflight space. The pilot creates it on first sign-in.
  static async open(client: Client, pilot: Did, isPilot: boolean): Promise<Preflight> {
    if (isPilot) {
      const { spaces } = await client.call(listSpaces, {
        spaceType: preflightType.$spaceType,
        spaceDid: pilot,
      })
      if (!spaces.some((s) => s.space.endsWith(`/${SKEY}`))) {
        const created = await SpaceClient.createSpace(client.agent, preflightType, {
          skey: SKEY,
          policy: memberspace.policy.$build({}),
        })
        return new Preflight(client, created, pilot)
      }
    }
    const space = SpaceClient.openSpace(
      preflightType,
      { authority: pilot, skey: SKEY } as never,
      { agent: client.agent },
    )
    return new Preflight(client, space, pilot)
  }

  // Only tracks in the pilot's own repo count as tracks.
  async tracks(): Promise<Track[]> {
    const { records } = await this.space.list(track.$type, { repo: this.pilot, limit: 100 })
    return records
      .filter((r) => r.valid)
      .map(({ rkey, value }) => ({
        rkey,
        title: value.title,
        version: value.version,
        notes: value.notes,
        durationMs: value.durationMs,
        createdAt: value.createdAt,
        audioCid: getBlobCidString(value.audio),
        audioType: value.audio.mimeType,
        artworkCid: value.artwork ? getBlobCidString(value.artwork) : undefined,
        artworkType: value.artwork?.mimeType,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  // Fetches a file from the space and turns it into a URL the page can play or show.
  async blobUrl(cid: string, type: string): Promise<string> {
    const res = await this.space.getBlob({ repo: this.pilot, cid } as never)
    const bytes = res.body as unknown as Uint8Array
    return URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  }

  async addTrack(input: {
    title: string
    version?: string
    notes?: string
    durationMs?: number
    audio: File
    artwork?: File
  }): Promise<void> {
    const audioUpload = await this.client.uploadBlob(
      new Uint8Array(await input.audio.arrayBuffer()),
      { encoding: input.audio.type as Mime },
    )
    let artwork
    if (input.artwork) {
      const artUpload = await this.client.uploadBlob(
        new Uint8Array(await input.artwork.arrayBuffer()),
        { encoding: input.artwork.type as Mime },
      )
      artwork = artUpload.body.blob
    }
    await this.space.create(
      track.$build({
        title: input.title,
        ...(input.version ? { version: input.version } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
        audio: audioUpload.body.blob,
        ...(artwork ? { artwork } : {}),
        ...(input.durationMs ? { durationMs: Math.round(input.durationMs) } : {}),
        createdAt: currentDatetimeString(),
      }),
    )
  }

  // Gathers comments from every member's repo in the space. Each comment stays
  // stored with whoever wrote it; this only reads them into one view.
  async comments(): Promise<Comment[]> {
    const found: Comment[] = []
    for await (const item of this.space.allRecords()) {
      if (!item.valid || item.collection !== comment.$type) continue
      const value = item.record as {
        track: string
        trackVersion?: string
        positionMs: number
        text: string
        createdAt: string
      }
      found.push({
        author: item.repo,
        rkey: item.rkey,
        track: value.track,
        trackVersion: value.trackVersion,
        positionMs: value.positionMs,
        text: value.text,
        createdAt: value.createdAt,
      })
    }
    return found.sort((a, b) => a.positionMs - b.positionMs)
  }

  // Writes a comment into the viewer's own repo, inside the space.
  async addComment(input: {
    track: string
    trackVersion?: string
    positionMs: number
    text: string
  }): Promise<void> {
    await this.space.create(
      comment.$build({
        track: input.track,
        ...(input.trackVersion ? { trackVersion: input.trackVersion } : {}),
        positionMs: Math.max(0, Math.round(input.positionMs)),
        text: input.text,
        createdAt: currentDatetimeString(),
      }),
    )
  }

  async deleteComment(rkey: string): Promise<void> {
    await this.space.delete(comment.$type, { rkey })
  }

  get viewer(): string {
    return this.client.did as string
  }

  async deleteTrack(rkey: string): Promise<void> {
    await this.space.delete(track.$type, { rkey })
  }

  private airlock() {
    return SpaceManager.open(this.client.agent, this.space.uri, {
      policies: [MemberspacePolicyManager],
    })
  }

  async members(): Promise<{ did: string; read: boolean; write: boolean }[]> {
    const manager = await this.airlock()
    const list = []
    for await (const member of manager.members()) list.push(member)
    return list
  }

  async clear(handleOrDid: string): Promise<Did> {
    const did = await resolveHandle(handleOrDid)
    const manager = await this.airlock()
    await manager.putMembers([{ did, read: true, write: true }])
    return did
  }

  async cycleOut(did: string): Promise<void> {
    const manager = await this.airlock()
    await manager.removeMembers([did as Did])
  }
}
