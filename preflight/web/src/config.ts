// Everything specific to my setup lives here.
// If you change a scope here, change web/public/oauth-client-metadata.json to match:
// its "scope" must list every permission either sign-in asks for.

export const ORIGIN = 'https://preflight.astromahri.space'
export const CLIENT_ID = `${ORIGIN}/oauth-client-metadata.json`

// The pilot: the account that owns the Preflight space.
export const PILOT_HANDLE = 'astromahri.space'
export const PILOT_PDS = 'https://pds.astromahri.space'

// Used to look up other people's handles.
export const HANDLE_RESOLVER = 'https://public.api.bsky.app'

// The request service that collects clearance requests (runs next to the app).
export const SERVICE_DID = 'did:web:preflight.astromahri.space'
export const RPC = {
  requestClearance: 'space.astromahri.preflight.requestClearance',
  listRequests: 'space.astromahri.preflight.listRequests',
  resolveRequest: 'space.astromahri.preflight.resolveRequest',
} as const

const NS = 'space.astromahri.preflight'

// The pilot can create and manage the space, upload audio and art, add tracks,
// comment, +1, and read and resolve clearance requests.
export const PILOT_SCOPE = [
  'atproto',
  'blob:audio/*',
  'blob:image/*',
  `space:${NS}?authority=self&manage=create&manage=update&collection=${NS}.track&collection=${NS}.comment&collection=${NS}.plusOne`,
  `rpc:${RPC.listRequests}?aud=*`,
  `rpc:${RPC.resolveRequest}?aud=*`,
].join(' ')

// Listeners can read spaces they belong to, write comments and +1s into their
// own repo, and ask for clearance if they are not in yet.
export const LISTENER_SCOPE = [
  'atproto',
  `space:${NS}?authority=*&collection=${NS}.comment&collection=${NS}.plusOne`,
  `rpc:${RPC.requestClearance}?aud=*`,
].join(' ')
