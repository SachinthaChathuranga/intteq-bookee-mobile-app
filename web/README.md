# Bookee web

Bookee’s customer website uses React, TypeScript and Vite. It shares the NestJS API and PostgreSQL database with the mobile API. Guests see previews of published salon branches. Signing in unlocks services, public salon contact details, same-day booking, booking history and favourites. Staff accounts use the customer website, and owners can see the names of their salons in Profile.

## Run locally

Use Node.js 22.18 or newer and [configure the backend](../backend/README.md) first. Apply the migrations and start the API from `backend/`.

```sh
npm ci
npm run build
npm run db:migrate
npm start
```

In a separate terminal, start the website from `web/`.

```sh
npm ci
npm run dev
```

Open [the local website](http://localhost:5173). If the API uses a different port, set `BOOKEE_API_ORIGIN` in `web/.env.local` using `.env.example` as a reference. Keep the browser’s exact origin in `WEB_ORIGINS` in `backend/.env` when using a custom web host or port. Sign-up and password reset use the backend’s configured email or SMS provider.

For a development database with no published salons, run the optional seed from `backend/` with `NODE_ENV=development` and `DEMO_WEB_PASSWORD` set to a local password of at least eight characters. It inserts three fictional salons, a service catalogue and customer, owner and barber accounts. Re-running the seed preserves the existing demo passwords.

```sh
npm run db:seed:web
```

Sign in as `web-customer@example.test` or `web-owner@example.test` using your chosen seed password. Appointment slots follow each branch’s local time and need at least one hour of lead time. The mobile API exposes staff decisions for the same bookings. The Expo screens still use their demo store and require API wiring to receive them.

## Public policies and deletion requests

The footer links to `/privacy`, `/terms` and `/delete-account`. Anyone can submit the form with their name and the email address or phone number they used to sign up. They can select a reason, add a written explanation, or leave both blank. The site acknowledges valid submissions without disclosing whether the contact matched an account. Signed-in users can see a status and reference for requests tied to their verified contact. Super Admin can see the reason and explanation in the review queue.

Before public release, have the service operator approve the policy copy and retention rules. Set `VITE_PRIVACY_OPERATOR` to the legal operator’s name and `VITE_PRIVACY_EMAIL` to its monitored inbox before building `web/`. These are public contact details.

Run the backend migrations through `005_account_deletion_reasons.sql`. In Expo, configure `EXPO_PUBLIC_BOOKEE_API_URL` to the NestJS URL ending in `/api/v1`. Open **Super Admin** from the mobile sign-in page or **Account deletion requests** from the Super Admin workspace. Sign in with a backend Super Admin account. The development seed provides `deletion-admin@example.test` with your chosen `DEMO_WEB_PASSWORD`. A physical phone needs the API’s LAN or HTTPS address.

Open the request and start the review. Confirm control of the registered contact before processing any removal. Review upcoming bookings, staff assignments and salon ownership alongside the approved retention rules. Carry out the approved data removal through your account operations process before marking the request complete. Reject unverifiable requests from the review screen. These controls record the review decision and do not perform account deletion automatically.

## Deploy on Cloudflare

1. Apply the backend migrations against the production PostgreSQL database. Set `WEB_ORIGINS` in the API Worker's configuration to the exact HTTPS origin of the website, then deploy the API [using the backend instructions](../backend/README.md#cloudflare-containers).
2. Install and build from `web/` with `npm ci` and `npm run build`.
3. Run `npx wrangler deploy` from `web/`. The Worker serves the Vite output and forwards `/api/v1/web/` to the `bookee-api` Worker through a service binding. If your API Worker has a different name, update the binding in `wrangler.jsonc`.
4. Check guest access and sign in with an existing customer account on the deployed HTTPS site. Production browser cookies are Secure and HttpOnly. Database credentials and provider secrets stay in the API Worker.

## Homepage photos

The homepage opens with `public/images/salon-editorial.webp` and fades to `public/images/salon-hero.jpg` and `public/images/salon-chair-facing-mirror.webp` in six-second intervals. The chair photo was edited with the built-in ImageGen tool using `public/images/salon-chair.webp` and encoded as WebP. The photos have square corners and the homepage applies the crop in CSS.

<details>
<summary>Chair photo edit prompt</summary>

> Edit the existing salon chair photograph. Keep the same modern salon, tall window, sunlight, greenery, cabinet, illuminated wall mirror, camera framing, and single empty black leather chair. Swivel the chair on its chrome pedestal until it is pointed directly at the illuminated mirror on the wall to the back right. Someone sitting in it should be able to look straight into that mirror. Show the back of the backrest and headrest toward the foreground and the front of the seat and footrest extending AWAY from the camera toward the cabinet under the mirror. Use a clear rear three-quarter view of the chair and keep the entire pedestal in frame. The chair should not be turned toward the photographer, and its footrest should not point toward the bottom edge. Keep the natural materials and room lighting. Use a full-bleed 4:3 rectangle with square corners, no borders, no people, and no lettering.

</details>
