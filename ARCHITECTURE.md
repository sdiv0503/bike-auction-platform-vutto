# Architecture

## System Shape

The platform is a responsive web app with a NestJS API, React frontend, Neon PostgreSQL database, Redis realtime layer, and replaceable payment/email adapters.

```mermaid
flowchart LR
  Browser["React/Vite web app"] -->|REST| API["NestJS API"]
  Browser <-->|Socket.io| Gateway["Auction Gateway"]
  API --> Neon[("Neon PostgreSQL")]
  API --> Redis[("Redis pub/sub")]
  Gateway --> Redis
  API --> Payments["Stripe test-mode adapter"]
  API --> Email["Email adapter placeholder"]
```

## Core Modules

- `AuthModule` handles registration, login, JWT issue/validation, and profile aggregation.
- `AuctionsModule` handles browsing, filtering, admin lifecycle actions, and watchlist state.
- `BidsModule` owns bid placement, bid history, WebSocket broadcasts, and bid-rule tests.
- `PaymentsModule` provides a test-mode deposit authorization abstraction.
- `PrismaModule` centralizes database access.

## Bid Correctness

Bid placement is the critical path. `BidsService.placeBid` uses a Prisma transaction with `Serializable` isolation and explicitly locks the target auction row:

```sql
SELECT id FROM "Auction" WHERE id = $auctionId FOR UPDATE
```

Inside that transaction the API:

1. Locks the auction row.
2. Reloads current auction and bidder state.
3. Rejects invalid bids, non-live auctions, unverified bidders, and bids below the required increment.
4. Prevents the current high bidder from bidding against themselves.
5. Creates a test-mode deposit hold.
6. Creates the accepted bid.
7. Updates current price, current high bid, auction version, and anti-sniping end time.
8. Creates outbid notifications.
9. Emits Socket.io updates only after the transaction commits.

This design makes the database the source of truth for ordering. Redis is used for broadcast fanout, not bid acceptance.

To make the bidding path more resilient under bursty concurrent traffic, transient Prisma serializable transaction conflicts are retried up to three times with a short backoff. Business-rule rejections, such as low bids or unverified payment methods, are not retried.

## Neon Database Split

Prisma uses:

- `DATABASE_URL` for normal application runtime.
- `DIRECT_URL` for migrations.

With Neon, `DATABASE_URL` should usually be the pooled connection string and `DIRECT_URL` should be the direct connection string. This avoids migration issues through a pooler while still keeping runtime connections efficient.

## Frontend Experience

The web app is intentionally more than a bare test client:

- Market view: filters, auction list, hero listing, live metrics, bid form, bid history, and watch action.
- Profile view: account/payment status, bid history, watches, notifications, and deposit holds.
- Ops view: operational metrics and admin lifecycle controls.

The UI is responsive for desktop and mobile browser usage, matching the PRD's buyer and admin personas. Interaction handling is deliberately defensive: primary actions show loading states, buttons lock while requests are in flight, bids are validated on the client before submission, successful bids optimistically update visible state, and API/network failures are translated into user-friendly messages.

## Observability

Implemented:

- `/health` for process health.
- `/ready` for database readiness.
- Swagger/OpenAPI at `/docs`.
- WebSocket connection acknowledgement.

Recommended production additions:

- Pino JSON logs with request correlation IDs.
- Prometheus metrics for bid latency, rejection reasons, active sockets, and auction close lag.
- Alerting on failed bid transactions and Redis disconnects.

## Security

- Passwords are hashed with bcrypt.
- JWT access tokens are signed server-side.
- Admin lifecycle routes require `Role.ADMIN`.
- Bidding requires a verified payment method marker.
- Payment implementation is test-mode only and stores provider IDs, not raw card data.

## Assignment Trade-Offs

- Google OAuth and real Stripe SetupIntent flows are represented as replaceable adapters/scaffolding, not live external integrations.
- Email notifications are stored in-app; production would connect Resend/SendGrid and retry delivery through a queue.
- Auction close scheduling is exposed through lifecycle controls; a production deployment should add a worker process for scheduled close jobs.
- Seed data intentionally resets demo marketplace tables so reviewers get a predictable state.
