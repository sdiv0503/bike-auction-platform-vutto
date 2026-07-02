# Deployment

## Local Development

This version uses Neon for Postgres and Docker only for Redis.

```powershell
Copy-Item .env.example .env
docker compose up -d redis
npm.cmd install
npm.cmd run db:generate
npm.cmd run db:migrate
npm.cmd run db:seed
npm.cmd run dev
```

Required `.env` database values:

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST-pooler.REGION.aws.neon.tech/DBNAME?sslmode=require"
DIRECT_URL="postgresql://USER:PASSWORD@HOST.REGION.aws.neon.tech/DBNAME?sslmode=require"
```

`DATABASE_URL` is the pooled Neon runtime URL. `DIRECT_URL` is the direct Neon migration URL.

Recommended local integration values:

```env
PAYMENT_PROVIDER="mock"
RAZORPAY_KEY_ID=""
RAZORPAY_KEY_SECRET=""
RESEND_API_KEY=""
MAIL_FROM="Bike Auctions <noreply@example.test>"
GOOGLE_CLIENT_ID=""
GOOGLE_CLIENT_SECRET=""
VITE_GOOGLE_CLIENT_ID=""
```

Use Razorpay for India production payments. Use Resend for transactional email. Google sign-in works after creating an OAuth web client and putting the same client ID into `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID`.

## Production Target

Recommended topology:

- Web: static Vite build served by Vercel, Netlify, Cloudflare Pages, S3/CloudFront, or a simple Node/static container.
- API: NestJS container on Render, Railway, Fly.io, ECS/Fargate, or another Node-capable platform.
- Database: Neon managed PostgreSQL.
- Realtime: managed Redis such as Upstash, Redis Cloud, ElastiCache, or Railway Redis.
- Payments: Razorpay for India cards/UPI/netbanking; mock mode for local verification.
- Email: Resend for transactional outbid emails; in-app notifications remain the source of truth.

## Environment Variables

Set all values from `.env.example`:

- `DATABASE_URL`
- `DIRECT_URL`
- `REDIS_URL`
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `WEB_ORIGIN`
- `STRIPE_SECRET_KEY`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `VITE_GOOGLE_CLIENT_ID`
- `PAYMENT_PROVIDER`
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `RESEND_API_KEY`
- `MAIL_FROM`
- `API_PORT` for local/manual hosting only; omit it on Render so the platform-provided `PORT` is used.

For a deployed frontend, set `VITE_API_URL` at build time to the public API URL.

## Build And Verification

Run before submitting or deploying:

```powershell
npm.cmd run lint
npm.cmd run test
npm.cmd run build
```

For production database changes, use:

```powershell
npm.cmd run db:deploy
```

`db:migrate` is for local development. Hosted environments should use `db:deploy`.

Smoke test:

1. Start Redis and the API/web dev servers.
2. Open `http://localhost:5173`.
3. Sign in as `bidder@example.com`.
4. Open a live auction.
5. Place a bid above the shown next minimum.
6. Confirm the bid button disables while submitting and the current bid updates immediately after acceptance.
7. Confirm bid history changes and profile history records the bid.
8. Sign in as `admin@example.com` and verify Ops lifecycle buttons are available.

## Release Checklist

1. Apply Prisma migrations to Neon.
2. Seed only non-production databases.
3. Verify `/health`, `/ready`, and `/docs`.
4. Confirm Redis connectivity for Socket.io adapter.
5. Verify CORS `WEB_ORIGIN` matches the deployed frontend.
6. Run a concurrent bid smoke test against one live auction.

## Suggested Hosted Commands

API service:

```bash
npm install
npm run db:generate
npm run db:deploy
npm run build -w apps/api
npm run start -w apps/api
```

Web service:

```bash
npm install
npm run build -w apps/web
```

The API supports both `API_PORT` and the platform-provided `PORT`. On Render, do not create an empty `API_PORT` variable; leave it unset.

## Assumptions

- Deposit hold is 10% of the bid amount with a $100 minimum.
- Anti-sniping extends by 2 minutes when a valid bid lands in the final 2 minutes, capped by schema settings.
- True ties are impossible because each accepted bid must pass the locked, serialized current-price check.
- Reserve misses remain `CLOSED` for admin follow-up; automated settlement logic is out of scope for the MVP.
