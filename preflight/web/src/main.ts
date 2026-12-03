import { BrowserOAuthClient, type OAuthSession } from '@atproto/oauth-client-browser'
import { Client } from '@atproto/lex'
import {
  CLIENT_ID,
  HANDLE_RESOLVER,
  LISTENER_SCOPE,
  PILOT_HANDLE,
  PILOT_SCOPE,
} from './config.js'
import { Preflight, handleFor, pilotDid, type Comment, type Track } from './preflight.js'

const app = document.getElementById('app')!
let commentTimer: ReturnType<typeof setInterval> | undefined

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
}

function formatDuration(ms?: number): string {
  if (!ms) return ''
  const total = Math.round(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function setStatus(el: Element | null, message: string, kind: 'ok' | 'bad' | '' = '') {
  if (!el) return
  el.className = `status ${kind}`
  el.textContent = message
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

// Reads an audio file's length in the browser before upload.
function audioDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const audio = new Audio()
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => {
      URL.revokeObjectURL(url)
      resolve(Number.isFinite(audio.duration) ? audio.duration * 1000 : undefined)
    }
    audio.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(undefined)
    }
    audio.src = url
  })
}

// ---------- Sign in ----------

function renderSignIn(oauth: BrowserOAuthClient, message = '') {
  app.innerHTML = `
    <section class="card">
      <h2><span class="spark">✦</span> Request Clearance</h2>
      <p class="muted">Sign in with your own handle from any host you trust, like Blacksky or Bluesky.
      Your account stays where it lives. Preflight only gets permission to read this room and save your comments.</p>
      <label for="handle">Your handle</label>
      <input id="handle" type="text" placeholder="yourname.blacksky.app" autocomplete="username" autocapitalize="off" spellcheck="false">
      <div class="actions"><button id="signin">Sign in</button></div>
      <div id="signin-status" class="status ${message ? 'bad' : ''}">${esc(message)}</div>
    </section>`

  const input = document.getElementById('handle') as HTMLInputElement
  const button = document.getElementById('signin') as HTMLButtonElement
  const go = async () => {
    const handle = input.value.trim().replace(/^@/, '')
    if (!handle) return
    button.disabled = true
    setStatus(document.getElementById('signin-status'), 'Contacting your host…')
    const isPilot = handle.toLowerCase() === PILOT_HANDLE
    try {
      await oauth.signIn(handle, { scope: isPilot ? PILOT_SCOPE : LISTENER_SCOPE })
    } catch (err) {
      button.disabled = false
      setStatus(document.getElementById('signin-status'), errorText(err), 'bad')
    }
  }
  button.addEventListener('click', go)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go()
  })
}

function sessionBar(handle: string, label: string): string {
  return `
    <section class="card bar">
      <div>
        <span class="badge">${esc(label)}</span>
        <span class="muted">&nbsp; @${esc(handle)}</span>
      </div>
      <button id="signout" class="ghost small">Sign out</button>
    </section>`
}

// ---------- Tracks ----------

