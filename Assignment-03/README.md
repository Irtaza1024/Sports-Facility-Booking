# Sports Facility Booking: Assignment 3 (React, Express, MongoDB)

Idea **29: Sports Facility Booking**. The same problem and the same rules as Assignments 1 and 2, now as a full-stack **MERN** application: a **React** interface, an **Express** REST API and a **MongoDB** database, with real accounts (hashed passwords, JWT), role and ownership checks, a **summary view** and one **new feature: weekly recurring bookings**.

**Problem:** Students and club members book courts and pitches by message or paper sheet, which causes double bookings and unclear rules. The app shows every facility and its daily schedule, checks conflicts on the server, applies the approval and cancellation rules, and lets a manager approve requests and block time for maintenance.

**Assigned rule (carried forward from A1/A2, enforced on the server):** opening hours 08:00 to 22:00; whole-hour bookings of 1 to 3 hours; only the next 30 days; no overlap with Pending/Approved bookings or maintenance; Team bookings and bookings longer than 2 h need manager approval; cancellation more than 24 h ahead is free, within 24 h costs 50 percent, after the start it is not allowed.

**Three stages in one repository (folders):** `/` (Assignment 1, static, GitHub Pages), [`Assignment-02/`](../Assignment-02/) (PHP, SQLite, Fetch), `Assignment-03/` (this project). Tags: `assignment-1`, `assignment-2`, `assignment-3`.

