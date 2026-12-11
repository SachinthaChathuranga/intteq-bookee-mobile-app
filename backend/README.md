# Bookee NestJS backend

NestJS serves the customer web and mobile contracts under `/api/v1`. PostgreSQL stores accounts, salon operations, bookings, queues, cashier records, payroll, and notifications.

## Run locally

Run the commands from `backend/` with Node.js 22.18 or later.

1. Copy `.env.example` to the gitignored `.env`. Use a local PostgreSQL password in the database URL and the same value in `POSTGRES_PASSWORD`. URL-encode the password in the URL if it contains reserved characters.
2. Run `openssl rand -hex 32` twice. Put each result in a separate environment entry for `AUTH_TOKEN_SECRET` and `AUTH_CODE_SECRET`.
3. Start the local database with `docker compose up -d postgres`. The Compose service uses a dedicated named volume and binds PostgreSQL to loopback.
4. Install the locked packages, run the migration, and start the API. Use the new `bookee_nest_dev` database so the earlier Express schema can remain separate.

   ```sh
   npm ci
   npm run build
   npm run db:migrate
   npm run start:dev
   ```

Open [Swagger UI](http://127.0.0.1:3000/docs), [OpenAPI JSON](http://127.0.0.1:3000/docs-json), or [PostgreSQL readiness](http://127.0.0.1:3000/api/v1/health).

If port 5432 is in use, set `POSTGRES_PORT` to a free port and set the same port in `DATABASE_URL` before starting PostgreSQL.

Swagger shows the controllers in the running NestJS build. After changing the backend, run `npm run build` and restart that process to see the updated routes. Use the API host and port for `/docs`. The customer website has a separate origin. Browser tests of customer web mutations require that origin in `WEB_ORIGINS`.

## Test signup and sign-in

To seed local demo accounts, set `DEMO_WEB_PASSWORD` in `backend/.env` to a password of 8–128 characters and run `npm run db:seed:web` after migrating. In Swagger, sign in at `POST /api/v1/auth/login`, then use the `accessToken` in **Authorize**. The seed preserves existing account passwords by default. To apply a new `DEMO_WEB_PASSWORD` to the existing local demo accounts, run `npm run db:seed:web -- --reset-passwords`. This revokes sessions for the demo accounts whose passwords changed.

| Development role | Login | Assignment |
| --- | --- | --- |
| Customer | `web-customer@example.test` | Customer bookings and reviews |
| Owner | `web-owner@example.test` | Three fictional salons |
| Barber | `web-barber@example.test` | Assigned to the three demo branches |
| Receptionist | `demo-receptionist@example.test` | First demo branch |
| Manager | `demo-manager@example.test` | First and second demo branches |
| Super Admin | `deletion-admin@example.test` | Account access, salon decisions and deletion-request review |

- For email, run Mailpit on SMTP port 1025 and open its inbox on port 8025. In Swagger, call `POST /api/v1/auth/otp/request` with `channel: email` and `purpose: signup`. Verify the delivered code and send the returned proof as `emailProof` to `POST /api/v1/auth/signup`. Customer signup also requires a name, password, and location. [Mailpit setup](https://mailpit.axllent.org/docs/install/)
- Phone signup follows the same verification flow with `channel: phone`. Owner signup requires a `phoneProof`, the business name, and at least one branch with a map location. The business begins in `PENDING`. Use an approved sender ID for real OTP delivery. [Notify.lk send API](https://developer.notify.lk/api-endpoints/)
- To test protected endpoints, use Swagger's **Authorize** button with the Bookee `accessToken`. `GET /api/v1/auth/me` returns the current workspaces. The branch endpoint verifies access using the database assignments.

### Google and Apple

Set `GOOGLE_CLIENT_IDS` and `APPLE_CLIENT_IDS` to the allowed audiences for the app builds. The app calls `POST /api/v1/auth/oauth/challenge`, passes the returned nonce unchanged to the selected provider, then sends the provider's ID token and `challengeId` to `POST /api/v1/auth/oauth/exchange`. Use provider sign-in flows that support passing a nonce. The API checks the provider's signature, issuer, allowed audience, expiry, and nonce before consuming the challenge. [Google ID token verification](https://developers.google.com/identity/openid-connect/openid-connect) · [Apple identity token verification](https://developer.apple.com/documentation/signinwithapple/verifying-a-user)

| Exchange result | App action |
| --- | --- |
| `SIGNED_IN` | Use the Bookee access token. If Remember me was selected, keep the refresh token in secure device storage. |
| `ONBOARDING_REQUIRED` | Complete signup with the `oauthTicket`. If the provider did not supply a trusted email, verify a contact with OTP. |
| `LINK_REQUIRED` | Sign in to the existing Bookee account and submit the `oauthTicket` to `POST /api/v1/auth/oauth/link` with its access token. |

## Environment settings

| Settings | Values |
| --- | --- |
| `APP_NAME`, `HOST`, `PORT` | Application name and API listener. Use the local address for development. |
| `DATABASE_URL` | PostgreSQL connection string. Keep the production database connection in the hosting secret store. |
| `AUTH_ISSUER`, `AUTH_TOKEN_SECRET`, `AUTH_CODE_SECRET` | API origin for tokens and separate signing and verification-code secrets. Use HTTPS for the production issuer. |
| `GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS` | Comma-separated allowed token audiences for the enabled providers. |
| `SWAGGER_ENABLED` | Enable the API reference where intended. The default is off in production. |
| `SMTP_*`, `EMAIL_FROM` | Local Mailpit settings for development or company SMTP settings for delivery. |
| `SMS_PROVIDER`, `NOTIFY_LK_*` | Set the provider to `notifylk` when the company credentials and sender ID are available. |
| `EXPO_PUSH_ENABLED`, `EXPO_PUSH_ACCESS_TOKEN` | Enable delivery after configuring the Expo project and device credentials. Store the access token as a Worker secret when enhanced push security is enabled. |

## Mobile API coverage

Mobile calls use a Bearer token from `/auth/login`. The customer website retains its separate cookie session. Both use the same booking, discovery, favourites, and visit data.

| Mobile workflow | API path under `/api/v1` |
| --- | --- |
| Sign-in, signup, OTP, OAuth exchange, session refresh, workspace assignments | `/auth/*`, `/workspaces/*` |
| Profile preferences, verified contact changes, camera/gallery avatar | `/profile`, `/profile/contact/*`, `/profile/avatar`, `/profile/avatar/data` |
| Find salons, branch portfolio, barber profiles, favourites | `/customer/salons/*`, `/customer/favourites/*` |
| Customer slots, create/reschedule/cancel/accept and history | `/customer/salons/:branchId/slots`, `/customer/salons/:branchId/bookings`, `/customer/bookings/:bookingId/*`, `/appointments/mine/history` |
| Staff requests, availability, approve with a barber, suggest, reject, edit, complete | `/appointments/branches/:branchId/*`, `/appointments/staff/:bookingId/*`, `PATCH /appointments/staff/:bookingId` |
| Owner branches, hours, public contact, manual status, online booking controls, cover, gallery | `/owner/branches/*`, `/owner/businesses/:businessId/branches` |
| Master services and branch assignments, team, manager branches, staff invites and bonus rates | `/owner/service-templates/*`, `/owner/team/*`, `/owner/bonus-tiers`, `/staff-invitations/*` |
| Owner/manager/reception Floor Desk, barber shifts, walk-in lookup/add/edit, call next, seat, no-show, reassign and complete | `/salon/branches/:branchId/*` |
| Recorded shift history by barber and branch | `GET /salon/branches/:branchId/barbers/:barberId/shifts?from&to` |
| Customer live queue, estimated wait, switch barber, leave, and past walk-ins | `/customer/queue/*`, `/customer/queue/history` |
| Cashier, expense attribution, closing and next-day opening, historical corrections | `/salon/branches/:branchId/finance/*` |
| Staff memberships, work history, attendance, advances, individual or batch settlements and payout corrections | `/salon/staff/me`, `/salon/staff/:staffId/work-history`, `/salon/branches/:branchId/staff/*`, `/salon/branches/:branchId/payouts/*` |
| Income and expenses by day or range, all or one branch, transactions, CSV and PDF | `/owner/reports`, `/owner/reports/transactions.csv`, `/owner/reports/transactions.pdf` |
| Visit history, reviews, barber notes | `/customer/visits/history`, `/customer/visits/:paymentId/review`, `/salon/customer-notes/*` |
| Device registration, notification inbox and read state | `/notifications/*` |
| Create, accept, hold, resume, reject and rename salons, review deletion requests | `/admin/salons/*`, `/admin/account-deletion-requests/*` |
| Find, suspend or reactivate registered accounts | `GET /admin/accounts`, `PATCH /admin/accounts/:userId/status` |

For device live updates, open `/api/v1/realtime` with the app's `Authorization: Bearer …` header. Set `branchId` in the query string for a staff branch subscription. Customers can connect without a branch ID for their personal events. Events identify the affected branch and the data to refetch. Reconnect using the latest access token after a session refresh.

Uploaded images use `/api/v1/media/:id`. Connect the existing Expo picker to the JSON `imageData` endpoints or send a multipart file. These APIs store the image bytes in PostgreSQL. Report PDF fonts include Noto Sans Sinhala and Noto Sans Tamil with their licenses in `backend/fonts/`.

### Mobile request details

- Use `GET /appointments/branches/:branchId/requests` for today's scheduled chair work and requests. Barbers receive their approved desk assignments along with their direct requests. Desk staff review pending requests addressed to the desk.
- Use `PUT /salon/branches/:branchId/appointments/:appointmentId/no-show-flag` with `{ "flagged": true }` or `{ "flagged": false }` for a timed appointment. Use the queue-entry route for walk-ins. The branch's `POST /queue/confirm-no-shows` confirms both types of flagged bookings.
- For verified cashier dates, the adjustment is counted cash minus the recorded expected cash. Range summaries include that amount in `cashAdjustmentLkr` and `ownerTakeHomeLkr`.
- For staff invites, `POST /owner/team/contact-lookup` accepts `{ "identifier": "<phone or email>" }` and returns `{ "name": string | null }`. The owner-authenticated lookup uses exact verified contacts and is rate-limited. `POST /owner/team` can resolve the name from a verified contact and sends the invitation through the recipient's usual acceptance flow.
- Both `GET /appointments/mine/history` and `GET /customer/visits/history` return `{ items, nextCursor }`. Pass `limit` from 1 to 200 (default 50) and pass `nextCursor` as `cursor` until it is null. Array reads at `/appointments/mine` and `/customer/visits` return up to 200 records.
- Shift history takes inclusive `from` and `to` dates in the branch's local calendar. Branch owners and assigned managers can read a barber's history. Assigned barbers can read their own. Each shift includes its dates, status, and elapsed `durationSeconds` between the recorded start and end. An unfinished shift has a null duration.
- The Super Admin account directory accepts `status` (`ACTIVE` or `SUSPENDED`), `search` (name, email or exact Sri Lankan mobile number), `limit` (1–100, default 50), and `before` (the previous page's `nextCursor`). The directory returns `{ items, nextCursor }`. Pass `{ "status": "SUSPENDED" }` or `{ "status": "ACTIVE" }` to the status endpoint. Each transition records the acting admin. Suspension revokes app and web sessions, and reactivation requires a fresh sign-in. A Super Admin must use another active Super Admin to suspend their own account. Account access, salon publication, and bookings are managed separately.

### Screen field mapping

This mapping follows the screens registered by the Expo root and interactive navigators. Paths are relative to `/api/v1`.

| Screen or view | Fields displayed or submitted | API |
| --- | --- | --- |
| Splash and sign-in | Saved session, role and workspace assignments, phone or email, password, Remember me | `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me`. Store refresh tokens on the device when Remember me is selected. |
| Customer and owner signup | Name, verified phone or email, password, OAuth ticket, location label and coordinates. Owner signup also submits the business name and each branch's location. | `POST /auth/signup`, `/auth/otp/*`, `/auth/oauth/*`. The client validates password confirmation and collects the branch count. |
| Customer Explore and favourites | Name, area, map coordinates, cover, audience, rating, barber and service counts, open status, saved branch and barber IDs | `GET /customer/salons`, `GET /customer/favourites`, and the favourite PUT routes. Distances are calculated using the customer's location on the device. |
| Salon portfolio and booking sheets | Address, public phone, hours, gallery titles and URLs, other branches, barber name, specialty, photo and app status, covered services, price, duration, slot and tight-gap flag | `GET /customer/salons/:branchId`, `GET /customer/salons/:branchId/barbers/:barberId`, and the slots and booking POST routes. |
| Customer Bookings and queue | Branch and staff names, local date and time zone, assigned and requested barber, service snapshots, suggestion and original time, shifted minutes, no-show flag, seated state, final amount, change eligibility, queue position and estimated wait | `GET /appointments/mine/history`, `GET /customer/queue`, `GET /customer/queue/history?from&to`, and `GET /customer/visits/history`. Use one row per appointment or unlinked queue entry. Accept, rebook and cancel via `/customer/bookings/:bookingId/*` and `/customer/queue/*`. |
| Customer profile and staff settings | Name, avatar, verified contacts, language, theme, location, workspace roles, branch assignments, invitations | `GET /auth/me`, `PATCH /profile`, `/profile/avatar/*`, `/profile/contact/*`, `GET /salon/staff/me`, and `/staff-invitations/*`. |
| Owner Dashboard and Branch Analytics | Branch identity, hours and open/booking state, date filters, completed income and counts, drawer cash, expenses, assigned and past staff, worker name and photo, pay and bonus | `GET /owner/branches`, `GET /owner/branches/:branchId`, `GET /owner/reports?from&to&branchId`, `GET /owner/team`, `GET /salon/branches/:branchId/finance/cashier?date`, and work history. Report `bookings` counts completed visits and `bookingCount` includes other eligible bookings. |
| Owner Floor Desk and manager, receptionist, barber workspace | Branch details, hours, service coverage, queue order and source, requested or actual worker, phone for staff workflow, chair state and timestamps, and assigned roster including workers without phones or shifts | `GET /salon/branches/:branchId/live-floor`, `GET /appointments/branches/:branchId/requests`, and the branch's walk-in, shift and queue mutations. Match roster `barberId` with shifts and queue entries, and use `staffId` for payroll. |
| Requests and live alert | Booking ID, customer contact, request target, service snapshots, current and suggested slots, barber, note, tight gap and chair status | `GET /appointments/branches/:branchId/requests`, slots and availability, booking decision and edit routes, realtime events, and `/notifications/*`. The foreground ring and popup are app behavior. |
| Branch Summary | Opening and counted cash, completed income and count, total and itemized expenses, staff payouts, adjustments, pending visits, next-day carry and close status | `GET /salon/branches/:branchId/finance/summary?from&to`, plus the cashier mutations. Managers can read today or yesterday as a single day and close today's drawer. |
| Branch Service Log | Visit ID and source, branch and date, scheduled/started/completed time, former staff name and status, service names, original/final amount and price-change actor and reason | `GET /owner/reports?from&to&branchId` returns these fields in `transactions`. |
| Daily Expenses | Branch and date, category, amount, note, total, drawer amount for authorized roles, add and void availability and actor attribution | `GET` and `POST /salon/branches/:branchId/finance/expenses`, and the expense DELETE route. Owners and managers can add today or yesterday, and barbers and receptionists can add today. |
| Staff Work History, My Earnings, and Past Work History | Dates, branch names, total and completed booking counts, unfinished bookings, duration, commission rule, base salary, bonus rate and amount, payer and corrections, paid status, cash due, and advances with deductions and remaining balances | `GET /salon/staff/:staffId/work-history?from&to&branchId` plus attendance, advance, settlement, and payout correction routes. The cards and table use the same response. Read multiple date ranges for history longer than one year. |
| Team and Staff Details | Name, avatar, role, contact, invite status, specialty, service IDs, branches, salary rule, bonus eligibility, and archived status | `GET`, `POST`, `PATCH`, and `DELETE /owner/team/*`, and invite renewal. Historical staff can be read by ID after removal. Enable the owner's chair through the owner-barber route. |
| Staff Branch Assignment and Services | Selected branch IDs, multiple branches for managers, master service ID, branch service ID, category, price, duration and active state | Team PATCH, `/owner/service-templates/*`, and the branch service assignment routes. Select all and clear selection operate on the service IDs in the app. |
| Branches and Branch Details | Name, address and map pin, public phone, description, audience, days and hours, open and online-booking states, cover photo and titled gallery assets | `/owner/branches/*` and `POST /owner/businesses/:businessId/branches`. The app formats hours and handles the clock, camera and gallery pickers. |
| Bonus Settings | Lower/upper income bounds, rate and overlap validation | `GET` and `PUT /owner/bonus-tiers`. Per-member enablement uses the team endpoint. |
| Monthly Finances | All or one branch, dates, income, expenses, advances, wages and export format | `GET /owner/reports?from&to&branchId` returns daily per-branch values. The client totals the displayed dates and branches. Archived branches remain readable in historical reports. CSV and PDF use the transactions export routes. |
| Super Admin Salons and Account Deletion Review | Business name, owner, branch locations, publication state and decisions. Deletion contact, selected reason, free-text explanation, identity match and decision history. | `/admin/salons/*` and `/admin/account-deletion-requests/*`. |

The interactive mobile screens still use the demo store outside the existing account deletion review. The backend contract tests run against PostgreSQL, including roles and date limits. Interactive demonstration actions such as accepting an invitation as another user do not have a production API. The invite recipient can accept or decline from their own account. Google/Apple, SMS, push, and Cloudflare WebSocket forwarding still require verification with the configured providers and an app build.

## Cloudflare Containers

1. Enable Containers in the Cloudflare account and choose a PostgreSQL server reachable from the Container over TLS. Keep its database separate from the local Compose database. Apply `npm run db:migrate` against that database before exposing the API.
2. In `wrangler.jsonc`, set `AUTH_ISSUER` to the public HTTPS API origin and configure the non-secret provider client IDs and email or SMS settings you use. Set `SWAGGER_ENABLED` to `true` on the staging instance when Swagger is needed there.
3. Copy `.dev.vars.example` to the gitignored `.dev.vars`. Fill the remote database URL and the two application secrets. Add `SMTP_PASSWORD` and `NOTIFY_LK_API_KEY` if those integrations are enabled. Keep these names out of the public `vars` section.
4. With Wrangler authenticated to the correct Cloudflare account and Docker running, run:

   ```sh
   npx wrangler deploy --secrets-file .dev.vars
   ```

5. Check `/api/v1/health` at the deployed origin. The Worker passes the secrets to the NestJS process at container startup. After updating secrets, restart the running Container so it reads the new values. Test provider sign-in and OTP delivery with the configured accounts before connecting the mobile release.

[Cloudflare Container environment variables](https://developers.cloudflare.com/containers/examples/env-vars-and-secrets/) · [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## Foundation checks

Run the build and tests with `npm test`. To include the PostgreSQL integration test, set `TEST_DATABASE_URL` to a disposable PostgreSQL database on which your local test role can create schemas. The test creates and removes its own schema, uses a local SMTP inbox, and issues signed test identity tokens for both providers.

```sh
docker compose --env-file .env.example config --quiet
npm test
```