async function renderTracks(preflight: Preflight, container: HTMLElement, isPilot: boolean) {
  container.innerHTML = '<p class="muted">Loading tracks…</p>'
  let tracks: Track[]
  try {
    tracks = await preflight.tracks()
  } catch (err) {
    container.innerHTML = `<p class="status bad">${esc(errorText(err))}</p>`
    return
  }
  if (tracks.length === 0) {
    container.innerHTML = `<p class="muted">${isPilot ? 'No tracks yet. Upload one above.' : 'Nothing on the launch pad yet.'}</p>`
    return
  }

  container.innerHTML = `<div class="tracks">${tracks
    .map(
      (t) => `
      <article class="track" data-rkey="${esc(t.rkey)}">
        <img class="cover" alt="" data-cover="${esc(t.artworkCid ?? '')}" data-type="${esc(t.artworkType ?? '')}">
        <div>
          <div class="track-title">${esc(t.title)}</div>
          <div class="track-meta">${[t.version, formatDuration(t.durationMs)].filter(Boolean).map((v) => esc(v!)).join(' · ')}</div>
          ${t.notes ? `<div class="track-notes">${esc(t.notes)}</div>` : ''}
          <div class="actions">
            <button class="small" data-play="${esc(t.audioCid)}" data-type="${esc(t.audioType)}">Load and play</button>
            ${isPilot ? `<button class="ghost small" data-delete="${esc(t.rkey)}">Delete</button>` : ''}
          </div>
          <div class="player" hidden>
            <div class="timeline" data-duration="${t.durationMs ?? 0}"><div class="progress"></div></div>
            <div class="comment-form">
              <input type="text" maxlength="300" placeholder="Leave a note at this moment…">
              <button class="small" data-pin>Pin at 0:00</button>
            </div>
          </div>
          <div class="comments"></div>
        </div>
      </article>`,
    )
    .join('')}</div>`

  const byRkey = new Map(tracks.map((t) => [t.rkey, t]))
  const audioFor = new Map<string, HTMLAudioElement>()

  // Loads a track's audio from the space the first time it is needed.
  async function ensureAudio(article: HTMLElement): Promise<HTMLAudioElement> {
    const rkey = article.dataset.rkey!
    const existing = audioFor.get(rkey)
    if (existing) return existing
    const t = byRkey.get(rkey)!
    const button = article.querySelector<HTMLButtonElement>('button[data-play]')
    if (button) {
      button.disabled = true
      button.textContent = 'Loading…'
    }
    const url = await preflight.blobUrl(t.audioCid, t.audioType || 'audio/mpeg')
    const audio = document.createElement('audio')
    audio.controls = true
    audio.src = url
    const player = article.querySelector<HTMLElement>('.player')!
    player.prepend(audio)
    player.hidden = false
    button?.remove()
    audioFor.set(rkey, audio)

    const timeline = player.querySelector<HTMLElement>('.timeline')!
    const progress = timeline.querySelector<HTMLElement>('.progress')!
    const pin = player.querySelector<HTMLButtonElement>('button[data-pin]')!
    const durationMs = () =>
      (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : 0) ||
      Number(timeline.dataset.duration) ||
      0

    audio.addEventListener('loadedmetadata', () => {
      timeline.dataset.duration = String(durationMs())
      drawMarkers(article)
    })
    audio.addEventListener('timeupdate', () => {
      const total = durationMs()
      progress.style.width = total ? `${((audio.currentTime * 1000) / total) * 100}%` : '0%'
      pin.textContent = `Pin at ${formatDuration(audio.currentTime * 1000) || '0:00'}`
    })
    timeline.addEventListener('click', (e) => {
      const target = e.target as HTMLElement
      if (target.dataset.seek) return
      const rect = timeline.getBoundingClientRect()
      const total = durationMs()
      if (total) audio.currentTime = (((e.clientX - rect.left) / rect.width) * total) / 1000
    })

    const input = player.querySelector<HTMLInputElement>('.comment-form input')!
    const send = async () => {
      const text = input.value.trim()
      if (!text) return
      pin.disabled = true
      try {
        await preflight.addComment({
          track: rkey,
          trackVersion: t.version,
          positionMs: audio.currentTime * 1000,
          text,
        })
        input.value = ''
        await refreshComments()
      } catch (err) {
        alert(errorText(err))
      } finally {
        pin.disabled = false
      }
    }
    pin.addEventListener('click', send)
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') send()
    })

    drawMarkers(article)
    return audio
  }

  // ---------- Comments ----------

  let comments: Comment[] = []
  let known = new Set<string>()
  let firstLoad = true
  const handles = new Map<string, string>()

  async function nameFor(did: string): Promise<string> {
    if (!handles.has(did)) handles.set(did, await handleFor(did))
    return handles.get(did)!
  }

  function drawMarkers(article: HTMLElement) {
    const timeline = article.querySelector<HTMLElement>('.timeline')
    if (!timeline) return
    timeline.querySelectorAll('.marker').forEach((m) => m.remove())
    const total = Number(timeline.dataset.duration) || 0
    if (!total) return
    for (const c of comments.filter((c) => c.track === article.dataset.rkey)) {
      const marker = document.createElement('button')
      marker.className = 'marker'
      marker.dataset.seek = String(c.positionMs)
      marker.title = `${formatDuration(c.positionMs) || '0:00'}  ${c.text}`
      marker.style.left = `${Math.min(100, (c.positionMs / total) * 100)}%`
      marker.addEventListener('click', () => seekTo(article, c.positionMs))
      timeline.appendChild(marker)
    }
  }

  async function seekTo(article: HTMLElement, positionMs: number) {
    try {
      const audio = await ensureAudio(article)
      audio.currentTime = positionMs / 1000
      audio.play().catch(() => {})
    } catch (err) {
      alert(errorText(err))
    }
  }

  async function renderCommentList(article: HTMLElement) {
    const list = article.querySelector<HTMLElement>('.comments')!
    const mine = comments.filter((c) => c.track === article.dataset.rkey)
    if (mine.length === 0) {
      list.innerHTML = ''
      return
    }
    const rows = await Promise.all(
      mine.map(async (c) => {
        const id = `${c.author}/${c.rkey}`
        const fresh = !firstLoad && !known.has(id)
        const canDelete = c.author === preflight.viewer
        return `
          <div class="comment${fresh ? ' fresh' : ''}">
            <button class="stamp" data-seek="${c.positionMs}">${formatDuration(c.positionMs) || '0:00'}</button>
            <div class="comment-body">
              <span class="comment-author">@${esc(await nameFor(c.author))}</span>
              ${c.trackVersion ? `<span class="comment-version">on ${esc(c.trackVersion)}</span>` : ''}
              <div>${esc(c.text)}</div>
            </div>
            ${canDelete ? `<button class="ghost small" data-delete-comment="${esc(c.rkey)}">Delete</button>` : ''}
          </div>`
      }),
    )
    list.innerHTML = `<div class="comment-list">${rows.join('')}</div>`
    list.querySelectorAll<HTMLButtonElement>('button.stamp').forEach((b) =>
      b.addEventListener('click', () => seekTo(article, Number(b.dataset.seek))),
    )
    list.querySelectorAll<HTMLButtonElement>('button[data-delete-comment]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('Delete your comment?')) return
        b.disabled = true
        try {
          await preflight.deleteComment(b.dataset.deleteComment!)
          await refreshComments()
        } catch (err) {
          b.disabled = false
          alert(errorText(err))
        }
      }),
    )
  }

  async function refreshComments() {
    try {
      comments = await preflight.comments()
    } catch (err) {
      console.error('Could not load comments', err)
      return
    }
    const articles = [...container.querySelectorAll<HTMLElement>('article.track')]
    await Promise.all(articles.map((a) => renderCommentList(a)))
    articles.forEach((a) => drawMarkers(a))
    known = new Set(comments.map((c) => `${c.author}/${c.rkey}`))
    firstLoad = false
  }

  refreshComments()
  if (commentTimer) clearInterval(commentTimer)
  commentTimer = setInterval(() => {
    if (container.isConnected) refreshComments()
  }, 15000)

  // Cover art is fetched from the space with the viewer's own credential.
  container.querySelectorAll<HTMLImageElement>('img[data-cover]').forEach(async (img) => {
    const cid = img.dataset.cover
    if (!cid) return
    try {
      img.src = await preflight.blobUrl(cid, img.dataset.type || 'image/jpeg')
    } catch {
      // Leave the gradient placeholder.
    }
  })

  container.querySelectorAll<HTMLButtonElement>('button[data-play]').forEach((button) => {
    button.addEventListener('click', async () => {
      const article = button.closest<HTMLElement>('article.track')!
      try {
        const audio = await ensureAudio(article)
        audio.play().catch(() => {})
      } catch (err) {
        button.disabled = false
        button.textContent = 'Load and play'
        alert(errorText(err))
      }
    })
  })

  container.querySelectorAll<HTMLButtonElement>('button[data-delete]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!confirm('Delete this track from Preflight? Comments on it will no longer show.')) return
      button.disabled = true
      try {
        await preflight.deleteTrack(button.dataset.delete!)
        await renderTracks(preflight, container, isPilot)
      } catch (err) {
        button.disabled = false
        alert(errorText(err))
      }
    })
  })
}

