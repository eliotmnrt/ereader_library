# ereader_library

Self-hosted e-book library. Upload books from a phone or a computer, then download them on an e-reader by typing a short code in its browser.

It's also a DevOps learning project: CI, Docker images and deployment were set up from the start and get extended step by step. See [docs/spec.md](docs/spec.md) for the spec and roadmap.

For now there is only the e-reader page: open `/r` and enter `KXH-TRP` to get the demo book.

## Run

```bash
npm ci
npm run dev
npm test
```

With Docker:

```bash
docker build --target prod -t ereader .
docker run --rm -p 3000:3000 ereader
```

## Deploy

The app runs on a home server and is exposed with Tailscale Funnel:

```bash
cd infra/compose
cp .env.example .env
docker compose pull && docker compose up -d
```

To roll back, set `TAG` in `.env` to a previous commit SHA.
