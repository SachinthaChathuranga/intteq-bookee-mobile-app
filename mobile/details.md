# Mobile App Complete Blueprint & Rebuild Prompt (Expo / React Native Frontend)

> **Purpose of this document:** This is a complete, self-contained specification and master prompt for building the **Salon Booking & Queue Management** mobile frontend app in Expo (React Native + TypeScript).
> **Scope:** **Frontend only** — no backend server or database is required. All data, roles, auth flows, booking approvals, commissions, and petty cash calculations run interactively in a client-side Zustand store pre-populated with realistic Sri Lankan demo data (while keeping the architecture clean so a real API can be wired later).

---

## 1. App Overview & Core Vision

Build a multi-role **Salon Queue & Appointment Management** mobile app using **Expo (React Native) + TypeScript**. Everyone — **Customers, Salon Owners, Receptionists, and Barbers** — uses the **same single mobile app**, with role-specific workspaces and instant switching between a staff workspace and the Customer App.

### Key Product Principles
- **Platform-ready naming:** Designed as a general booking & queue platform where **Phase 1 = Salons only** (future phases may add other business types like sports venues, so avoid hard-coding salon assumptions into shared utilities).
- **Configurable Branding:** Never hard-code the app name, slug, or support contact. Store them in one file: `src/config/app.ts` (working name: `BarberQ`, slug: `barberq`).
- **Localization:** Built for **Sri Lanka** with full support for **English (`en`)**, **Sinhala (`si`)**, and **Tamil (`ta`)**. Currency is **LKR**, formatted as `Rs. 1,500`.
- **Theme:** Full **Light**, **Dark**, and **System** themes using a single raw colour palette (`src/theme/palette.ts`) mapped to semantic tokens (`src/theme/colors.ts`). Brand colour is **Royal Blue**.
- **Design Rule:** Each role sees only what it needs, with **max 3 taps** to any core action.

---

## 2. Tech Stack & Packages

Use **Expo (latest SDK)** with **TypeScript** (strict mode) and install Expo-compatible packages via `npx expo install`:

| Category | Packages |
|---|---|
| Core | `expo`, `react`, `react-native`, `typescript` |
| Navigation | `@react-navigation/native`, `@react-navigation/native-stack`, `@react-navigation/bottom-tabs`, `react-native-screens`, `react-native-safe-area-context` |
| State & Data | `zustand`, `@tanstack/react-query`, `@react-native-async-storage/async-storage`, `expo-secure-store` |
| UI, Media & Icons | `@expo/vector-icons` (Ionicons), `expo-image`, `expo-haptics`, `expo-status-bar`, `react-native-reanimated` |
| Location & Map | `expo-location`, `react-native-webview` (for interactive Leaflet + OpenStreetMap pin picker) |
| Localization | `expo-localization` |

---

## 3. Design System, Theme & UI Conventions