// ---------- Cockpit (the pilot's view) ----------

function wireUpload(preflight: Preflight, onDone: () => void) {
  const coverInput = document.getElementById('up-cover') as HTMLInputElement
  const preview = document.getElementById('cover-preview') as HTMLImageElement
  coverInput.addEventListener('change', () => {
    const file = coverInput.files?.[0]
    if (!file) {
      preview.style.display = 'none'
      return
    }
    preview.src = URL.createObjectURL(file)
    preview.style.display = 'block'
  })

  const button = document.getElementById('up-submit') as HTMLButtonElement
  const status = document.getElementById('up-status')
  button.addEventListener('click', async () => {
    const audio = (document.getElementById('up-audio') as HTMLInputElement).files?.[0]
    const artwork = coverInput.files?.[0]
    const title = (document.getElementById('up-title') as HTMLInputElement).value.trim()
    const version = (document.getElementById('up-version') as HTMLInputElement).value.trim()
    const notes = (document.getElementById('up-notes') as HTMLTextAreaElement).value.trim()

    if (!audio) return setStatus(status, 'Choose an audio file.', 'bad')
    if (!title) return setStatus(status, 'Give the track a title.', 'bad')
    if (!audio.type.startsWith('audio/')) return setStatus(status, 'That file does not look like audio.', 'bad')
    if (audio.size > 100_000_000) return setStatus(status, 'Audio is over 100 MB. Export an MP3 or M4A.', 'bad')
    if (artwork && !['image/png', 'image/jpeg', 'image/webp'].includes(artwork.type)) {
      return setStatus(status, 'Cover art must be PNG, JPEG, or WebP.', 'bad')
    }
    if (artwork && artwork.size > 5_000_000) return setStatus(status, 'Cover art is over 5 MB.', 'bad')

    button.disabled = true
    try {
      setStatus(status, `Uploading ${title} to astroport…`)
      const durationMs = await audioDuration(audio)
      await preflight.addTrack({ title, version, notes, durationMs, audio, artwork })
      setStatus(status, `${title} is on the launch pad.`, 'ok')
      ;(document.getElementById('upload-form') as HTMLFormElement).reset()
      preview.style.display = 'none'
      onDone()
    } catch (err) {
      setStatus(status, errorText(err), 'bad')
    } finally {
      button.disabled = false
    }
  })
}

