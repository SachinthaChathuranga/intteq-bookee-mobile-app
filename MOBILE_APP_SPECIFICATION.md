# Bookee Mobile App — Functionality & Feature Specification Document

> **App Name**: BarberQ / Bookee (configured via `src/config/app.ts`)  
> **Source of Truth**: [SPEC.md](./SPEC.md) & [AGENTS.md](./AGENTS.md)  
> **Target Surface**: Expo (React Native / TypeScript) iOS & Android  
> **Target Audience**: Product Managers, Developers, QA Engineers, Operations, and Business Stakeholders.

---

## 1. Executive Summary & Core Concept

**Bookee** is a multi-role queue and appointment booking platform. 
- **Phase 1 Focus**: Hair salons and barbershops (handling physical walk-ins, digital bookings, barber queues, commissions, shifts, and cash/expense management).
- **Core Architecture**: The backend and data domain model are built generic (`Business` with `type: SALON`, later extensible to `SPORTS_VENUE` or healthcare). All salon-specific queues, barber commissions, and floor logic are isolated in salon modules (`features/salon/*` on mobile and `modules/salon/*` on backend).
- **Unified App Model**: Every user (Customer, Barber, Receptionist, Salon Owner, and Super Admin) downloads and logs into the exact same application. Every user defaults into the **Customer experience**. Users with elevated staff roles toggle between their workspaces seamlessly via **Profile → My Workspaces**.

---

## 2. Technical Stack & Conventions

| Layer | Technology | Key Details & Rules |
|---|---|---|
| **Framework** | Expo (React Native) | Managed workflow, SDK ~58, TypeScript strict |
| **Navigation** | React Navigation 7 | Native Stack + Bottom Tabs per workspace |
| **Data Fetching / State** | TanStack Query + Zustand | Optimistic updates, cache invalidation, persistent auth store |
| **Realtime / Push** | WebSockets + Expo Notifications | Live queue counter, turn reminders, shift announcements |
| **SMS / Auth** | Phone + OTP | SMS delivered via **notify.lk** (`94XXXXXXXXX` format). Fixed OTP `123456` for dev test numbers |
| **Theming** | Semantic Theme Engine | Light / Dark / System modes. All colors defined in `palette.ts` and `colors.ts` (Primary: Blue) |
| **Localization** | i18n (`en`, `si`, `ta`) | English (source of truth), Sinhala, Tamil with 100% key parity |
| **Currency** | Sri Lankan Rupee (LKR) | Formatted as `Rs. 500` |

---

## 3. App Navigation & Role Architecture

```mermaid
flowchart TD
    Splash[Splash Screen] --> Lang[Language Select\nsi / ta / en]
    Lang --> Login[Phone Login + OTP Auth]
    Login --> CustApp[Customer App\nEvery user lands here]
    
    CustApp --> Profile[Profile Screen]
    Profile --> Workspaces{My Workspaces\nStaff Only}
    
    Workspaces -->|Owner Role| OwnerWS[Owner Workspace\nMulti-branch, Financials, Live Floor]
    Workspaces -->|Barber Role| BarberWS[Barber Workspace\nQueue, Shift, Appointments, Earnings]
    Workspaces -->|Receptionist Role| RecepWS[Receptionist Workspace\nLive Floor, Walk-Ins, Availability]
    Workspaces -->|Super Admin| AdminWS[Super Admin Workspace\nAccount Controls]
    
    OwnerWS -->|Back to customer app| CustApp
    BarberWS -->|Back to customer app| CustApp
    RecepWS -->|Back to customer app| CustApp
    AdminWS -->|Back to customer app| CustApp
```

---

## 4. Feature Specifications by Role & Workspace

### 4.1 Onboarding & Authentication (Shared)

1. **Splash & Session Bootstrap**: Checks for stored secure refresh tokens; verifies auth status silently on start.
2. **Language Selection**:
   - First-run language selection screen before login.
   - Supported languages: Sinhala (`si`), Tamil (`ta`), English (`en`).
   - Can be re-configured anytime inside Customer Profile.
