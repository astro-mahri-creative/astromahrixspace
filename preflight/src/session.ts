import { Client } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import { SpaceClient, listSpaces, memberspace } from '@atproto/lex-space'
import * as dotenv from 'dotenv'
import * as lex from './lexicons/space.js'

dotenv.config()

export const preflightType = lex.astromahri.preflight.main
export const track = lex.astromahri.preflight.track
export const comment = lex.astromahri.preflight.comment

// Preflight's space type uses key "literal:self": one Preflight per account.
const SKEY = 'self'

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`)
  }
  return value
}

// Logs in with my full account password. App passwords cannot access spaces.
// The browser app will use OAuth instead; these scripts are for setup only.
export async function login(): Promise<Client> {
  const session = await PasswordSession.login({
    service: requireEnv('PDS_URL'),
    identifier: requireEnv('HANDLE'),
    password: requireEnv('PASSWORD'),
  })
  return new Client(session)
}

// Opens my Preflight space, creating it as a memberspace the first time.
export async function openPreflight(client: Client) {
  const { spaces } = await client.call(listSpaces, {
    spaceType: preflightType.$spaceType,
    spaceDid: client.did,
  })

  if (!spaces.some((s) => s.space.endsWith(`/${SKEY}`))) {
    console.log('Creating the Preflight space (memberspace)...')
    return SpaceClient.createSpace(client.agent, preflightType, {
      skey: SKEY,
      policy: memberspace.policy.$build({}),
    })
  }

  return SpaceClient.openSpace(
    preflightType,
    { authority: client.assertDid, skey: SKEY },
    { agent: client.agent },
  )
}