## Contents
1. [Screenshots](#1-screenshots) 2. [Setup and run](#2-setup-and-run) 3. [What is new](#3-what-is-new-in-assignment-3) 4. [Design note](#4-design-note) 5. [PHP to MongoDB mapping](#5-php-data-model-to-mongodb-collections) 6. [API reference](#6-api-reference) 7. [Security and configuration](#7-security-and-configuration) 8. [Testing](#8-testing) 9. [Deployment](#9-deployment-optional) 10. [Limitations](#10-limitations) 11. [Attribution and AI disclosure](#11-attribution-and-ai-disclosure)

## 1. Screenshots
| | |
|---|---|
| ![Guest view](screenshots/01-guest.png) Guest: facilities, filters, no booking form | ![Login error](screenshots/02-login-error.png) Sign-in with a server error |
| ![Booking form](screenshots/03-form.png) Member: booking form, live check, weekly repeat | ![Booked](screenshots/04-booked.png) Three weekly bookings created |
| ![My bookings](screenshots/05-my-bookings.png) My bookings | ![Member summary](screenshots/06-summary-member.png) Member summary |
| ![Manager bookings](screenshots/07-manager-bookings.png) Manager: all bookings | ![Reject](screenshots/08-reject-panel.png) Reject with a reason |
| ![Manager summary](screenshots/09-summary-manager.png) Manager summary | ![Maintenance](screenshots/10-maintenance.png) Maintenance blocks |
| ![Mobile](screenshots/11-mobile-bookings.png) Mobile layout (390 px) | |

## 2. Setup and run
**Requirements:** Node.js 20 or newer, and MongoDB (local Community Server, or a free MongoDB Atlas cluster).

```bash
git clone https://github.com/irtaza1024/Sports-Facility-Booking.git
cd Sports-Facility-Booking/Assignment-03
```
**API (terminal 1)**
```bash
cd server
npm install
cp .env.example .env          # Windows PowerShell: copy .env.example .env
# edit .env: set JWT_SECRET to a long random value, and MONGODB_URI if you use Atlas
npm run seed                  # loads demo data; prints generated passwords once (or set SEED_* in .env)
npm run dev                   # http://localhost:5000
```
**Client (terminal 2)**
```bash
cd client
npm install
npm run dev                   # http://localhost:5173 (Vite forwards /api to port 5000)
```
Open <http://localhost:5173>. Sign in as **manager@uni.edu** or as a member (`student@uni.edu`, `lina@uni.edu`, `omar@uni.edu`, `maya@uni.edu`) with the passwords printed by the seed command, or create your own member account.

**Tests:** `cd server && npm test` (needs MongoDB running; uses throw-away databases named `sfb_test_*`; set `MONGODB_URI_TEST` for another server) and `cd client && npm test`.
**Reset the data:** `npm run seed` again. **Production build of the client:** `npm run build` (output in `client/dist`).

## 3. What is new in Assignment 3
| Requirement | Where |
|---|---|
| React interface, reusable components, loading/empty/success/error states | `client/src/components/` (`AsyncRegion`, `Field`, `ConfirmPanel`, `StatusBadge`, `FacilityCard`, `BookingForm`, `Schedule`, ...), `hooks/useResource.js` |
| Express REST API with HTTP status codes | `server/src/routes/`, [API reference](#6-api-reference) |
| MongoDB storage, validation, seed data | `server/src/models/` (Mongoose schemas), `server/src/seed/` |
| Authentication (hashed passwords, JWT), role and ownership checks | `routes/auth.js`, `middleware/auth.js`, `routes/bookings.js` |
| Search/filter and summary view | facility search, type, capacity, free-slot filters; booking search/status/date filters; **Summary** page built with MongoDB aggregation (`routes/summary.js`) |
| **New feature: weekly recurring bookings** | "Repeat" field in the form; `repeatWeeks` 1 to 4, all or nothing, one `seriesId`; cancel a whole series (`POST /bookings/:id/cancel` with `{"series": true}`) |
| Tests for normal and unauthorized operations | 55 server tests, 14 client tests ([Testing](#8-testing)) |
| Roles | Guest (browse), Member (book, change own Pending, cancel own), Manager (approve/reject, maintenance, all bookings, summary). Managers do not create bookings. |

Improvements over A2: real member accounts instead of email-only sign-in (this closes the main limitation listed in A2), bookings belong to a **user id** (not just an email), and double booking is prevented by a **unique partial index** on hourly slot keys (replaces `BEGIN IMMEDIATE`).

## 4. Design note
**User and problem:** a student/club member who needs to find and book a facility quickly; a manager who controls approvals and maintenance.

| WDLC stage | Assignment 3 |
|---|---|
| Planning, analysis | Same user problem; added accounts, summary, recurring bookings. |
| Design | Component tree, REST contract, MongoDB schemas, same green identity as A1/A2. |
| Implementation | `server/` (Express, Mongoose) and `client/` (React, Vite). |
| Testing | Automated API and client tests, plus a manual run through the browser. |
| Deployment | Local demo with exact steps; optional hosting ([section 9](#9-deployment-optional)). |

**Client versus server:** React renders the UI, does convenience validation, and holds the login token. The Express server does all authoritative work: validation, authentication, role/ownership checks, the booking rules, conflict checks, pricing and the clock (`APP_TZ`). Hiding a button in React is only a convenience; every route checks the role again.

```
React component -> api() fetch + Bearer token -> Express route -> authenticate / requireRole
   -> validation (bookingRules.js) -> Mongoose model (schema validation, unique slot index) -> MongoDB
```

## 5. PHP data model to MongoDB collections
| PHP / SQLite table | MongoDB collection | Changes |
|---|---|---|
| `users` (Manager only; Members had no row) | `users` | Members now have accounts. Fields `name`, `email` (unique, lower-case), `passwordHash` (bcrypt, never returned), `role`. |
| `facilities` (`id` text `f1`) | `facilities` | `_id` ObjectId; the old text id is kept as unique `slug`. `price_per_hour` becomes `pricePerHour`. |
| `bookings` (`facility_id`, `email`) | `bookings` | `facility` is an ObjectId reference; new `user` reference is the owner; new `seriesId`; `slotKeys` + `active` support the unique slot index; `start_time` becomes `start`. |
| `maintenance_blocks` | `maintenanceblocks` | `facility` reference, `start`/`end`, `createdBy`. |

Indexes: `users.email` unique; `bookings.slotKeys` **unique, partial (`active: true`)**; `bookings (facility, date)`, `(user, date)`, `(seriesId)`; `maintenanceblocks (facility, date)`.
Why `slotKeys`: each booking stores one key per occupied hour (`facilityId|date|hour`). Two requests for the same hour collide on the unique index, so exactly one succeeds even when sent at the same moment (test B11).

## 6. API reference
Base path `/api`. JSON in and out. Errors: `{"error": "message", "fields": {"field": "message"}, ...}`. Protected routes need `Authorization: Bearer <token>`.

| Method and path | Who | Success | Errors |
|---|---|---|---|
| `POST /auth/register` `{name,email,password}` | anyone | 201 `{token,user}` (always a Member) | 422, 409 email used, 429 |
| `POST /auth/login` `{email,password}` | anyone | 200 `{token,user}` | 422, 401, 429 |
| `GET /auth/me` | signed in | 200 `{user}` | 401 |
| `GET /config` | anyone | 200 rules and today's date | |
| `GET /facilities?q=&type=&minCapacity=&date=&free=1` | anyone | 200 `{facilities,total,types,...}` with `freeSlots` per date | |
| `GET /facilities/:id/availability?date=&start=&duration=&ignore=` | anyone | 200 `{slots,check}` (`check` has `state`, `message`, `next`) | 404, 422 |
| `GET /bookings?status=&date=&facility=&q=` | Member (own) / Manager (all) | 200 `{bookings}` | 401, 422 |
| `POST /bookings` | Member | 201 `{booking,bookings,seriesId}` (`repeatWeeks` optional, 1 to 4) | 401, 403, 415, 422 (with `occurrences` for weekly failures) |
| `GET /bookings/:id` | owner / Manager | 200 `{booking}` | 401, 403, 404, 422 |
| `PUT /bookings/:id` | owner Member, Pending only | 200 `{booking}` (stays Pending) | 403, 404, 409, 422 |
| `POST /bookings/:id/cancel` (`{"series":true}` optional) | owner Member | 200 `{booking,bookings}` with `fee` | 403, 404, 409 |
| `POST /bookings/:id/approve` | Manager | 200 `{booking}` | 403, 404, 409 |
| `POST /bookings/:id/reject` `{reason}` | Manager | 200 `{booking}` | 403, 404, 409, 422 |
| `DELETE /bookings/:id` | owner / Manager, finished bookings | 204 | 403, 404, 409 |
| `GET /maintenance` | Manager | 200 `{blocks}` | 401, 403 |
| `POST /maintenance` `{facilityId,date,start,end,reason,confirm?}` | Manager | 201 `{block,cancelled}` | 409 `needsConfirmation` + `affected`, 422 |
| `DELETE /maintenance/:id` | Manager | 204 | 403, 404 |
| `GET /summary` | Member (own totals) / Manager (all, per-facility income, 7-day load) | 200 | 401 |

Status codes: 401 not signed in or bad token, 403 wrong role or not the owner, 404 not found, 409 wrong state (for example approving twice), 415 body is not JSON, 422 validation failed, 429 too many sign-in attempts.

## 7. Security and configuration
- **Passwords:** bcrypt (12 rounds), never returned by the API. Unknown email and wrong password give the same answer.
- **Tokens:** JWT (HS256, 2 h) sent in the `Authorization` header and kept in `sessionStorage`; no cookie, so no CSRF. The user is reloaded from the database on every request, so the **role in the token is never trusted** (tests A09, A10).
- **Secrets** (`JWT_SECRET`, `MONGODB_URI`, seed passwords) come from environment variables. `.env` is git-ignored; only `.env.example` is committed. The server refuses to start without `JWT_SECRET`.
- **Validation:** every route validates type, format, length and range on the server; non-string values (for example `{"$ne": null}`) are rejected, search text is escaped, request bodies are limited to 20 kB.
- **Output:** React escapes all text; CSS classes come from whitelists (test in `StatusBadge.test.jsx`).
- **Other:** Helmet security headers, CORS limited to `CLIENT_ORIGIN`, rate limit of 10 sign-in/registration attempts per minute per IP.
- Browser storage holds only the session token (`sessionStorage`) and the facility-type filter preference (`localStorage`).

## 8. Testing
Server: `npm test` runs **55 tests** (Node test runner and supertest against a real MongoDB). Client: `npm test` runs **14 tests** (Vitest and Testing Library). All passed on the last run.

| Area | IDs | Examples |
|---|---|---|
| Authentication | A01 to A10 | register, duplicate email 409, hashed password, wrong password 401, NoSQL injection 422, forged/expired token 401, role in token ignored |
| Facilities | F01 to F07 | public list, filters, search, free-slot counts, conflict + next slot, unknown id 404 |
| Bookings | B01 to B27 | guest 401, manager cannot book 403, missing/invalid input 422, approval rules, overlap and maintenance conflicts, **parallel requests for one slot: one 201**, ownership 403, update, approve/reject, fee rules (frozen clock), expiry, **recurring bookings (all or nothing, series cancel)** |
| Maintenance, summary, general | M01 to M04, S01, S02, G01 to G04 | Manager-only 401/403, overlap confirmation 409, summary scope, 415, 400, 404, headers |

Manual browser run (Firefox): sign-in error, booking with weekly repeat, approve, reject with a reason containing `<b>x</b>` (shown as text), summary, maintenance, mobile width without sideways scrolling.

## 9. Deployment (optional)
No hosted URL is included; the app is demonstrated locally (section 2). To host: API on Render/Railway/Fly (set `MONGODB_URI` to an Atlas cluster, `JWT_SECRET`, `CLIENT_ORIGIN`, `NODE_ENV=production`), client on Netlify/Vercel/GitHub Pages with `VITE_API_URL` set to the API address before `npm run build`.

## 10. Limitations
- Anyone can register as a Member without email verification, and there is no password reset.
- One role per account and no user management screen; the Manager is created by the seed script.
- A maintenance block and a booking created at the same instant are not protected by the unique index (only booking against booking is).
- Weekly series are limited to the 30-day booking window (up to 4 occurrences).
- No notifications, payments or waiting lists.

## 11. Attribution and AI disclosure
| Item | Source / use |
|---|---|
| Libraries | React, Vite, Express, Mongoose, bcryptjs, jsonwebtoken, helmet, cors, express-rate-limit, dotenv; tests with supertest, Vitest, Testing Library (all MIT/ISC licensed npm packages). |
| Code | Business rules, data and visual design carried forward from my Assignments 1 and 2. |
| AI assistance | Claude (Anthropic) was used for Assignments 1 and 2 (see their READMEs) and for this assignment: it drafted the Express API, Mongoose models, React components, tests and this README by porting the Assignment 2 logic. I ran the app and the test suites, reviewed the code, and can explain every part. |
| Fonts, icons | System font stack; no icons or images apart from my own screenshots. |
| Credentials | None in the repository. |