async function renderMembers(preflight: Preflight, container: HTMLElement) {
  container.innerHTML = '<p class="muted">Checking the airlock…</p>'
  try {
    const members = await preflight.members()
    if (members.length === 0) {
      container.innerHTML = '<p class="muted">Nobody cleared yet.</p>'
      return
    }
    const rows = await Promise.all(
      members.map(async (m) => {
        const handle = await handleFor(m.did)
        return `
          <div class="member">
            <span>@${esc(handle)}</span>
            <button class="ghost small" data-cycle="${esc(m.did)}" data-handle="${esc(handle)}">Cycle out</button>
          </div>`
      }),
    )
    container.innerHTML = rows.join('')
    container.querySelectorAll<HTMLButtonElement>('button[data-cycle]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!confirm(`Cycle @${button.dataset.handle} out of the airlock? They lose access right away.`)) return
        button.disabled = true
        try {
          await preflight.cycleOut(button.dataset.cycle!)
          await renderMembers(preflight, container)
        } catch (err) {
          button.disabled = false
          alert(errorText(err))
        }
      })
    })
  } catch (err) {
    container.innerHTML = `<p class="status bad">${esc(errorText(err))}</p>`
  }
}

function wireAirlock(preflight: Preflight) {
  const input = document.getElementById('airlock-handle') as HTMLInputElement
  const button = document.getElementById('airlock-clear') as HTMLButtonElement
  const status = document.getElementById('airlock-status')
  const list = document.getElementById('members')!
  const go = async () => {
    const handle = input.value.trim()
    if (!handle) return
    button.disabled = true
    setStatus(status, `Cycling the airlock for ${handle}…`)
    try {
      await preflight.clear(handle)
      setStatus(status, `${handle.replace(/^@/, '')} is cleared for Preflight.`, 'ok')
      input.value = ''
      await renderMembers(preflight, list)
    } catch (err) {
      setStatus(status, errorText(err), 'bad')
    } finally {
      button.disabled = false
    }
  }
  button.addEventListener('click', go)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go()
  })
  renderMembers(preflight, list)
}

