// Everything specific to my setup lives here.

export const ORIGIN = 'https://preflight.astromahri.space'
export const CLIENT_ID = `${ORIGIN}/oauth-client-metadata.json`

// The pilot: the account that owns the Preflight space.
export const PILOT_HANDLE = 'astromahri.space'
export const PILOT_PDS = 'https://pds.astromahri.space'

// Used to look up other people's handles.
export const HANDLE_RESOLVER = 'https://public.api.bsky.app'

const COLLECTIONS =
  'collection=space.astromahri.preflight.track&collection=space.astromahri.preflight.comment'

// The pilot can create and manage the space, upload audio and art, and add tracks.
export const PILOT_SCOPE = [
  'atproto',
  'blob:audio/*',
  'blob:image/*',
  `space:space.astromahri.preflight?authority=self&manage=create&manage=update&${COLLECTIONS}`,
].join(' ')

// Listeners can read spaces they belong to and write comments into their own repo.
export const LISTENER_SCOPE = [
  'atproto',
  'space:space.astromahri.preflight?authority=*&collection=space.astromahri.preflight.comment',
].join(' ')
