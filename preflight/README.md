# Preflight

A private listening room for my works in progress, at preflight.astromahri.space.

People I clear through the airlock can play tracks and leave comments at specific timestamps, like SoundCloud comments. It doubles as a feedback tool for my music-making friends.

## How Preflight Uses Spaces

- Preflight is an AT Protocol **memberspace**: only I (the space authority) and members I invite can read it.
- **Tracks** and their audio files are records in my repo, stored on my PDS.
- **Comments** are records in each commenter's own repo, inside the space. Feedback stays with whoever wrote it.
- Removing someone from the space revokes their access.
- Spaces gate access; they do not encrypt data.

## Lexicons

- `space.astromahri.preflight`: the space type (one per account)
- `space.astromahri.preflight.track`: a track (defined)
- `space.astromahri.preflight.comment`: a timestamped comment (defined)

## Status

In development for the December 8 workshop. Go or no-go on December 7.

## Setup Scripts

Run these from the `preflight` folder on a computer with Node.js 22 or newer.

1. Install: `npm install`
2. Copy `.env.example` to `.env` and add my account password. App passwords cannot access spaces.
3. Put audio files in `preflight/audio/`. That folder is ignored by git, so unreleased music never reaches GitHub.

| Command | What it does |
|---|---|
| `npm run add-track -- ./audio/madness.mp3 "Madness" "mix 3" "notes"` | Creates the space on first run, uploads the audio to my PDS, and adds the track |
| `npm run list` | Lists tracks and my comments |
| `npm run airlock -- clear friend.bsky.social` | Clears someone into Preflight |
| `npm run airlock -- cycle-out friend.bsky.social` | Removes someone's access |
| `npm run airlock -- list` | Shows who is cleared |

After editing anything in `lexicons/`, run `npm run build` to regenerate `src/lexicons/`.

## Web App

The app at preflight.astromahri.space signs people in with AT Protocol OAuth. No passwords are stored anywhere.

- **Cockpit:** when I sign in as `astromahri.space`, I get the upload form (audio, title, version, notes, cover art), the track list with playback, and the airlock (clear or cycle out by handle).
- **Listener view:** anyone else who signs in sees the tracks if they've been cleared. Cleared listeners can pin comments to moments in a track; comments refresh every 15 seconds and show as markers on the timeline.
- **+1 (☝🏽):** anyone in the room can +1 a track or a comment. Each +1 is a record in the supporter's own repo, inside the space, like comments.
- **Clearance requests:** someone who signs in before being cleared can request clearance with an optional message. Requests appear in the Cockpit, where I can clear or dismiss them.
- Only tracks in my own repo count as tracks, even though members can write to the space.
- Permissions requested at sign-in are listed in `web/src/config.ts` and must match `web/public/oauth-client-metadata.json`.

## Request Service (`api/`)

People who aren't cleared can't write into the space, so clearance requests go to a small service that runs next to the web app.

- Identity uses AT Protocol service auth: the requester's own PDS signs a short-lived token for `did:web:preflight.astromahri.space` and the specific method, and the service verifies the signature against the requester's DID document. Nobody can request in someone else's name.
- Only my DID (`PILOT_DID` in `compose.yaml`) can list or resolve requests.
- Requests are stored in a small JSON file in the `preflight-requests` Docker volume.
- Tests: `cd api && npm install && npm test` (signs real tokens with throwaway keys and checks forged, misdirected, and unauthorized calls are rejected).

## Deploying on astroport

```
cd ~/astromahrixspace && git pull
cd preflight
sudo docker compose up -d --build
```

It serves on `127.0.0.1:8081`. nginx forwards `/xrpc/` to the request service container, so one tunnel route covers both.

When sign-in permissions change, everyone needs to sign out and back in once to grant the new ones. The Cloudflare Tunnel publishes `preflight.astromahri.space` to `http://127.0.0.1:8081`.
