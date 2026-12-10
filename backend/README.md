# Bookee NestJS backend

NestJS serves the authentication and branch-workspace foundation under `/api/v1`. PostgreSQL stores users, linked identities, sessions, permissions, and owner applications.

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

## Test signup and sign-in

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
