# Bike Auction Platform

Production-grade MVP for a real-time motorcycle auction marketplace. The assignment focus is bid correctness under concurrent activity, supported by a polished buyer experience, admin lifecycle controls, profile/history views, and deployment-ready documentation.

## What Is Included

- `apps/api` - NestJS API with JWT auth, Prisma/PostgreSQL persistence, Socket.io realtime bidding, Swagger docs, bid validation, lifecycle controls, watchlists, notifications, and profile history.
- `apps/web` - React/Vite responsive auction UI with live browsing, filters, bidding, profile page, watchlist, deposit history, notifications, and admin operations surface.
- `apps/api/prisma` - Prisma schema, migration, and robust demo seed data.
- `ARCHITECTURE.md` and `DEPLOYMENT.md` - design, setup, deployment, assumptions, and trade-offs.

## Local Setup With Neon

Create `.env` from the example:

```powershell
Copy-Item .env.example .env
```

Put your Neon connection strings in `.env`:

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST-pooler.REGION.aws.neon.tech/DBNAME?sslmode=require"
DIRECT_URL="postgresql://USER:PASSWORD@HOST.REGION.aws.neon.tech/DBNAME?sslmode=require"
```

Use the pooled Neon URL for `DATABASE_URL` and the direct, non-pooled Neon URL for `DIRECT_URL`. If Neon only gives you one URL, put the same URL in both fields for the assignment demo.

Start Redis locally:

```powershell
docker compose up -d redis
```

Install and initialize:

```powershell
npm.cmd install
npm.cmd run db:generate
npm.cmd run db:migrate
npm.cmd run db:seed
npm.cmd run dev
```

Open:

- Web app: http://localhost:5173
- API docs: http://localhost:3000/docs
- Health: http://localhost:3000/health
- Readiness: http://localhost:3000/ready

## Demo Accounts

- Buyer: `bidder@example.com` / `Password123!`
- Admin: `admin@example.com` / `Password123!`
- Rival bidder: `rival@example.com` / `Password123!`

## Feature Checklist

- Email/password auth with bcrypt-hashed passwords and JWT access tokens.
- Buyer profile page with payment verification state, bid history, watchlist, notifications, and deposit holds.
- Browse/search/filter auctions by text, status, and make.
- Real-time live auction updates through Socket.io and Redis adapter.
- Atomic bid placement using a serializable Prisma transaction plus `SELECT ... FOR UPDATE` row lock.
- Retry handling for transient serializable transaction conflicts during concurrent bidding.
- Minimum increment validation, verified-payment requirement, deposit hold abstraction, outbid notification creation, and anti-sniping extension.
- Fast, defensive frontend interactions: loading states, disabled submit buttons, optimistic bid update, friendly errors, and sign-out.
- Admin lifecycle controls for start, extend, close, settle, and cancel.
- Swagger/OpenAPI documentation at `/docs`.
- Seeded marketplace with live, scheduled, and closed auctions plus realistic bids and notifications.

## Useful Commands

```powershell
npm.cmd run lint
npm.cmd run test
npm.cmd run build
npm.cmd run dev
```

On Windows PowerShell, use `npm.cmd` because some systems block `npm.ps1` through execution policy.

## Submission Notes

- Do not commit `.env`; use `.env.example` to show required variables.
- Run `npm.cmd run lint`, `npm.cmd run test`, and `npm.cmd run build` before submission.
- Seed data is demo-only and resets marketplace tables to give reviewers a predictable state.
