# astromahri.space

Everything that powers astromahri.space, my personal corner of the AT Protocol. My identity, posts, and data live on hardware I own, and the apps in this repo run next to them.

## How It Runs

- **astroport:** a Raspberry Pi 5 running Ubuntu Server 24.04
- **PDS:** the official Bluesky PDS at `pds.astromahri.space`, hosting only my own account (`astromahri.space`)
- **Cloudflare Tunnel:** connects astroport to the internet from any network, so the box works wherever I plug it in
- **Apps:** each app in this repo runs as its own Docker container, bound to `127.0.0.1` and reached only through the tunnel

## Apps

| Folder | Address | What it does |
|---|---|---|
| `skyfeed/` | skyfeed.astromahri.space | Live feed page that reads my posts directly from my PDS, not from Bluesky's AppView. Refreshes every 20 seconds. |
| `preflight/` | preflight.astromahri.space | Private listening room built on AT Protocol Spaces. People I clear through the airlock play works in progress and leave timestamped comments. In development. |

## Deploying on astroport

Clone once:

```
git clone https://github.com/astro-mahri-creative/astromahrixspace.git ~/astromahrixspace
```

Start an app from its folder:

```
cd ~/astromahrixspace/skyfeed
sudo docker compose up -d
```

Update later:

```
cd ~/astromahrixspace && git pull
```

Each app also needs a published application on the astroport Cloudflare Tunnel that points its subdomain at the app's local port.

## Secrets

Secrets never go in this repo: no `.env` files, passwords, app keys, or anything from `/pds/pds.env`. Recovery information for the PDS is stored outside the repo.

## Archive

`archive/website-mvp/` holds the earlier astromahri.space website build (React, MongoDB, Netlify), retired in favor of the current direction. The same state is tagged `website-mvp-archive`.
