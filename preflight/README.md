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
