# Bookee Mobile App — Screen-by-Screen Reference Guide

> **Project**: Bookee / BarberQ Mobile Application  
> **Framework**: Expo SDK 58 (React Native / TypeScript)  
> **Source Directory**: `mobile/src/screens/`  
> **Target Audience**: Product Managers, Developers, Designers, and QA Testers  

This document details every screen and modal in the application, explaining:
1. **Purpose & User Persona**
2. **Key UI Components & User Interactions**
3. **API & Realtime Connections**
4. **Validation, Edge Cases & Business Rules**

---

## Table of Contents

- [1. Authentication & Onboarding Flow](#1-authentication--onboarding-flow)
  - [1.1 SplashScreen](#11-splashscreen)
  - [1.2 LanguageSelectScreen](#12-languageselectscreen)
  - [1.3 PhoneLoginScreen](#13-phoneloginscreen)
  - [1.4 OtpScreen](#14-otpscreen)
  - [1.5 NameScreen](#15-namescreen)
- [2. Customer Experience Screens](#2-customer-experience-screens)
  - [2.1 HomeScreen](#21-homescreen)
  - [2.2 ExploreScreen](#22-explorescreen)
  - [2.3 BookingScreen](#23-bookingscreen)
  - [2.4 CustomerWaitScreen](#24-customerwaitscreen)
  - [2.5 AppointmentsScreen](#25-appointmentsscreen)
  - [2.6 ProfileScreen](#26-profilescreen)
- [3. Barber Workspace Screens](#3-barber-workspace-screens)
  - [3.1 BarberHomeScreen (My Queue & Shifts)](#31-barberhomescreen-my-queue--shifts)
  - [3.2 CompleteServiceModal](#32-completeservicemodal)
  - [3.3 EndShiftScreen (Reassignment Guard)](#33-endshiftscreen-reassignment-guard)
  - [3.4 BarberAppointmentsScreen](#34-barberappointmentsscreen)
- [4. Receptionist Workspace Screens](#4-receptionist-workspace-screens)
  - [4.1 ReceptionistHomeScreen (Live Floor & Queues)](#41-receptionisthomescreen-live-floor--queues)
  - [4.2 AddWalkInScreen](#42-addwalkinscreen)
  - [4.3 WalkInSuccessModal](#43-walkinsuccessmodal)
  - [4.4 ReceptionistAvailabilityScreen](#44-receptionistavailabilityscreen)
- [5. Salon Owner Workspace Screens](#5-salon-owner-workspace-screens)
  - [5.1 OwnerHomeScreen (Income Dashboard)](#51-ownerhomescreen-income-dashboard)
  - [5.2 OwnerLiveFloorScreen](#52-ownerlivefloorscreen)
  - [5.3 BranchListScreen & BranchEditScreen](#53-branchlistscreen--brancheditscreen)
  - [5.4 ServiceListScreen & ServiceEditScreen](#54-servicelistscreen--serviceeditscreen)
  - [5.5 BarberListScreen & InviteBarberScreen](#55-barberlistscreen--invitebarberscreen)
- [6. Super Admin Workspace](#6-super-admin-workspace)
  - [6.1 AdminHomeScreen](#61-adminhomescreen)

---

## 1. Authentication & Onboarding Flow

### 1.1 SplashScreen
- **File**: `mobile/src/screens/SplashScreen.tsx`
- **User**: All users launching the app.
- **Purpose**: Displays the brand logo/placeholder mark while the app hydrates local settings and attempts silent session restoration.
- **Key Actions**:
  - Automatically invokes `bootstrapAuth()`.
  - Reads stored refresh token from `expo-secure-store`.
  - Calls `GET /me` (or refreshes session via `POST /auth/refresh`).
- **Routing**:
  - If language is not set → navigates to `LanguageSelectScreen`.
  - If no session or refresh token expired → navigates to `PhoneLoginScreen`.
  - If logged in but user has no profile name → navigates to `NameScreen`.
  - If authenticated → enters Customer App (or the previously selected workspace).

---

### 1.2 LanguageSelectScreen
- **File**: `mobile/src/screens/LanguageSelectScreen.tsx`
- **User**: First-time users or existing users changing languages via Profile.
- **Purpose**: Establishes user's preferred language before encountering login text.
- **UI Elements**:
  - Title: *Choose Language / භාෂාව තෝරන්න / மொழியைத் தேர்ந்தெடுக்கவும்*
  - Language buttons:
    - **සිංහල (Sinhala - `si`)**
    - **தமிழ் (Tamil - `ta`)**
    - **English (`en`)**
  - Highlighted badge for device-detected language (`detectDeviceLanguage()`).
- **Storage**: Updates `useSettingsStore` and persists to device storage.

---

### 1.3 PhoneLoginScreen
- **File**: `mobile/src/screens/PhoneLoginScreen.tsx`
- **User**: All unauthenticated users.
- **Purpose**: Initiates phone authentication via SMS OTP.
- **UI Elements**:
  - App Title & Subtitle.
  - Phone input field (`+94` prefix support, formatted Sri Lankan numbers).
  - "Send Code" action button.
- **Logic & Validation**:
  - Validates format via `isValidSlMobile(phone)` (accepts `07X...`, `+947X...`, `947X...`).
  - Calls `POST /auth/otp/request`.
  - Development bypass: Test phone numbers (`0770000100` to `0770000500`) do not incur SMS provider costs.
- **Navigation**: Transitions to `OtpScreen` with normalized phone parameter.

---

### 1.4 OtpScreen
- **File**: `mobile/src/screens/OtpScreen.tsx`
- **User**: Users verifying their phone number.
- **Purpose**: Validates the 6-digit OTP code sent via SMS.
- **UI Elements**:
  - Target phone indicator.
  - 6-digit numeric input with auto-focus.
  - Countdown timer for "Resend Code" (60s cooldown).
  - Submit button with loading state.
- **Logic & Validation**:
  - Calls `POST /auth/otp/verify`.
  - For development test accounts, fixed OTP is `123456`.
  - Stores access token in memory (`authStore`) and refresh token in secure storage.
  - Checks `isNewUser` flag returned from backend.

---

### 1.5 NameScreen
- **File**: `mobile/src/screens/NameScreen.tsx`
- **User**: Newly registered users whose profile has no display name.
- **Purpose**: Captures first/last name for service receipts, queue tickets, and customer identification.
- **UI Elements**:
  - Name text input.
  - "Continue" button.
- **Logic**: Calls `PATCH /me` with `{ name }` and unlocks root navigation to the Customer App.

---

## 2. Customer Experience Screens

### 2.1 HomeScreen
- **File**: `mobile/src/screens/customer/HomeScreen.tsx`
- **User**: Every customer (and staff members acting as customers).
- **Purpose**: Main hub for finding nearby salons, checking live queue status, and quick-booking appointments.
- **UI Elements**:
  - **Header**: Salutation, customer name, and notification indicator.
  - **Live Queue Card** (conditional): Displays if the customer is currently in a branch queue ("Position #2", "Est. wait 15 min", "View Wait Status").
  - **Upcoming Appointment Banner**: Shows time, barber name, and salon address.
  - **Search & Filter Bar**: Instant search query for salons by name or location.
  - **Favourites Carousel**: Quick access cards for favorited barbers and salons.
  - **Nearby Salons List**: Cards showing salon name, address, working hours status (`Open` / `Closed`), and current queue length.
- **Interactions**:
  - Pull-to-refresh to reload nearby queues and availability.
  - Tap salon card → navigates to `ExploreScreen` / salon details.
  - Tap queue card → navigates to `CustomerWaitScreen`.

---

### 2.2 ExploreScreen
- **File**: `mobile/src/screens/customer/ExploreScreen.tsx`
- **User**: Customers discovering salons and barbers.
- **Purpose**: Search, filter, and view in-depth details of a salon branch before booking.
- **UI Elements**:
  - Search input with clear button.
  - Salon branch list with distance calculation.
  - Branch details view:
    - Address, phone number, and directions.
    - Working hours schedule per day.
    - Service catalog (Haircut, Beard Trim, Combo, etc.) with prices in LKR and durations.
    - Staff Barbers section with live shift indicators (Green dot = "On Shift Now", Gray = "Not Working Today").
    - Barber rating star score and review counts.
  - Primary Action Button: "Book Service / Join Queue".

---

### 2.3 BookingScreen
- **File**: `mobile/src/screens/customer/BookingScreen.tsx`
- **User**: Customers joining a live queue or booking a future slot.
- **Purpose**: Step-by-step booking configuration.
- **Flow & Steps**:
  1. **Barber Selection**:
     - Customer selects a specific barber **OR** taps **"Any Barber"** (General Queue).
  2. **Service Selection**:
     - Multi-select checkboxes for services.
     - Live footer updates: Total Price (`Rs. 800`) and Total Duration (`45 min`).
  3. **Time Selection**:
     - **"Now" (Live Queue)**: Joins the branch live queue immediately.
     - **"Future" (Scheduled Appointment)**: Shows available time slots for today or upcoming dates.
- **Backend Calls**:
  - For "Now": `POST /salon/branches/:branchId/queue/join`.
  - For "Future": `POST /salon/branches/:branchId/appointments`. If "Any Barber" was chosen, backend automatically assigns the eligible barber with the lightest schedule and returns the barber's name.
- **Navigation**: Directs to `CustomerWaitScreen` (for live queues) or `AppointmentsScreen` (for future bookings).

---

### 2.4 CustomerWaitScreen
- **File**: `mobile/src/screens/customer/CustomerWaitScreen.tsx`
- **User**: Customers waiting in a live queue (remotely or inside the salon).
- **Purpose**: Real-time waiting room showing queue progress and turn notifications.
- **UI Elements**:
  - **Large Position Indicator**: "You are #2 in line".
  - **Estimated Wait Clock**: Dynamic calculation (e.g., "~18 min").
  - **Serving Barber Card**: Shows name and photo of the barber (or "Any available barber" until called).
  - **Selected Services Summary**: Services and estimated total cost.
  - **"Leave Queue" Action**: Red outline button to withdraw before being called.
- **Realtime Updates**:
  - Connected via WebSocket to branch events (`QUEUE_UPDATED`, `CUSTOMER_CALLED`).
  - Triggers push notifications: "You are next — please make your way to the salon".

---

### 2.5 AppointmentsScreen
- **File**: `mobile/src/screens/customer/AppointmentsScreen.tsx`
- **User**: Customers tracking booked services.
- **Purpose**: View, reschedule, or cancel upcoming and historical appointments.
- **UI Elements**:
  - **Tabs**: "Upcoming" vs "Past History".
  - **Appointment Card**:
    - Salon & Branch name.
    - Date & start/end time.
    - Assigned barber name.
    - Services list & total amount.
    - Status badge: `CONFIRMED`, `ARRIVED`, `COMPLETED`, `CANCELLED`.
  - **Actions**:
    - **"Reschedule"**: Opens slot picker to select a new date/time (`POST /salon/appointments/:id/reschedule`).
    - **"Cancel Appointment"**: Confirmation prompt followed by cancellation (`POST /salon/appointments/:id/cancel`).

---

### 2.6 ProfileScreen
- **File**: `mobile/src/screens/customer/ProfileScreen.tsx`
- **User**: All app users.
- **Purpose**: Manage personal preferences, view history, and toggle into staff workspaces.
- **UI Elements**:
  - User avatar placeholder, name, and phone number.
  - **"My Workspaces" (Staff only)**:
    - Lists all roles held by user (e.g. `Owner - Kasun's Salon`, `Barber - Kasun's Salon (Colombo)`, `Receptionist - Kasun's Salon`).
    - Tapping switches active workspace navigation stack immediately.
  - **Settings**:
    - Language switcher (English / Sinhala / Tamil).
    - Theme selector (Light / Dark / System).
  - Support contact button and app version information.
  - Logout action (invalidates refresh tokens).

---

## 3. Barber Workspace Screens

### 3.1 BarberHomeScreen (My Queue & Shifts)
- **File**: `mobile/src/screens/workspaces/BarberHomeScreen.tsx`
- **User**: Barber staff members.
- **Purpose**: Operational command center for a barber chair during their workday.
- **Core Features**:
  1. **Shift State Bar**:
     - Status: `NOT_STARTED`, `ACTIVE`, or `PAUSED`.
     - Controls: "Start Shift", "Pause" (lunch/break), "End Shift".
  2. **Chair Monitor (Serving Customer)**:
     - Shows current customer in chair, services being rendered, and start time.
     - Action: **"Complete Service"** (opens modal).
  3. **Queue List**:
     - Combines customers who specifically requested this barber **PLUS** eligible customers from the branch **General Queue**.
     - Display: Token/Name, services, estimated duration.
     - Actions:
       - **"Call Next"**: Atomically locks and pulls the next waiting customer.
       - **"No-Show"**: Removes unattended customer from the queue.
       - Reorder: Adjusts order for urgent arrivals.
  4. **Quick Actions**:
     - "Add Walk-In" button to directly queue a customer standing in front of the barber.

---

### 3.2 CompleteServiceModal
- **File**: `mobile/src/screens/workspaces/CompleteServiceModal.tsx`
- **User**: Barber concluding a service.
- **Purpose**: Logs payment, commissions, tips, and optional customer hair/style preferences.
- **UI Elements**:
  - Service price summary (editable if extra services were performed).
  - Tip input field.
  - Payment Method Selector:
    - **Cash** (increments petty cash drawer).
    - **Card**.
    - **Bank Transfer**.
  - **Customer Note Box**: Allows barber to record notes (e.g., "Prefers fade #2, no razor on neck"). This note auto-appears the next time the customer sits in this barber's chair.
  - "Confirm & Complete" button (`POST /salon/barber/queue/complete`).

---

### 3.3 EndShiftScreen (Reassignment Guard)
- **File**: `mobile/src/screens/workspaces/EndShiftScreen.tsx`
- **User**: Barber trying to end their shift.
- **Purpose**: Enforces SPEC §4.2 safety rules—**a barber cannot leave while customers are still waiting in their queue**.
- **Mechanics**:
  - Checks if barber's queue has waiting customers.
  - If empty: Shift ends cleanly.
  - If customers are waiting:
    - Displays waiting customers list.
    - **Reassign Option**: Move customers to another active on-shift barber (maintains original join time; sends customer a push notice).
    - **"Request to Cancel"**: Sends customer a polite push notification / SMS requesting them to reschedule or leave queue.
    - "Call Customer" dialer button.
    - End Shift button remains disabled until 0 customers are `WAITING`.

---

### 3.4 BarberAppointmentsScreen
- **File**: `mobile/src/screens/workspaces/BarberAppointmentsScreen.tsx`
- **User**: Barber.
- **Purpose**: Schedule of bookings assigned to this barber for today and upcoming dates.
- **UI Elements**:
  - Date selector.
  - Time-ordered appointments cards (Customer name, phone, services, time window).
  - Action: **"Mark Arrived"** (immediately injects customer into the live queue for chair pickup).

---

## 4. Receptionist Workspace Screens

### 4.1 ReceptionistHomeScreen (Live Floor & Queues)
- **File**: `mobile/src/screens/workspaces/ReceptionistHomeScreen.tsx`
- **User**: Front-desk receptionist (and barbers managing the floor).
- **Purpose**: Full salon floor visibility across all barber chairs and waiting areas.
- **UI Elements**:
  - **Branch Stats Banner**: Active barbers count, total waiting, general wait time.
  - **Barber Chairs Carousel / Grid**:
    - Barber photo, name, and shift status (`Serving`, `Available`, `Paused`, `Off Shift`).
    - Customer currently in chair and current service elapsed time.
    - Personal queue length for that barber.
  - **General Queue Section**: Customers who selected "Any Barber" waiting for the next available chair.
  - **Direct Assignment**: Ability to manually assign a general queue ticket to a specific barber.
  - Bottom Action: Large floating **"+ Add Walk-In"** button.

---

### 4.2 AddWalkInScreen
- **File**: `mobile/src/screens/workspaces/AddWalkInScreen.tsx`
- **User**: Receptionist or barber.
- **Purpose**: Creates queue tickets for customers who walk through the physical front door.
- **Options & Modes**:
  1. **Mode**:
     - **Anonymous Walk-In**: Generates daily sequential token (`W-01`, `W-02`...) told verbally to the customer.
     - **Verified Walk-In**: Captures phone number and customer name. Links to or creates a lightweight customer profile.
  2. **Barber Assignment**:
     - "Any Barber" (General Queue) or pick a specific on-shift barber.
  3. **Services**:
     - Select one or more services.
- **Submission**: Calls `POST /salon/branches/:branchId/walk-ins` and presents `WalkInSuccessModal`.

---

### 4.3 WalkInSuccessModal
- **File**: `mobile/src/screens/workspaces/WalkInSuccessModal.tsx`
- **User**: Receptionist / Customer.
- **Purpose**: Visual confirmation of the walk-in ticket to show or read out to the customer.
- **UI Elements**:
  - Large token number (e.g. **W-04**).
  - Customer / Walk-in name.
  - Assigned barber (or "General Queue").
  - Estimated wait duration in minutes.
  - "Done / Next Walk-In" button.

---

### 4.4 ReceptionistAvailabilityScreen
- **File**: `mobile/src/screens/workspaces/ReceptionistAvailabilityScreen.tsx`
- **User**: Receptionist.
- **Purpose**: Quick timeline grid showing which barbers are available at what time slots to handle phone or front-desk booking inquiries.

---

## 5. Salon Owner Workspace Screens

### 5.1 OwnerHomeScreen (Income Dashboard)
- **File**: `mobile/src/screens/workspaces/OwnerHomeScreen.tsx`
- **User**: Salon Owner.
- **Purpose**: High-level financial health and business operational overview.
- **UI Elements**:
  - **Branch Switcher**: Dropdown selector to switch between multiple branches (e.g. *Colombo 03* vs *Kandy*).
  - **Income Overview Cards**:
    - Today's Income (LKR).
    - This Week's Revenue.
    - This Month's Revenue.
  - **Per-Barber Revenue Breakdown**: Table showing cuts completed, revenue generated, and commission liability per barber.
  - **Petty Cash Card**:
    - Opening Petty Cash.
    - Cash collected today.
    - Recorded expenses.
    - Estimated closing drawer balance: `Opening + Cash Revenue - Expenses`.

---

### 5.2 OwnerLiveFloorScreen
- **File**: `mobile/src/screens/workspaces/OwnerLiveFloorScreen.tsx`
- **User**: Salon Owner.
- **Purpose**: Remote live surveillance of all barber stations in the selected branch without needing receptionist controls.

---

### 5.3 BranchListScreen & BranchEditScreen
- **Files**:
  - `mobile/src/screens/workspaces/BranchListScreen.tsx`
  - `mobile/src/screens/workspaces/BranchEditScreen.tsx`
- **User**: Salon Owner.
- **Purpose**: Multi-location branch setup and configuration.
- **Capabilities**:
  - View all branches under the owner's business account.
  - Add new branch / edit existing branch:
    - Branch Name & Address.
    - Phone number.
    - Geolocation Coordinates (latitude / longitude) for customer distance calculations.
    - Per-day working hours (open time, close time, closed day toggles).

---

### 5.4 ServiceListScreen & ServiceEditScreen
- **Files**:
  - `mobile/src/screens/workspaces/ServiceListScreen.tsx`
  - `mobile/src/screens/workspaces/ServiceEditScreen.tsx`
- **User**: Salon Owner.
- **Purpose**: Manage the service menu and pricing per branch.
- **Fields**:
  - Service Name (e.g. Haircut, Fade, Shave, Beard Trim, Facial).
  - Price in Sri Lankan Rupees (LKR).
  - Estimated Duration in minutes (drives queue wait-time calculations).
  - Active/Inactive visibility toggle.

---

### 5.5 BarberListScreen & InviteBarberScreen
- **Files**:
  - `mobile/src/screens/workspaces/BarberListScreen.tsx`
  - `mobile/src/screens/workspaces/InviteBarberScreen.tsx`
- **User**: Salon Owner.
- **Purpose**: Staff recruitment, commission structure, and status management.
- **Capabilities**:
  - Roster of all barbers attached to the branch with current status (On shift / Off shift).
  - **Invite Barber**:
    - Enter barber phone number or generate a 6-digit invite code.
    - Set commission rate:
      - **Percentage** (e.g. `40%`).
      - **Fixed Amount** (e.g. `Rs. 250` per cut).
  - Deactivate / Remove barber from branch.

---

## 6. Super Admin Workspace

### 6.1 AdminHomeScreen
- **File**: `mobile/src/screens/workspaces/AdminHomeScreen.tsx`
- **User**: INTTEQ Platform Super Admins (`0770000500`).
- **Purpose**: Global platform oversight.
- **UI Elements**:
  - Directory of all registered business accounts and salon owners.
  - Active branches count.
  - Account status toggle: `Active` / `Suspended`.
  - Fast return button to Customer mode.

---

## 7. Screen & Route Navigation Mapping Summary

| Screen Component | Route Name | Parent Navigator | Roles Permitted |
|---|---|---|---|
| `SplashScreen` | `Splash` | Root (State driven) | Public |
| `LanguageSelectScreen` | `LanguageSelect` | `RootNavigator` | Public |
| `PhoneLoginScreen` | `PhoneLogin` | `RootNavigator` | Public |
| `OtpScreen` | `Otp` | `RootNavigator` | Public |
| `NameScreen` | `Name` | `RootNavigator` | Authed (Incomplete profile) |
| `HomeScreen` | `Home` | `CustomerTabNavigator` | All (Customer default) |
| `ExploreScreen` | `Explore` | `CustomerTabNavigator` | All (Customer default) |
| `AppointmentsScreen` | `Appointments` | `CustomerTabNavigator` | All (Customer default) |
| `ProfileScreen` | `Profile` | `CustomerTabNavigator` | All (Customer default) |
| `BookingScreen` | `Booking` | `CustomerNavigator` | Customer |
| `CustomerWaitScreen` | `CustomerWait` | `CustomerNavigator` | Customer |
| `BarberHomeScreen` | `BarberHome` | `BarberNavigator` | `BARBER` |
| `BarberAppointmentsScreen` | `BarberAppointments`| `BarberNavigator` | `BARBER` |
| `EndShiftScreen` | `EndShift` | `BarberNavigator` | `BARBER` |
| `ReceptionistHomeScreen` | `ReceptionistHome` | `ReceptionistNavigator` | `RECEPTIONIST`, `BARBER` |
| `AddWalkInScreen` | `AddWalkIn` | `ReceptionistNavigator` | `RECEPTIONIST`, `BARBER` |
| `ReceptionistAvailabilityScreen` | `Availability` | `ReceptionistNavigator` | `RECEPTIONIST` |
| `OwnerHomeScreen` | `OwnerHome` | `OwnerNavigator` | `OWNER` |
| `OwnerLiveFloorScreen` | `OwnerLiveFloor` | `OwnerNavigator` | `OWNER` |
| `BranchListScreen` | `BranchList` | `OwnerNavigator` | `OWNER` |
| `BranchEditScreen` | `BranchEdit` | `OwnerNavigator` | `OWNER` |
| `ServiceListScreen` | `ServiceList` | `OwnerNavigator` | `OWNER` |
| `ServiceEditScreen` | `ServiceEdit` | `OwnerNavigator` | `OWNER` |
| `BarberListScreen` | `BarberList` | `OwnerNavigator` | `OWNER` |
| `InviteBarberScreen` | `InviteBarber` | `OwnerNavigator` | `OWNER` |
| `AdminHomeScreen` | `AdminHome` | `AdminNavigator` | `SUPER_ADMIN` |