function renderPilot(preflight: Preflight, handle: string) {
  app.innerHTML = `
    ${sessionBar(handle, 'Cockpit')}
    <section class="card">
      <h2><span class="spark">✦</span> Load a Track</h2>
      <form id="upload-form" onsubmit="return false">
        <label for="up-audio">Audio file (MP3, M4A, WAV, up to 100 MB)</label>
        <input id="up-audio" type="file" accept="audio/*">
        <div class="row">
          <div>
            <label for="up-title">Title</label>
            <input id="up-title" type="text" maxlength="64" placeholder="Madness">
          </div>
          <div>
            <label for="up-version">Version</label>
            <input id="up-version" type="text" maxlength="32" placeholder="mix 3, rough vocals">
          </div>
        </div>
        <label for="up-notes">What I want feedback on</label>
        <textarea id="up-notes" maxlength="300" placeholder="Is the hook too long? Does the 808 sit right?"></textarea>
        <label for="up-cover">Cover art (PNG, JPEG, or WebP, up to 5 MB)</label>
        <input id="up-cover" type="file" accept="image/png,image/jpeg,image/webp">
        <img id="cover-preview" class="cover-preview" alt="Cover preview">
        <div class="actions"><button id="up-submit" type="button">Send to Preflight</button></div>
        <div id="up-status" class="status"></div>
      </form>
    </section>
    <section class="card">
      <h2><span class="spark">✦</span> On the Launch Pad</h2>
      <div id="tracks"></div>
    </section>
    <section class="card">
      <h2><span class="spark">✦</span> The Airlock</h2>
      <p class="muted">Clear someone by their handle. Cycling them out removes their access immediately.</p>
      <label for="airlock-handle">Handle</label>
      <input id="airlock-handle" type="text" placeholder="friend.blacksky.app" autocapitalize="off" spellcheck="false">
      <div class="actions"><button id="airlock-clear">Clear for Preflight</button></div>
      <div id="airlock-status" class="status"></div>
      <div id="members" class="members"></div>
    </section>`

  const tracks = document.getElementById('tracks')!
  renderTracks(preflight, tracks, true)
  wireUpload(preflight, () => renderTracks(preflight, tracks, true))
  wireAirlock(preflight)
}

// ---------- Listener view ----------

async function renderListener(preflight: Preflight, handle: string) {
  app.innerHTML = `<section class="card center">Checking clearance…</section>`

  let accessError: unknown
  try {
    await preflight.tracks()
  } catch (err) {
    accessError = err
    console.error('Preflight access check failed', err)
  }

  const cleared = !accessError
  app.innerHTML = `
    ${sessionBar(handle, cleared ? 'Cleared listener' : 'Awaiting clearance')}
    <section class="card">
      <h2><span class="spark">✦</span> On the Launch Pad</h2>
      <div id="tracks"></div>
    </section>`
  const tracks = document.getElementById('tracks')!

  if (cleared) {
    await renderTracks(preflight, tracks, false)
    return
  }

  tracks.innerHTML = `
    <p>You're signed in, but Preflight couldn't open the room for you yet.</p>
    <p class="muted">If you were just cleared, sign out and sign back in. Otherwise, ask Astro to clear you through the airlock.</p>
    <p class="muted" style="margin-top:12px">Details: <code>${esc(errorText(accessError))}</code></p>`
}

// ---------- Start ----------

async function start() {
  const oauth = await BrowserOAuthClient.load({
    clientId: CLIENT_ID,
    handleResolver: HANDLE_RESOLVER,
  })

  let session: OAuthSession | undefined
  try {
    const result = await oauth.init()
    session = result?.session
  } catch (err) {
    renderSignIn(oauth, errorText(err))
    return
  }
  if (!session) {
    renderSignIn(oauth)
    return
  }

  const pilot = await pilotDid()
  const isPilot = session.did === pilot
  const handle = isPilot ? PILOT_HANDLE : await handleFor(session.did)

  try {
    const client = new Client(session)
    const preflight = await Preflight.open(client, pilot, isPilot)
    if (isPilot) renderPilot(preflight, handle)
    else await renderListener(preflight, handle)
  } catch (err) {
    app.innerHTML = `${sessionBar(handle, isPilot ? 'Cockpit' : 'Listener')}<section class="card"><p class="status bad">${esc(errorText(err))}</p></section>`
  }

  document.getElementById('signout')?.addEventListener('click', async () => {
    await oauth.revoke(session!.sub)
    location.reload()
  })
}

start().catch((err) => {
  app.innerHTML = `<section class="card"><p class="status bad">${esc(errorText(err))}</p></section>`
})