### 3.1 Colour Architecture ("Royal Blue & Slate Ink")
- **Rule:** Never hard-code hex/rgba colours in components.
- **`src/theme/palette.ts`** — Single source of raw colours:
  - Brand Blue scale: `blue50` (`#EFF6FF`) through `blue950` (`#172554`), primary Light = `blue600` (`#2563EB`), primary Dark = `blue400` (`#60A5FA`).
  - Cool Slate/Ink neutrals: `porcelain0` (`#FFFFFF`), `porcelain50` (`#F8FAFC`), `porcelain100` (`#F1F5F9`), `porcelain200` (`#E2E8F0`) for light surfaces; `ink950` (`#020617`), `ink900` (`#0F172A`), `ink850` (`#162033`), `ink800` (`#1E293B`) for dark surfaces and hero panels.
  - Semantic accents: Emerald (success / open / cash / in-service), Amber (warning / pending / tight gap / no-phone), Rose/Pink (danger / closed / favourite heart), Sky (info / Men's audience), Indigo/Purple (packages / secondary badges), Brass (star ratings).
- **`src/theme/colors.ts`** — Semantic `ThemeColors` (`lightColors` & `darkColors`) and `ThemeGradients` (CSS gradient strings for `experimental_backgroundImage`):
  - Tokens: `primary`, `onPrimary`, `primaryPressed`, `primaryLight`, `primaryBorder`, `secondary`, `accent`, `background`, `surface`, `elevatedSurface`, `card`, `surfaceMuted`, `inputBackground`, `tabBar`, `ink`, `inkRaised`, `onInk`, `onInkMuted`, `inkBorder`, `inkSubtle`, `inkAccent`, `glass`, `glassStrong`, `onGlass`, `onGlassMuted`, `text`, `textSecondary`, `textMuted`, `placeholder`, `border`, `divider`, `success/warning/danger/info/purple` (+ `Light` & `Border` variants), `favourite`, `disabled`, `overlay`, `star`, `shadow`.
  - Gradients: `photoScrim`, `photoScrimStrong`, `photoScrimTop`, `fadeToBackground`, `ink` (135deg slate-900 → blue-950), `brand` (135deg blue-600 → blue-700), `favorites` (rose → pink), `shimmer`.
- **`src/theme/ThemeProvider.tsx`** — Supports `'light' | 'dark' | 'system'`, syncs React Navigation theme and status bar.

### 3.2 Spacing, Radius & Typography (`src/ui/tokens.ts`)
- **Spacing scale:** `xs: 4, sm: 8, md: 12, lg: 16, xl_mid: 20, xl: 24, xxl: 32, xxxl: 40, huge: 48`.
- **Border radii:** `xs: 6, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, card: 16, pill/full: 9999`.
- **Typography:** `display (34/42)`, `largeHeading (28/36)`, `heading1 (24/32)`, `heading2 (20/28)`, `heading3 (17/24)`, `bodyLarge (16/24)`, `body (15/22)`, `bodyBold (15/22)`, `bodySmall (13/19)`, `caption (13/18)`, `label (12/16)`, `button (15/20)`, `numeric (22/28, tabular-nums)`. Line heights must gracefully accommodate Sinhala and Tamil glyphs without clipping.

### 3.3 Strict UI Conventions
1. **Interactive vs. Read-Only Visual Separation:**
   - **Tappable actions/buttons** have clear fills, borders, icons, or chevron affordances.
   - **Non-clickable status & metadata** MUST use quiet, flat indicators so users never mistake them for buttons:
     - `StatusDotLabel`: small colored dot + plain text (e.g., `● Open Today`, `● Approved`, `● Pending`).
     - `MetaTag`: subtle inline icon + muted typography (e.g., `Unisex`, `Men's`, `Ladies`, `Walk-In`).
     - `ServiceIconTile`: minimalist tinted icon tile per service category (`Standard` = cut, `Special` = sparkles, `Packages` = layers).
2. **Favourite Indicator:** Use a filled/outline heart icon (rose/favourite colour) without redundant "Favourite" badge text.
3. **Photography & Fallbacks (`AppImage`):** Use `expo-image` with memory-disk caching, 240ms cross-dissolve, gradient scrims, and deterministic bundled local fallback salon photos (`assets/photos/cover-*.jpg`, `auth-chair.jpg`, `promo-queue.jpg`, `empty-tools.jpg`, `category-*.jpg`, `workspace-*.jpg`).
4. **Haptics & Feedback:** Use `expo-haptics` (`selection`, `light`, `medium`, `success`) on tabs, toggles, and confirmations, plus a global `ToastProvider` (`success`, `warning`, `info`, `danger`).
5. **Reusable UI Kit (`src/ui/`):** `Avatar`, `Badge`, `BottomSheet`, `Button` (`Primary`, `Secondary`, `Text`, `Icon`, `FAB`), `Card`, `Chip`/`FilterChip`, `ConfirmationDialog`, `EmptyState`, `Header`/`SectionHeader`/`Divider`, `Input`/`SearchInput`, `ListItem`, `LocationMapPicker`, `OptionCard`, `RatingBadge`, `Screen`, `SegmentedControl`, `Skeleton`, `StatusDotLabel`/`MetaTag`/`ServiceIconTile`, `Stepper`, `Toast`.

---

## 4. Localization (i18n)

- **Three files:** `src/i18n/en.ts` (source of truth), `src/i18n/si.ts` (Sinhala), `src/i18n/ta.ts` (Tamil).
- **Strict key parity:** Export `type Translations = Record<keyof typeof en, string>` so any missing key in `si.ts` or `ta.ts` is a compile-time TypeScript error.
- **No hard-coded UI strings** anywhere in components — always call `useT()` (`t('key', { param: value })`).
- **Auto-detect** device language via `expo-localization` (`si` or `ta` if matched, else `en`), persisted in `settingsStore` via AsyncStorage, and switchable anytime from Profile.

---

## 5. Authentication, Onboarding & Role Routing

### 5.1 Auth Flow (`AuthFlowView.tsx`)
1. **Branded Splash Screen (`BrandedSplashScreen`):**
   - Full-screen dark ink gradient (`gradients.ink`), animated spring/fade logo mark (scissors icon in brand gradient box), app name from `appConfig.name`, localized tagline, and subtle skeleton loading bar (~1.35s).
2. **Sign In & Sign Up Screen:**
   - **Layout:** Full-bleed hero photograph (`AUTH_HERO_IMAGE`) with strong gradient scrim, brand pill, and welcome title/subtitle, overlapped by a **rounded-top surface sheet** with a subtle pull handle and a segmented tab switcher (`Sign In` | `Sign Up`).
   - **Sign In Tab:**
     - Single smart identifier input accepting **Phone number**, **Email**, or **Username** — auto-detects kind (`PHONE` | `EMAIL` | `USERNAME`) with a live leading icon and badge, and highlights green when matching a registered user.
     - Primary gradient CTA ("Continue / Send OTP").
     - **"Continue with Google"** button opening a Google Account Picker `BottomSheet` (with preset demo accounts + custom Gmail entry).
     - **Quick Demo Login** grid (4 compact role cards to test the app in 1 tap):
       - **Customer** (`Nimal Perera`)
       - **Salon Owner** (`Kasun Jayasuriya`)
       - **Receptionist** (`Samanthi De Silva`)
       - **Barber** (`Amal Perera`)
   - **Sign Up Tab:**
     - Role selector cards: **Customer** vs **Salon Owner**.
     - Shared fields: Full Name, Phone Number (Sri Lankan format normalized `07X...` / `+94...`).
     - **If Customer:** Location section with **"Use Live GPS"** button (`expo-location`) and **"Pick on Map"** button (`LocationMapPicker`).
     - **If Salon Owner:** Salon Name + Salon Location section (Live GPS or Pick on Map) to automatically create the owner's first branch.
3. **6-Digit OTP Verification Screen:**
   - Same full-bleed hero + rounded-top sheet layout, shield icon badge, 6 visual OTP digit boxes backed by a hidden numeric `TextInput`, a 1-tap **"Auto-fill Demo OTP (123456)"** pill, and Verify CTA.

### 5.2 Multi-Role Shell & Workspace Switching (`InteractiveAppShell.tsx`)
- **Landing Rule:**
  - Plain customers land in **Customer Mode**.
  - Staff (Owner, Barber, Receptionist) land in their **Staff Workspace** right after login.
- **Top Identity Header:**
  - Shows brand mark, context title (App name / Salon name / Reception / Barber name), role badge, and subtitle (user name / branch name).
  - If the user holds a staff role (Owner or accepted Barber/Receptionist), shows a right-side pill button: **"Customer App"** ↔ **"My Workspace"** for 1-tap switching.
  - Note: In Owner mode, this generic top header is shown on Dashboard & Profile, while Floor Desk, Branches, and Catalog & Team render their own dedicated fixed headers.
- **Pending Staff Invitations:** When an owner invites a user by phone/email/username, that user sees a pending invitation card inside their **Customer Profile** with **Accept** / **Decline** actions. Accepting unlocks their Barber or Receptionist workspace immediately.

---

## 6. Data Models & Client-Side Store (`mockAppStore.ts`)

Use a single Zustand store (`useMockAppStore`) managing all state and realistic Sri Lankan seed data:

### Core Types
- `AppRole`: `'customer' | 'owner' | 'receptionist' | 'barber'`
- `AuthStage`: `'splash' | 'auth' | 'otp' | 'signedIn'`
- `RegisteredUser`: `id`, `name`, `username`, `email`, `phone`, `accountRole ('CUSTOMER' | 'OWNER')`, `isRegistered`, `salonName?`, `lat?`, `lng?`, `locationLabel?`
- `FixedCategoryId`: `'cat-standard' | 'cat-special' | 'cat-package'` (Fixed 3 tiers: **Standard**, **Special**, **Packages** — owners cannot add/delete custom categories)
- `MasterService`: `id`, `categoryId`, `name`, `price` (LKR), `duration` (minutes), `tone`, `imgLabel`, `icon`
- `StaffMember`: `id`, `userId?`, `name`, `phone`, `email?`, `username?`, `role ('BARBER' | 'RECEPTIONIST')`, `specialty`, `hasSmartphone`, `inviteStatus ('ACCEPTED' | 'PENDING' | 'NO_PHONE')`, `assignedBranchId`, `isFavorite`, `commissionType ('PERCENT' | 'FIXED')`, `commissionValue`
- `SalonBranch`: `id`, `groupName`, `name`, `area`, `lat`, `lng`, `audience ('MENS' | 'LADIES' | 'BOTH')`, `isOpenToday`, `manualStatusDate?`, `manualStatus?`, `openHours` (e.g. `"Mon–Sun 9:00 AM – 9:00 PM"`), `rating`, `isFavorite`, `description`, `coverIndex?`, `gallery: { title, tone, coverIndex? }[]`, `assignedServiceIds: string[]`
- `BookingStatus`: `'PENDING' | 'SUGGESTED' | 'APPROVED' | 'IN_CHAIR' | 'COMPLETED' | 'REJECTED' | 'CANCELLED' | 'NO_SHOW'`
- `SalonBooking`: `id`, `branchId`, `barberId`, `customerName`, `dateKey`, `isoDate?`, `dateLabel`, `timeSlot` (e.g. `"04:30 PM"`), `serviceNames: string[]`, `amount`, `duration`, `status`, `requestedTarget ('BARBER' | 'RECEPTIONIST')`, `requestedBarberId`, `hasTightGap?`, `suggestedTimeSlot?`, `suggestedBarberId?`, `suggestedNote?`, `shiftedByMinutes?`, `rejectionReason?`, `noShowFlagged?`, `paymentMethod ('CASH' | 'CARD' | 'TRANSFER' | null)`, `isWalkIn`
- `BarberPayoutRecord`: `id`, `barberId`, `branchId`, `amount`, `type ('ADVANCE' | 'PARTIAL' | 'DAILY')`, `date`
- `ExpenseCategory`: `'TEA' | 'UTILITIES' | 'CLEANING' | 'PRODUCTS' | 'OTHER'`
- `DailyExpense`: `id`, `branchId`, `date`, `category`, `amount`, `note`
- `openingPettyCash`: `Record<string, number>` keyed by `${branchId}:${isoDate}`

### Sri Lankan Demo Seed Data
- Preset locations (`SRI_LANKA_PRESET_LOCATIONS`): Colombo 03 (Kollupitiya), Dehiwala, Nugegoda, Kandy, Negombo, Galle.
- Seeded users: Nimal Perera (Customer), Kasun Jayasuriya (Owner — "Velvet Blade"), Amal Perera (Barber), Samanthi De Silva (Receptionist), Nethmi Fernando (Barber), Ruwan Dias (Customer).
- Seeded services: Skin Fade & Precision Cut (Rs. 1,500 / 30m), Ladies Layer Cut & Blow Dry (Rs. 2,800 / 45m), Royal Hot Towel Beard Sculpt (Rs. 850 / 20m), Ayurvedic Head & Neck Massage (Rs. 1,600 / 25m, Special), Executive Grooming Package (Rs. 3,500 / 65m, Package), etc.
- Seeded branches with lat/lng, cover photos, gallery items, services, and historical + today bookings so analytics, commissions, and booking slots work immediately on first launch.

---

## 7. Core Business Rules & Utilities

### 7.1 Location, Live GPS & Map Picker (`src/utils/location.ts` & `src/ui/LocationMapPicker.tsx`)
- **Live GPS:** Request foreground permission via `expo-location`, fetch current coordinates, watch position updates (every 100m / 30s) while app is open, and reverse-geocode to a readable area label (with graceful fallback to nearest Sri Lanka preset if offline/simulator).
- **Distance & Sorting:** Calculate distance using the **Haversine formula**, format cleanly (`450 m`, `1.4 km`, `14 km`), and sort customer salon discovery **nearest-first**.
- **Interactive Map Picker (`LocationMapPicker`):** Renders an interactive **Leaflet + OpenStreetMap** map inside `react-native-webview` with a draggable brand-coloured pin, tap-to-move pin, Sri Lanka quick-preset chips, "Use My GPS" button, live reverse-geocoded address preview, and Confirm button. Supports `inModal` prop so it can layer cleanly inside an already-open `<Modal>`.

### 7.2 Today-Only Slot Engine & Approval Workflow (`src/utils/bookingSlots.ts`)
- **Today-Only Bookings:** Customers book slots for **today only** (no future date picker).
- **Minimum 1-Hour Lead Time:** Only slots at or after `currentTime + 60 minutes` are bookable.
- **30-Minute Slot Grid:** Generated from branch opening to closing (default `9:00 AM – 9:00 PM`).
- **Duration-Aware Interval Fitting (`checkBarberIntervalFit`):**
  - Checks candidate `[start, start + totalDuration]` against active today bookings (`PENDING`, `SUGGESTED`, `APPROVED`, `IN_CHAIR`).
  - **`FREE`**: No overlap and ≥ 10 min buffer before next booking.
  - **`TIGHT_GAP`**: Slight spill into next booking (≤ 15 min) or tight buffer (< 10 min before next / < 5 min after previous). Still selectable with a small warning; if approved by staff, gently shifts the subsequent booking's time by `shiftMinutes` (`5–20 min`).
  - **`CONFLICT`**: Direct overlap (> 15 min or starts mid-booking).
  - For **"Any Barber"**, evaluates all branch barbers and picks the best available match (`FREE` > `TIGHT_GAP` > `CONFLICT`) and recommends that barber.
- **Request Routing & Lifecycle:**
  1. Customer selects specific **smartphone-enabled barber** → routed as `PENDING` to that **Barber**.
  2. Customer selects **"Any barber"** or a **non-smartphone barber** → routed as `PENDING` to the **Receptionist / Desk**.
  3. Staff reviews request with live `evaluateStaffRequestImpact` (shows Free / Tight Gap + shift preview / Conflict + auto-suggested next free slot):
     - **Accept:** Sets status to `APPROVED` (and shifts next booking if tight gap).
     - **Suggest Another Time:** Sets status to `SUGGESTED` with new slot, barber, and optional note. Customer can **Accept Suggested Time** (becomes `APPROVED`) or **Cancel**.
     - **Reject:** Sets status to `REJECTED` with optional reason.
  4. **Completion Rule:** A booking **cannot be marked `COMPLETED` unless it is `APPROVED` or `IN_CHAIR` first**.
  5. **Cancellation Sync:** Cancelling from the customer side immediately updates status to `CANCELLED` on the salon side.

### 7.3 Branch Open/Close Hours (`src/utils/branchHours.ts`)
- Parses `openHours` (e.g., `Mon–Sun 9:00 AM – 9:00 PM`) to automatically compute whether a branch is open right now.
- Owners can manually toggle Open/Close for today (`manualStatus` + `manualStatusDate`), **except closing is blocked** if the branch has active/pending bookings today (shows a warning toast with the count).

### 7.4 Reports, Commissions & Petty Cash (`src/utils/reportDates.ts`)
- **Date Filters:** `TODAY`, `YESTERDAY`, `WEEK` (last 7 days), `MONTH` (last 30 days), single custom `YYYY-MM-DD` date, or custom `RANGE:startIso:endIso`.
- **Barber Commission:**
  - `PERCENT`: `Math.round(grossCompletedAmount * commissionValue / 100)`
  - `FIXED`: `completedCount * commissionValue`
  - Balance due = `Math.max(0, earned - payoutsInPeriod)`.
- **Petty Cash Formula:**
  - `Closing Petty Cash = Opening Petty Cash + Cash Income − Today's Expenses`
  - Only bookings completed with `paymentMethod === 'CASH'` count toward Cash Income (Card & Transfer excluded).
  - Yesterday's closing petty cash automatically pre-fills today's opening petty cash (editable by owner).

---

## 8. Screen-by-Screen & Modal Specification

### 8.1 Customer Mode (`CustomerModeView.tsx`)
Bottom tab bar with **3 tabs**: `Explore`, `Bookings`, `Profile`.

1. **Explore Tab:**
   - Location bar showing current area (Live GPS badge or saved location) — tapping opens `LocationMapPicker` to change location or refresh GPS.
   - Search bar (filter salons by name or area).
   - Audience filter chips: `All`, `Men's`, `Ladies`, `Unisex`.
   - Salons sorted **nearest-first**, displaying cover photo, distance (`1.2 km`), rating, `StatusDotLabel` (`Open Today` / `Closed`), audience `MetaTag`, favourite heart toggle, and barber availability.
   - Tapping a salon opens the **Full-Screen Salon Booking Modal**.
2. **Bookings Tab:**
   - Segmented switcher: `Upcoming` | `Past`.
   - Booking cards showing salon, barber, services, time slot, amount, and clear status indicator (`Pending Approval`, `New Time Suggested`, `Approved`, `In Chair`, `Completed`, `Rejected`, `Cancelled`, `No Show`).
   - For `SUGGESTED` bookings: inline banner with suggested time + **Accept New Time** and **Cancel** buttons.
   - For `PENDING` / `APPROVED` bookings: **Reschedule** (re-opens booking flow pre-filled) and **Cancel** actions.
3. **Profile Tab:**
   - User avatar, name, phone, Edit Profile bottom sheet.
   - Saved / Live Location row with map picker.
   - **Pending Staff Invitations** card (if any) with Accept / Decline buttons.
   - **My Workspaces** section (if user is Owner / Barber / Receptionist) to jump straight into their staff dashboard.
   - **My Favourites inline** (no separate screen): Favourite Salons (tap to book) and Favourite Barbers (tap to book directly with that barber).
   - **Preferences:** Language selector (`English` | `සිංහල` | `தமிழ்`) and Theme selector (`Light` | `Dark` | `System`).
   - Sign Out button.
4. **Full-Screen Salon Booking Modal (`FullScreenSalonBookingModal`):**
   - Header displays tappable **`Salon Name >`** which opens the **Salon Portfolio & Info** overlay (`SalonPortfolioContent`: hero cover, address, hours, description, photo gallery, barbers list, other branches).
   - 3-step progress stepper:
     - **Step 1 — Select Barber:** "Any Available Barber" card + branch barbers list (specialty, favourite heart, smartphone/desk routing indicator).
     - **Step 2 — Select Services:** Fixed 3-tab filter (`All` | `Special` | `Packages`), multi-select service rows with `ServiceIconTile`, price (LKR), and duration; sticky footer showing selected count, total price, and total duration.
     - **Step 3 — Pick Time (Today Only):** Shows slots ≥ 1 hour from now with `FREE` / `TIGHT_GAP` (with subtle warning text) / `CONFLICT` states, booking summary card, and **Send Booking Request** CTA.

### 8.2 Salon Owner Workspace (`StaffWorkspacesView.tsx` + `Owner*.tsx`)
Bottom tab bar with **4 tabs**: `Dashboard`, `Floor Desk`, `Team & Catalog`, `Profile`.

1. **Dashboard Tab (`OwnerDashboardCards` + Analytics):**
   - Branch overview cards showing branch name, area, `Open/Closed` status dot, scheduled hours, Today's Income, Total Bookings, Active Barbers, and active booking notice.
   - Quick actions per branch card: **Open Branch** (opens `OwnerBranchAnalyticsModal`), **Close/Open Branch** toggle (blocked if pending bookings exist), and **Assign Barbers**.
   - **Branch Analytics Modal (`OwnerBranchAnalyticsModal`):**
     - Date filter button (Today, Yesterday, Week, Month, Custom Date / Range via `OwnerDateFilterSheet`).
     - Branch income hero card (Total Income, Total Bookings, Completed Services, Active Barbers).
     - **Petty Cash & Expenses** button → opens `OwnerExpensesModal` (Opening petty cash input, Cash income, Today's expenses, Calculated Closing petty cash, Add Expense with 5 categories: Tea/Refreshments, Utilities, Cleaning, Products, Other, Today's expense list, Monthly total).
     - **Completed Bookings** viewer → opens `FullScreenOwnerCompletedBookingsModal` (filterable by branch & barber).
     - **Barber Performance list:** per-barber gross income, bookings count, and unpaid balance due. Tapping any barber opens **`OwnerBarberDetailModal`** (today's earned commission, paid amount, remaining balance, 1-tap **Mark Paid**, work locations, and day-by-day completed services history).
2. **Floor Desk Tab:**
   - Dedicated fixed top header with Branch Selector (`BottomSheet`) and **Add Walk-in** button.
   - **Pending Booking Requests** section: shows customer, services, requested time, schedule impact (`Free` / `Tight Gap — shifts next booking by Xm` / `Conflict`), and actions: **Accept**, **Suggest Time** (opens Suggest Time `BottomSheet`), **Reject**.
   - **Today's Queue & Appointments:** status badges, **Seat (In Chair)**, **Edit Booking** (multi-service `BottomSheet`), **Complete Work** (payment modal: editable amount + Cash / Card / Transfer — no tip field), **No-Show Flag** toggle + **Confirm End-of-Day No-Shows**, and Delete confirmation sheet.
3. **Branches Management (`branches` view + `FullScreenOwnerBranchDetailModal`):**
   - List of all branches + **Create New Branch** `BottomSheet` (name, area, exact map pin via `LocationMapPicker`, description, audience).
   - Full-screen Branch Detail modal: edit name/area/map pin/description/hours, switch audience (`Men's` / `Ladies` / `Unisex`), pick cover photo & edit gallery items, assign services (`BottomSheet`), assign barbers (`BottomSheet`), or delete branch.
4. **Team & Catalog Tab (`ownerCatalogSub`: `CATALOG` | `TEAM`):**
   - **Catalog Sub-tab:** Fixed 3-tier filter (`Standard`, `Special`, `Packages`), add/edit/delete master services (name, category, price in LKR, duration in minutes).
   - **Team Sub-tab:** List of Barbers & Receptionists with role pill, assigned branch, invite status (`Accepted`, `Pending`, `No Phone`), commission badge (`40%` or `Rs. 500`), and actions:
     - **Add / Invite Staff** `BottomSheet`: enter phone/email/username with auto-fill lookup for existing users, choose role (`BARBER` / `RECEPTIONIST`), specialty, `Has Smartphone` toggle, commission type (`PERCENT` / `FIXED`) & value.
     - **Edit Staff**, **Assign Branch**, **Simulate Accept Invite** (for demo testing), **Enable Owner as Barber**, and **Remove Staff**.
5. **Profile Tab:** Owner profile details, edit salon/personal info, language & theme settings, switch to Customer App, Sign Out.

### 8.3 Receptionist Workspace
- Locked to the receptionist's assigned branch.
- Dedicated live desk view for that branch:
  - Incoming **Pending Booking Requests** (for "Any barber" or non-smartphone barbers) with schedule impact check, barber assignment, **Accept**, **Suggest Time**, and **Reject**.
  - Live branch queue & today's appointments: **Seat**, **Edit**, **Complete Work** (amount + payment method), **No-Show**.
- Fixed bottom action footer showing assigned branch name + prominent green **Add Walk-in** button (multi-service `BottomSheet`).
- No access to owner financial dashboards or petty cash.

### 8.4 Barber Workspace
- Displays the logged-in barber's own branch, today's schedule, and personal earnings/commission summary.
- **Pending Requests** targeted specifically to this barber: shows schedule impact (`Free` / `Tight Gap` / `Conflict`), **Accept** (auto-shifts next booking if tight gap), **Suggest Time**, or **Reject**.
- **My Chair / Queue Today:** **Seat (In Chair)**, **Complete Work** (amount + Cash/Card/Transfer), **Edit**, **No-Show**.
- Fixed bottom action footer with **"My Chair Today"** label + primary blue **Add Walk-in** button.

---

## 9. Recommended `/mobile/src` Folder Structure

```text
mobile/
├── App.tsx
├── app.config.ts
├── assets/photos/                  # Bundled salon covers, auth hero, category & workspace photos
└── src/
    ├── config/
    │   └── app.ts                  # APP_NAME, APP_SLUG, SUPPORT_CONTACT
    ├── theme/
    │   ├── palette.ts              # Raw hex/rgba colours ONLY
    │   ├── colors.ts               # Semantic lightColors, darkColors, lightGradients, darkGradients
    │   └── ThemeProvider.tsx       # Light / Dark / System provider + React Navigation theme
    ├── i18n/
    │   ├── en.ts                   # English (source of truth)
    │   ├── si.ts                   # Sinhala (exact key parity)
    │   ├── ta.ts                   # Tamil (exact key parity)
    │   └── index.ts                # useT(), translate(), detectDeviceLanguage()
    ├── store/
    │   ├── settingsStore.ts        # Persisted language & theme preference
    │   └── mockAppStore.ts         # Complete interactive state + Sri Lankan seed data
    ├── utils/
    │   ├── bookingSlots.ts         # Today-only slots, >=1h lead time, FREE/TIGHT_GAP/CONFLICT engine
    │   ├── branchHours.ts          # Open/close schedule parser + manual override
    │   ├── format.ts               # LKR currency formatting ("Rs. 1,500")
    │   ├── location.ts             # GPS fetch/watch, reverse geocode, Haversine distance, presets
    │   ├── phone.ts                # Sri Lankan phone normalization
    │   └── reportDates.ts          # Date filters (TODAY, YESTERDAY, WEEK, MONTH, RANGE, custom)
    ├── components/
    │   └── AppText.tsx             # Theme-aware typography component
    ├── ui/                         # Complete reusable design system
    │   ├── index.ts
    │   ├── tokens.ts               # spacing, radius, typography, getShadow
    │   ├── photos.tsx              # AppImage + bundled photo constants & fallback resolver
    │   ├── StatusLabel.tsx         # StatusDotLabel, MetaTag, ServiceIconTile
    │   ├── LocationMapPicker.tsx   # Leaflet + OpenStreetMap WebView pin picker
    │   ├── BottomSheet.tsx
    │   ├── Button.tsx
    │   ├── Card.tsx
    │   ├── Chip.tsx
    │   ├── Dialog.tsx
    │   ├── DomainCards.tsx
    │   ├── EmptyState.tsx
    │   ├── Header.tsx
    │   ├── Input.tsx
    │   ├── ListItem.tsx
    │   ├── OptionCard.tsx
    │   ├── RatingBadge.tsx
    │   ├── Screen.tsx
    │   ├── SegmentedControl.tsx
    │   ├── Skeleton.tsx
    │   ├── Stepper.tsx
    │   ├── Toast.tsx
    │   └── haptics.ts
    ├── navigation/
    │   └── RootNavigator.tsx       # Hydrates settingsStore -> Splash -> InteractiveAppShell
    └── screens/
        └── interactive/
            ├── InteractiveAppShell.tsx
            ├── AuthFlowView.tsx
            ├── CustomerModeView.tsx
            ├── StaffWorkspacesView.tsx
            ├── OwnerDashboardCards.tsx
            ├── OwnerBranchAnalyticsModal.tsx
            ├── OwnerBarberDetailModal.tsx
            └── OwnerExpensesModal.tsx
```

---

## 10. Out of Scope (Do NOT Build in Phase 1 Frontend)

- Backend server, PostgreSQL database, or WebSockets (keep everything interactive via `mockAppStore.ts`).
- In-app online payments / payment gateways or QR code payments.
- Customer–barber chat.
- Future-date booking calendar (bookings are **today-only** with ≥ 1 hour lead time).
- Custom service categories (strictly **3 fixed tiers**: Standard, Special, Packages).
- Phase 2 features: TV Live Salon Board web page, SMS queue tracking web link, loyalty points, heat map analytics, Super Admin subscription billing, or sports/futsal venue screens.

---

## 11. Rebuild Instructions (Prompt Execution Guide)

If using this document as a prompt to build the app from scratch:
1. Initialize an Expo TypeScript app in `/mobile` and install all packages from **Section 2** using `npx expo install`.
2. Build the foundation first: `src/config/app.ts`, `src/theme/*`, `src/ui/tokens.ts`, `src/i18n/{en,si,ta,index}.ts`, and `src/store/settingsStore.ts`.
3. Build the core utilities (`bookingSlots.ts`, `branchHours.ts`, `location.ts`, `format.ts`, `phone.ts`, `reportDates.ts`) and UI kit (`src/ui/*`, including `StatusLabel.tsx`, `photos.tsx`, `LocationMapPicker.tsx`, `BottomSheet.tsx`, `Toast.tsx`).
4. Build `src/store/mockAppStore.ts` with all types, actions, business rules, and Sri Lankan demo seed data.
5. Build the interactive flows in order:
   - `AuthFlowView.tsx` (Splash, Sign In/Sign Up, OTP, Google Sheet, Quick Demo Login)
   - `InteractiveAppShell.tsx` (Top identity header + Workspace ↔ Customer switcher)
   - `CustomerModeView.tsx` (Explore nearest-first, 3-step Booking Modal, Salon Portfolio, Bookings with Suggested-time accept/cancel, Profile with inline Favourites & pending staff invites)
   - `StaffWorkspacesView.tsx` + `OwnerDashboardCards.tsx`, `OwnerBranchAnalyticsModal.tsx`, `OwnerBarberDetailModal.tsx`, `OwnerExpensesModal.tsx` (Owner Dashboard/Desk/Branches/Catalog & Team/Profile, Receptionist Desk, Barber Chair & Schedule).
6. Verify TypeScript (`npx tsc --noEmit`) has zero errors, zero hard-coded colours, zero hard-coded strings, exact key parity across `en.ts`/`si.ts`/`ta.ts`, and full Light + Dark mode legibility.
