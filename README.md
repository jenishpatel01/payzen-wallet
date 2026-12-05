# PAYZEN WALLET

| Folder | What it is | Docs |
| --- | --- | --- |
| [`frontend/`](frontend) | Web app (Next.js, React, Tailwind) | [frontend/README.md](frontend/README.md) |
| [`backend/`](backend) | API server (NestJS, Prisma, PostgreSQL) | [backend/README.md](backend/README.md) |
| [`mobile/`](mobile) | iOS and Android app (Expo, React Native) | [mobile/README.md](mobile/README.md) |
| [`docs/`](docs) | Engineering documentation for all three | [docs/README.md](docs/README.md) |

Each app has its own `package.json`. Run `npm` commands inside that app's folder, not here.

## Run the web app

```bash
cd frontend
npm install
npm run dev        # http://localhost:3000, demo mode with sample data
```

For live (backend) mode, see [frontend/README.md](frontend/README.md#live-backend-mode).
