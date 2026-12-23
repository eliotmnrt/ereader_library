# ereader_library

Self-hosted e-book library. Upload books from a phone or a computer, then download them on an e-reader by typing a short code in its browser.

It's also a DevOps learning project: CI, Docker images and deployment were set up from the start and get extended step by step. See [docs/spec.md](docs/spec.md) for the spec and roadmap.

Accounts are invite-only. Users upload EPUB, PDF, MOBI and AZW3 files, and title, author and cover are read from the file. To get a book on an e-reader, open it on your phone, tap "Get a code", then type that code on the e-reader at `/r`.

## Run

Needs Node 24.

```bash
npm ci
npm run dev
npm test
```

Data (SQLite database and books) goes to `data/`. To get a first account, create an admin invitation and open the link it prints:

```bash
node src/invite.js --admin
```

With Docker:

```bash
docker build --target prod -t ereader .
docker run --rm -p 3000:3000 -e SESSION_SECRET=dev ereader
```

## Deploy

The app runs on a home server and is exposed with Tailscale Funnel:

```bash
cd infra/compose
cp .env.example .env
docker compose pull && docker compose up -d
docker compose exec app node src/invite.js --admin
```

`.env` needs `TS_AUTHKEY` and `SESSION_SECRET`. Books and the database live in the `app_data` volume.

To roll back, set `TAG` in `.env` to a previous commit SHA.