3. **Phone Number + OTP Login**:
   - Phone is the identity (E.164 normalized: `947XXXXXXXX`).
   - Fixed OTP `123456` configured for development accounts (`0770000100` - `0770000500`).
   - Rate-limited and HMAC hashed with OTP expiry (5 min).
4. **Lightweight Profile Claiming**:
   - Verified walk-ins entered by a receptionist automatically link their service history when they later install the app and verify the same phone number.

---

### 4.2 Customer Experience

| Screen | Core Capabilities |
|---|---|
| **Home Screen** | • Search bar for salons/barbers<br>• Active live queue card (if currently in a queue)<br>• Upcoming appointments summary<br>• Favourite salons and barbers quick-access |
| **Explore / Search** | • List of salons with distance and status<br>• Filter by branch/location<br>• Real-time working hours and open/closed indicators |
| **Salon & Barber Details** | • Address, contact details, open hours<br>• Services list with prices and estimated durations<br>• On-shift status for all staff barbers<br>• Barber profile with bio, rating (1–5 stars), and review count |
| **Booking & Queue Entry** | • Choose preferred Barber OR select **"Any Barber"** (General Queue)<br>• Multi-service selection with dynamic total price and estimated duration<br>• Slot selection: **"Now"** (joins live queue) vs **"Future"** (books scheduled appointment)<br>• Auto-assignment algorithm assigns lowest-booked eligible barber for appointments |
| **Wait Screen (Live Queue)** | • Real-time queue position ("X people ahead of you")<br>• Dynamic estimated wait time ("~N min")<br>• Live serving barber details (or notification when general customer is picked up)<br>• One-tap "Leave Queue" prior to being called |
| **Appointments Screen** | • Tabbed view: Upcoming vs Past appointments<br>• Reschedule slot picker<br>• Cancel appointment with automated push confirmation |
| **Profile & Settings** | • User details & editable name<br>• Language switcher (English / Sinhala / Tamil)<br>• Theme selector (Light / Dark / System Default)<br>• **"My Workspaces"** section (visible only if user has staff roles) |

---

### 4.3 Barber Workspace

| Screen | Core Capabilities |
|---|---|
| **My Queue (Home)** | • **Shift Control**: Start Shift (opens queue), Pause (lunch/break), End Shift<br>• **Unified Queue List**: Shows direct personal queue + eligible General Queue entries<br>• **Call Next**: Picks earliest-joined eligible customer (row-locked in DB)<br>• **Reorder Queue**: Drag/move queue entries to accommodate urgent arrivals<br>• **Mark No-Show / Cancel**: Handles unattended appointments or missed calls<br>• Branch switcher (if assigned to multiple branches) |
| **Complete Service Modal** | • Editable final amount (pre-filled with service price sum)<br>• Payment method selection: `CASH`, `CARD`, `TRANSFER`<br>• Optional tip recording<br>• Barber notes on customer (retrieved on customer's next visit)<br>• Automatically triggers review request to customer |
| **End Shift & Reassignment** | • **Strict Safety Rule**: Shift cannot end while customers are `WAITING`<br>• Customer Reassignment: Move waiting customers to another on-shift barber with original join timestamp preserved<br>• Phone dialer action & push "Request to cancel" notice if no alternative barbers are on shift |
| **Today's Appointments** | • Chronological list of confirmed appointments for today<br>• One-tap "Mark Arrived" to seamlessly transition customer into live queue |
| **Earnings & Commission** | • Today's earnings breakdown (services, tips, commission earned)<br>• Historical earnings (Day / Week / Month)<br>• Payout tracking (Advance / Partial / Daily) and balance due from owner |

---

### 4.4 Receptionist Workspace

| Screen | Core Capabilities |
|---|---|
| **Live Floor (Home)** | • Unified branch queue dashboard showing all barbers side-by-side<br>• Real-time status of each barber: Current customer in chair, waiting count, wait time<br>• General Queue list (customers awaiting any available barber)<br>• Manual assignment: Move customer from General Queue directly to a specific barber |
| **Add Walk-In** | • **Anonymous Walk-In**: Generates daily branch token (e.g. `W-01`, `W-02`) told verbally<br>• **Verified Walk-In**: Captures customer mobile number to build lightweight profile<br>• Select services and barber preference (Specific Barber vs General Queue)<br>• Estimated wait calculation shown immediately upon confirmation |
| **Barber Availability** | • Time-slot checker across all branch barbers to assist walk-in or telephone inquiries |

---

### 4.5 Salon Owner Workspace

| Screen | Core Capabilities |
|---|---|
| **Income Dashboard (Home)** | • Aggregated income: Today, This Week, This Month<br>• Per-barber revenue & commission breakdown<br>• Multi-branch switcher dropdown |
| **Live Floor Monitor** | • In-app real-time branch monitor showing all chairs, barber queues, and floor bottlenecks |
| **Branch Management** | • Create and edit branches (address, phone, geolocation coordinates)<br>• Working hours configuration (per-day open/close times, closed toggles) |
| **Services & Pricing** | • Branch-specific service catalog (name, price in LKR, duration in minutes)<br>• Active/inactive toggling |
| **Barber Management** | • Invite barbers via phone number or 6-digit invite code<br>• Configure commission model: Percentage (e.g. 40%) or Fixed amount (Rs.)<br>• View live shift state, shift logs, and record barber payout transactions |
| **Petty Cash & Expenses** | • Opening petty cash entry at day start<br>• Expense logging with categories (*Tea/Refreshments, Electricity/Utilities, Supplies, Other*)<br>• Auto-calculated closing petty cash: `Opening + Cash Income - Expenses`<br>• Carryover closing balance to next day's opening |
| **Transactions & Export** | • Filterable transaction logs (by date, payment method, barber)<br>• Export earnings reports to CSV / PDF |

---

### 4.6 Super Admin Workspace

| Screen | Core Capabilities |
|---|---|
| **Platform Accounts** | • Global directory of Salon Owners, Salons, and Branches<br>• Account status toggling: `Active` / `Suspended`<br>• Switch back to Customer App anytime |

---

## 5. End-to-End Feature Matrix & Status Sheet

| Milestone / Area | Feature | Role | Backend API / Realtime | Mobile UI Screen | Status |
|---|---|---|---|---|:---:|
| **M1: Foundation** | Phone + OTP Authentication | All | `POST /auth/otp/request`<br>`POST /auth/otp/verify` | `PhoneLoginScreen`<br>`OtpScreen` | ✅ |
| **M1: Foundation** | Session Bootstrap & Refresh | All | `POST /auth/refresh`<br>`GET /me` | `SplashScreen`<br>`RootNavigator` | ✅ |
| **M1: Foundation** | Tri-lingual Localization | All | User language preference sync | `LanguageSelectScreen`<br>`i18n/{en,si,ta}.ts` | ✅ |
| **M1: Foundation** | Semantic Theming | All | Theme preference sync | `src/theme/colors.ts`<br>`palette.ts` | ✅ |
| **M2: App Modes** | Customer Shell & Home | Customer | `GET /salon/salons`<br>`GET /salon/salons/:id` | `HomeScreen`<br>`ExploreScreen` | ✅ |
| **M2: App Modes** | Workspace Switcher | Staff | `GET /me/roles` | `ProfileScreen`<br>`My Workspaces Modal` | ✅ |
| **M3: Owner Setup** | Branch CRUD & Hours | Owner | `GET/POST/PATCH /owner/branches`<br>`/working-hours` | `BranchListScreen`<br>`BranchEditScreen` | ✅ |
| **M3: Owner Setup** | Branch Services & Prices | Owner | `GET/POST/PATCH /owner/branches/:id/services` | `ServiceListScreen`<br>`ServiceEditScreen` | ✅ |
| **M3: Owner Setup** | Barber Invite & Commission | Owner | `POST /owner/branches/:id/barbers/invite` | `BarberListScreen`<br>`InviteBarberScreen` | ✅ |
| **M4: Barber Flow** | Start / Pause / End Shift | Barber | `POST /salon/barber/shift/{start,pause,end}` | `BarberHomeScreen`<br>`EndShiftScreen` | ✅ |
| **M4: Barber Flow** | Barber Personal Queue | Barber | `GET /salon/barber/queue` | `BarberHomeScreen` | ✅ |
| **M4: Barber Flow** | Call Next & Complete | Barber | `POST /salon/barber/queue/call-next`<br>`/complete` | `BarberHomeScreen`<br>`CompleteServiceModal` | ✅ |
| **M4: Barber Flow** | Queue Reorder & No-Show | Barber | `POST /salon/barber/queue/reorder`<br>`/no-show` | `BarberHomeScreen` | ✅ |
| **M5: Queue & Walk-In**| General Queue (Late Assign) | Shared | DB transaction row lock on pickup | `BarberHomeScreen`<br>`ReceptionistHomeScreen` | ✅ |
| **M5: Queue & Walk-In**| Add Walk-In (Anon / Verified)| Receptionist / Barber | `POST /salon/branches/:id/walk-ins` | `AddWalkInScreen`<br>`WalkInSuccessModal` | ✅ |
| **M5: Queue & Walk-In**| Live Floor Overview | Receptionist / Owner | `GET /salon/branches/:id/live-floor` | `ReceptionistHomeScreen`<br>`OwnerLiveFloorScreen` | ✅ |
| **M5: Queue & Walk-In**| Time-Slot Availability | Receptionist | `GET /salon/branches/:id/availability` | `ReceptionistAvailabilityScreen` | ✅ |
| **M6: Customer Queue** | Customer Live Queue & Wait | Customer | `POST /salon/branches/:id/queue/join`<br>`/leave` | `BookingScreen`<br>`CustomerWaitScreen` | ✅ |
| **M6: Customer Queue** | Real-time Wait Time Calc | Customer | Algorithm (§6.5): remaining work / active barbers | `CustomerWaitScreen` | ✅ |
| **M7: Appointments** | Instant Booking & Auto-Assign| Customer | `POST /salon/branches/:id/appointments` | `BookingScreen` | ✅ |
| **M7: Appointments** | Reschedule & Cancel | Customer | `POST /salon/appointments/:id/{cancel,reschedule}` | `AppointmentsScreen` | ✅ |
| **M7: Appointments** | Barber Appointments & Arrival| Barber | `GET /salon/barber/appointments`<br>`/arrive` | `BarberAppointmentsScreen` | ✅ |
| **M8: Notifications** | Push Token Registration | All | `POST /notifications/token` | Device token registration hook | ✅ |
| **M8: Notifications** | Turn Coming Up & Next Push | Customer | WebSocket broadcast + Expo push | System push service | ✅ |
| **M8: Notifications** | Shift End Reassignment Push | Customer | WebSocket broadcast + Expo push | System push service | ✅ |
| **M8: Notifications** | Appointment Reminders (1h) | Customer | Background interval reminder job | System push service | ✅ |
| **M9: Financials** | Barber Earnings & Payouts | Barber / Owner | `GET /salon/barber/earnings` | `BarberHomeScreen` | 🟡 (In Progress) |
| **M9: Financials** | Petty Cash & Day Balancing | Owner | Formulas (§4.1): Opening + Cash Inc - Exp | Owner Dashboard | 🟡 (In Progress) |
| **M10: Reports** | Analytics & Export (PDF/CSV)| Owner | Aggregations & report downloads | Owner Reports tab | 🟡 (Planned) |
| **M11: Reviews & Admin**| Rating & Review (1–5 Stars) | Customer | `POST /salon/reviews` | Review modal | 🟡 (Planned) |
| **M11: Reviews & Admin**| Customer Notes | Barber | Post-service note attachment | Complete Service Modal | ✅ |
| **M11: Reviews & Admin**| Super Admin Accounts View | Admin | `GET /admin/accounts` | `AdminHomeScreen` | ✅ |

---

## 6. Seed Accounts & Quick Testing Reference

| Role | Name | Phone Number | OTP | Default Workspace Access |
|---|---|---|:---:|---|
| **Customer** | Nimal | `0770000100` | `123456` | Customer app only |
| **Owner** | Kasun | `0770000200` | `123456` | Kasun's Salon (Colombo & Kandy branches) |
| **Barber** | Amal | `0770000300` | `123456` | Barber at Colombo & Kandy (40% commission) |
| **Receptionist** | Saman | `0770000400` | `123456` | Receptionist at Colombo branch |
| **Super Admin**| Admin | `0770000500` | `123456` | Platform Super Admin |

