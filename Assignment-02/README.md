# Sports Facility Booking

A responsive web app for booking sports facilities, extended in Assignment 2 with a **PHP 8 JSON API, a SQLite database (PDO) and a browser client that uses `fetch` with `async/await`**. Members request slots, and a facility manager approves bookings and blocks time for maintenance. Everything is plain HTML, CSS, vanilla JavaScript and PHP: no frameworks, libraries, build step or CDN.

**Problem:** Students and club members often book courts and pitches by message or paper sheet. This causes double bookings, unclear availability and unclear cancellation rules. This app shows every facility and its daily schedule, checks conflicts on the server, applies the approval and cancellation rules, and lets a manager approve requests and block time for maintenance.

**Assignment 1 demo (static, browser-only version):** https://irtaza1024.github.io/Sports-Facility-Booking/

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Screenshots](#2-screenshots)
3. [Setup and Run](#3-setup-and-run)
4. [Design Note](#4-design-note)
5. [Features](#5-features)
6. [Architecture](#6-architecture)
7. [Database Schema](#7-database-schema)
8. [API Reference](#8-api-reference)
9. [Fetch States](#9-fetch-states)
10. [Security Notes](#10-security-notes)
11. [Testing](#11-testing)
12. [Limitations and Future Work](#12-limitations-and-future-work)
13. [Attribution and AI Disclosure](#13-attribution-and-ai-disclosure)

---

## 1. Project Overview

**Users (roles):**

| Role | What they can do |
|---|---|
| **Guest** (not signed in) | Browse and filter facilities, view the daily schedule. Cannot book or see bookings. |
| **Member** (signs in with an email) | Everything a guest can, plus: request bookings (individual or team), change their own Pending bookings, cancel their own bookings, remove finished ones |
| **Team captain** (a Member who chooses the *Team* booking type) | Book for a team (adds team name and number of players, needs manager approval) |
| **Manager** (signs in with the manager passcode) | See all bookings, approve or reject Pending bookings (rejection needs a reason), add and remove maintenance blocks |

**Core workflow:** Choose a facility, date, time and duration, then submit. The server checks the rules and conflicts. The booking becomes *Approved* or *Pending*. The manager approves or rejects Pending ones. The member can cancel under the cancellation policy.

**Booking rules (enforced on the server, settings in `api/config.php`):** opening hours 08:00 to 22:00; whole-hour bookings of 1 to 3 hours; bookings only within the next 30 days; no overlap with Pending or Approved bookings or with maintenance blocks; Team bookings and bookings longer than 2 hours need manager approval; cancellation more than 24 hours ahead is free, within 24 hours costs 50 percent of the booking cost, and after the start it is not allowed.

**Status flow:**

```
Request -> [server rules and conflict check] -> Approved (auto)          -> Completed
                                              -> Pending (team or > 2 h) -> Approved -> Completed
                                                                         -> Rejected (manager, or expired)
Any Pending or Approved booking -> Cancelled (member, with fee rules, or by a maintenance block with no fee)
```

A Pending booking whose end time passes without a decision becomes *Rejected* with the reason "Expired: not reviewed before the start time." An Approved booking whose end time has passed becomes *Completed*.

---

## 2. Screenshots

Screenshots 01 to 14 are from Assignment 1 and show its simulated role dropdown. Section 2.5 shows what Assignment 2 added (server, database, sign-in and protections).

### 2.1 Responsive layouts (mobile, tablet, desktop)

**Desktop (1280 px wide or more): sidebar filters and 3-column facility grid**

![Desktop layout](screenshots/01-desktop.png)

**Tablet (about 768 px wide): 2-column grid and real table**

![Tablet layout](screenshots/02-tablet.png)

**Mobile (about 375 px wide): single column and stacked booking cards**

![Mobile layout](screenshots/03-mobile.png)

### 2.2 Main features

**Facility list with filters**

![Facility filters](screenshots/04-filters.png)

**Booking form with live cost calculation**

![Booking form](screenshots/05-booking-form.png)

**Daily schedule (Available / Pending / Booked / Maintenance)**

![Daily schedule](screenshots/06-schedule.png)

**Validation errors (invalid input)**

![Validation errors](screenshots/07-validation.png)

**Conflict detected with next-slot suggestion**

![Conflict and suggestion](screenshots/08-conflict.png)

**Team booking fields**

![Team booking](screenshots/09-team-booking.png)

### 2.3 Manager features

**Manager view: approve / reject bookings**

![Manager approval](screenshots/10-manager-approval.png)

**Reject with reason panel**

![Reject panel](screenshots/11-reject-panel.png)

**Maintenance block form and list**

![Maintenance](screenshots/12-maintenance.png)

**Maintenance overlap warning (Assignment 1 version)**

![Maintenance warning](screenshots/13-maintenance-warning.png)

### 2.4 Empty state

![Empty state](screenshots/14-empty-state.png)

### 2.5 Assignment 2: what was added

**Error state with Retry: the server was stopped, the page shows an error banner and a Retry button (no page reload)**

![Error state with Retry](screenshots/15-error-state-retry.png)

**JSON API response: a `bookings.php` response in the browser DevTools Network tab (data now comes from the PHP server)**

![API JSON response](screenshots/16-api-json-response.png)

**Protections: a request without a CSRF token and a Member calling a Manager action are both answered with 403**

![CSRF and authorization 403](screenshots/17-csrf-and-unauthorized-403.png)

**Automated tests: all cases passing in the terminal**

![Test run output](screenshots/18-test-run-output.png)

---

## 3. Setup and Run

**Requirements:** PHP 8.5 (the code also runs on PHP 8.1 or newer) with the extensions `pdo_sqlite`, `sqlite3` and `mbstring` (the optional `curl` extension enables test T31). No database server is needed: SQLite is a single file.

Check your PHP: `php -v` and `php -m` (look for `pdo_sqlite`, `sqlite3`, `mbstring`).

1. Clone the repository and open a terminal in the `Assignment-02` folder (the Assignment 1 site is at the repository root and is not needed here):
   ```bash
   git clone https://github.com/irtaza1024/Sports-Facility-Booking.git
   cd Sports-Facility-Booking/Assignment-02
   ```
   Run every command below from inside `Assignment-02`.
2. Choose a manager passcode. It lives only in your terminal and is never saved in a file.
   - PowerShell: `$env:SFB_MANAGER_PASSCODE = "choose-your-own-passcode"`
   - cmd.exe: `set SFB_MANAGER_PASSCODE=choose-your-own-passcode`
   - macOS or Linux: `export SFB_MANAGER_PASSCODE="choose-your-own-passcode"`

   If you do not set it, a random passcode is generated and printed once.
3. Create and fill the database (creates `data/booking.sqlite`):
   ```bash
   php db/seed.php
   ```
4. Start the server. **Always start it with the router** (`router.php`), because the router hides the database file and the PHP include files:
   ```bash
   php -S localhost:8000 router.php
   ```
5. Open <http://localhost:8000>.
6. Sign in as a **Member** with any email address (for example `student@uni.edu`, who owns most of the sample bookings), or as the **Manager** (`manager@uni.edu`) with your passcode.

**Reset the data:** stop the server and run `php db/seed.php` again.
**Run the tests:** `php tests/run_tests.php` (starts its own server on port 8765 with a throwaway database; set `SFB_TEST_PORT` if the port is busy).
**Other port:** `php -S localhost:8080 router.php`.

`.env.example` documents the variable name only. PHP does not read it.

---

## 4. Design Note

### 4.1 User and problem

See [Project Overview](#1-project-overview). The target user is a university student or club member who needs to find and book a facility quickly. The second user is the facility manager, who controls approvals and maintenance.

### 4.2 WDLC (Web Development Life Cycle) stages

| Stage | What was done in this project |
|---|---|
| **1. Planning** | Chose the idea, defined the problem, users, scope and constraints. Assignment 2 adds a server, a database and Fetch. |
| **2. Analysis** | Requirements specification: roles, functional requirements, data, rules and the rubric mapping. |
| **3. Design** | Wireframes for three screen sizes; green and white colour scheme with high contrast; data model; booking status flow; JSON API contract; database schema. |
| **4. Implementation** | Assignment 1: `index.html`, `styles.css`, `app.js` (browser only). Assignment 2: `api/*.php`, `db/init.php`, `router.php`, and `app.js` rewritten to call the API. Committed to GitHub in small steps. |
| **5. Testing** | 30 automated API tests plus manual browser checks (see [Testing](#11-testing)). |
| **6. Deployment** | Local deployment with the PHP built-in server and `router.php`. The Assignment 1 static demo stays on GitHub Pages at the repository root. The `Assignment-02` folder is also published by Pages, but PHP cannot run there, so Assignment 2 must be run locally (see [Setup and Run](#3-setup-and-run)). |
| **7. Maintenance** | Future work listed in [Limitations and Future Work](#12-limitations-and-future-work). |

### 4.3 What runs in the browser (client) versus on the server

| Runs in the browser (client) | Runs on the server (PHP and SQLite) |
|---|---|
| Showing and styling the page (HTML and CSS) | Serving files and the JSON API (`router.php`, `api/*.php`) |
| Convenience validation (HTML attributes plus JavaScript) so errors show before sending | **All validation again**: the server never trusts the browser |
| Filter inputs, debounced live check, rendering of cards, schedule and table from JSON | Filtering by type and capacity, free-slot counts, availability and next-slot search |
| Showing or hiding controls by role (`body[data-role]`) | **Authentication and authorization on every request** (session, role, ownership) |
| Sending the CSRF token in the `X-CSRF-Token` header | Creating and checking the CSRF token |
| Showing loading, empty, error and success states | **Conflict checking inside a database transaction** (`BEGIN IMMEDIATE`), so two users cannot take the same slot |
| One preference in `localStorage` (type filter) | All records (users, facilities, bookings, maintenance blocks) in SQLite |
| Today's date and all limits are **received** from the server | The server clock and time zone (`APP_TZ`) are authoritative |

**Important:** hiding manager buttons with CSS is only a convenience. The server checks the role on every call, because anyone can change the page in their browser.

### 4.4 Data model

| Object | Fields |
|---|---|
| **Facility** | `id`, `name`, `type`, `capacity`, `pricePerHour`, `status` |
| **Booking** | `id`, `facilityId`, `memberName`, `email`, `date`, `start`, `duration`, `type`, `teamName`, `players`, `status`, `cost`, `fee`, `reason` (and `cancellation` for active bookings) |
| **Maintenance block** | `id`, `facilityId`, `date`, `start`, `end`, `reason` |
| **User** (server only) | `id`, `email`, `role`, `password_hash` (the Manager account) |

---

## 5. Features

**Facilities and schedule**
- 8 facility cards with name, type, capacity, hourly price and free slots for the selected date (counted on the server)
- Filters (type, minimum capacity, free slots on the selected date) are applied by the server
- Daily schedule marking each hour as Available, Pending, Booked, Maintenance or Past
- Click a free slot to fill in the form

**Booking (CRUD through the API)**
- **Create:** form with name, email, facility, date, start, duration, type, and team name and players for team bookings
- **Read:** bookings table filterable by status and date (a Member sees only their own bookings, a Manager sees all)
- **Update:** change date or time of your own Pending booking (the booking stays Pending; the manager decides)
- **Delete / cancel:** cancel with the fee policy, and remove finished bookings (Cancelled, Rejected, Completed) from the list

**Rules and conflict handling**
- Live availability check (debounced 300 ms) with a *next available slot* suggestion and a *Use this slot* button
- Server-side conflict check inside a transaction when a booking is saved
- Cancellation fee shown in a confirmation panel before the member confirms

**Manager tools**
- Approve (not after the start time has passed) or reject Pending bookings
- Add and remove maintenance blocks; if a block overlaps bookings the server answers 409 with the list, the manager confirms, and those bookings are cancelled with no fee. Overlapping blocks are refused.

**Fetch UI states:** every data region shows *Loading...*, the result, an *empty* message or an *error banner with a Retry button*, and the page never reloads. See [Fetch States](#9-fetch-states).

**Accessibility:** one `h1` with logical headings, skip link, labels on every field, `fieldset` and `legend` for the booking type, visible focus outline, `aria-live` regions for messages, errors and fetch states, `aria-busy` while loading, status shown with text and symbols (not only colour), 44 px minimum touch targets, and reduced motion respected for the spinner.

---

## 6. Architecture

### 6.1 Request path: from click to DOM

```
Click "Request booking"
  -> app.js handleBookingSubmit()    validates for convenience, disables the button ("Saving...")
  -> api()                           fetch POST /api/bookings.php with JSON body, X-CSRF-Token header, session cookie
  -> router.php                      checks the path, sets security headers, requires api/bookings.php
  -> lib.php bootstrap()             starts the session, checks the method and the CSRF token
  -> require_login()                 401 for guests
  -> BEGIN IMMEDIATE                 locks the database for writing
  -> validate_booking()              server-side validation and conflict check (prepared statements via PDO)
  -> INSERT ... COMMIT               prepared statement with bound parameters
  -> ok(['booking' => ...], 201)     JSON response (HEX-escaped)
  -> api() parses the JSON           throws ApiError on errors (422 fields are shown next to the inputs)
  -> showMessage(), loadBookings(), loadSchedule(), loadFacilities()   the DOM is updated, no page reload
```

### 6.2 Project structure

```
Sports-Facility-Booking/            (repository root: Assignment 1, GitHub Pages)
└── Assignment-02/                  (this project)
    ├── index.html          # Page structure: semantic HTML, forms, state elements
    ├── styles.css          # Layout, variables, responsive design, fetch-state styles
    ├── app.js              # Browser client: API client, loaders, rendering, events
    ├── router.php          # Router for php -S: serves allowed files, hides data/, db/, tests/, includes
    ├── README.md           # This file
    ├── .gitignore          # Keeps the database, results and secrets out of Git
    ├── .env.example        # Documents SFB_MANAGER_PASSCODE (PHP does not read this file)
    ├── api/
    │   ├── config.php      # Settings: time zone, opening hours, limits, DB path
    │   ├── lib.php         # JSON output, session, CSRF, roles, database, rules, validation
    │   ├── session.php     # GET session, POST sign-in, DELETE sign-out
    │   ├── facilities.php  # GET facilities (server-side filters, free-slot counts)
    │   ├── availability.php# GET daily schedule and live conflict check
    │   ├── bookings.php    # Bookings CRUD, cancel, approve, reject
    │   └── maintenance.php # Maintenance blocks (Manager)
    ├── db/
    │   ├── init.php        # Schema and seed data
    │   └── seed.php        # CLI: drop, recreate and reseed (php db/seed.php)
    ├── data/
    │   ├── .htaccess       # Require all denied (for Apache hosts)
    │   └── .gitkeep        # The SQLite file is created here at run time (ignored by Git)
    ├── tests/
    │   ├── run_tests.php   # Automated API tests (T01 to T31)
    │   └── TEST_CASES.md   # Test case list
    └── screenshots/        # Screenshots used in this README
```

---

## 7. Database Schema

SQLite file `data/booking.sqlite` (created by `db/init.php`; `PRAGMA foreign_keys = ON` and `busy_timeout` are set on every connection).

| Table | Columns and constraints |
|---|---|
| `users` | `id` INTEGER PK AUTOINCREMENT, `email` TEXT NOT NULL UNIQUE, `role` TEXT NOT NULL CHECK in (`Member`, `Manager`), `password_hash` TEXT NOT NULL |
| `facilities` | `id` TEXT PK, `name` TEXT NOT NULL, `type` TEXT NOT NULL, `capacity` INTEGER NOT NULL CHECK > 0, `price_per_hour` REAL NOT NULL CHECK >= 0, `status` TEXT NOT NULL DEFAULT `Open` CHECK in (`Open`, `Closed`) |
| `bookings` | `id` INTEGER PK AUTOINCREMENT, `facility_id` TEXT NOT NULL REFERENCES `facilities(id)` ON DELETE RESTRICT, `member_name` TEXT NOT NULL, `email` TEXT NOT NULL, `date` TEXT NOT NULL CHECK GLOB `YYYY-MM-DD`, `start_time` TEXT NOT NULL CHECK GLOB `HH:00`, `duration` INTEGER NOT NULL CHECK 1 to 3, `type` TEXT NOT NULL CHECK in (`Individual`, `Team`), `team_name` TEXT NOT NULL DEFAULT '', `players` INTEGER NOT NULL DEFAULT 0, `status` TEXT NOT NULL CHECK in (`Pending`, `Approved`, `Rejected`, `Cancelled`, `Completed`), `cost` REAL NOT NULL, `fee` REAL NOT NULL DEFAULT 0, `reason` TEXT NOT NULL DEFAULT '' |
| `maintenance_blocks` | `id` INTEGER PK AUTOINCREMENT, `facility_id` TEXT NOT NULL REFERENCES `facilities(id)` ON DELETE RESTRICT, `date` TEXT NOT NULL CHECK GLOB `YYYY-MM-DD`, `start_time` and `end_time` TEXT NOT NULL CHECK GLOB `HH:00`, `reason` TEXT NOT NULL |

**Indexes:** `idx_bookings_slot (facility_id, date)`, `idx_bookings_email (email)`, `idx_blocks_slot (facility_id, date)`.

```
users (Manager account only)

facilities 1 ────< bookings              (bookings.facility_id -> facilities.id)
facilities 1 ────< maintenance_blocks    (maintenance_blocks.facility_id -> facilities.id)
```

Members have no row in `users`: a Member is identified by the email in the session, and a booking belongs to the member whose email it carries. The seed data contains 8 facilities, 9 bookings (all statuses, two team bookings, one past booking that becomes Completed), 2 maintenance blocks and the Manager account.

---

## 8. API Reference

All responses are JSON. Success: `{"ok":true, ...}`. Error: `{"ok":false,"error":"message","fields":{"field":"message"}, ...extra}`. Every non-GET request must send the header `X-CSRF-Token` and, when it has a body, `Content-Type: application/json`. The session cookie is `sfb_session`. A guest calling a protected endpoint gets 401; a signed-in user with the wrong role gets 403.

| Method and path | Who | Input | Success | Errors |
|---|---|---|---|---|
| `GET /api/session.php` | anyone | none | 200 `csrf`, `user` (null for guests, else `role` and `email`), `config` (`today`, `openHour`, `closeHour`, `maxDuration`, `maxDaysAhead`, `approvalOverHours`) | none |
| `POST /api/session.php` | anyone | `role` Member with `email`, or `role` Manager with `passcode` | 200 `csrf`, `user`, `config`; new session id and new CSRF token | 422 invalid input, 401 wrong passcode, 429 too many attempts, 403 CSRF |
| `DELETE /api/session.php` | signed in | none | 200 `csrf`, `user` null, `config`; session destroyed | 403 CSRF |
| `GET /api/facilities.php?type=&minCapacity=&date=&free=1` | anyone | query | 200 `facilities` (`id`, `name`, `type`, `capacity`, `pricePerHour`, `status`, `freeSlots`), `total`, `types`, `maintenanceBlocks` | none |
| `GET /api/availability.php?facility=&date=&start=&duration=&ignore=` | anyone | query | 200 `facility`, `date`, `slots` (`hour`, `label`, `status`), `check` (null, or `state` free, conflict, closed, past with `message` and optional `next`) | 404 facility, 422 date |
| `GET /api/bookings.php` | signed in | none | 200 `bookings` (Member: own only, Manager: all) | 401 |
| `POST /api/bookings.php` | signed in | `memberName`, `email`, `facilityId`, `date`, `start`, `duration`, `type`, `teamName`, `players` | 201 `booking` | 401, 403, 415, 422 (conflicts are reported on field `start`) |
| `PUT /api/bookings.php?id=` | Member, own Pending booking | same body as create | 200 `booking` (stays Pending) | 401, 403, 404, 409 not Pending, 422 |
| `POST /api/bookings.php?action=cancel&id=` | Member, own booking | none | 200 `booking` including `fee` | 403, 404, 409 |
| `POST /api/bookings.php?action=approve&id=` | Manager | none | 200 `booking` | 403, 404, 409 not Pending or start already passed |
| `POST /api/bookings.php?action=reject&id=` | Manager | `reason` (1 to 200 characters) | 200 `booking` | 422, 404, 409 |
| `DELETE /api/bookings.php?id=` | owner or Manager | none | 200 `deleted` id | 404, 409 if Pending or Approved |
| `GET /api/maintenance.php` | Manager | none | 200 `blocks` | 401, 403 |
| `POST /api/maintenance.php` | Manager | `facilityId`, `date`, `start`, `end`, `reason`, optional `confirm` | 201 `block` and `cancelled` count | 409 with `needsConfirmation` and `affected` list, 422 |
| `DELETE /api/maintenance.php?id=` | Manager | none | 200 `deleted` id | 404 |

**Booking object:** `id` (integer), `facilityId`, `memberName`, `email`, `date`, `start`, `duration`, `type`, `teamName`, `players`, `status`, `cost`, `fee`, `reason`, and for Pending or Approved bookings `cancellation` (`allowed`, `fee`).

**Server field to form input id** (used by the browser to show errors next to the fields): `facilityId` to `facility`; `memberName`, `email`, `date`, `start`, `duration`, `teamName`, `players` to the input with the same id; `type` to the message line under the booking type fieldset. Maintenance form: `facilityId` to `mFacility`, `date` to `mDate`, `start` to `mStart`, `end` to `mEnd`, `reason` to `mReason`. Sign-in: `email` to `currentEmail`, `passcode` to `passcode`. Reject panel: `reason` to `reasonInput`.

---

## 9. Fetch States

All server communication goes through one function, `api()` in `app.js` (section 3). It sends `credentials: 'same-origin'`, the JSON body and the `X-CSRF-Token` header on every non-GET request, parses the response safely and throws an `ApiError` (`status`, `message`, `fields`, `data`) for network failures, non-JSON replies and `ok: false` answers. On a 403 that mentions CSRF it reloads the session once and repeats the request.

Each data region is loaded through one helper, `runRegion()` (section 4):

| State | What the user sees | Where in `app.js` |
|---|---|---|
| **Loading** | Spinner and *Loading...* in the region's status line (`role="status"`, `aria-live="polite"`), `aria-busy="true"` on the container | start of `runRegion()` |
| **Success** | The status line is cleared and the region is rendered | `render(data)` in `runRegion()`; `renderFacilities`, `renderSchedule`, `renderBookings`, `renderBlocks` |
| **Empty** | An empty-state message (*No facilities match your filters.*, *You have no bookings yet.*, *No bookings match your filters.*, *No maintenance blocks yet.*) | `renderFacilities`, `renderBookings`, `renderBlocks` |
| **Error** | A bordered error banner starting with a warning symbol, with the server message, and a **Retry** button that runs the loader again without a page reload | `catch` in `runRegion()`; retry listeners in `attachListeners()` |

A sequence counter per region drops answers that arrive out of order. Forms use the same ideas: the submit button is disabled and reads *Saving...* while the request runs, 422 errors appear next to the fields (`aria-invalid`, focus on the first invalid input), and other errors appear in the message line.

---

## 10. Security Notes

- **Prepared statements:** every query that contains user input uses PDO prepared statements with bound parameters (`ATTR_EMULATE_PREPARES` is off).
- **Server-side validation:** `validate_booking()`, the maintenance checks and the sign-in checks run on the server for every request. The browser checks are only a convenience (test T06 to T09 send requests that skip the browser).
- **Output encoding:** all values from the server or a user are inserted with `escapeHtml()` or `textContent` / `createElement`; CSS class names come from whitelists. The JSON is encoded with `JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT` (test T28). There are no inline scripts, inline event handlers or inline styles, so the Content-Security-Policy set by `router.php` can forbid them.
- **Session cookie:** `sfb_session` with `HttpOnly`, `SameSite=Lax` and `Secure` when the request is HTTPS.
- **Session regeneration:** a new session id and a new CSRF token are created on sign-in and sign-out (`session_regenerate_id(true)`).
- **CSRF protection:** each session has a random token. The browser keeps it in memory (never in storage) and sends it in the `X-CSRF-Token` header on every non-GET request; the server compares it with `hash_equals()` (test T02 and manual tests M6 and M7 in section 11.2).
- **Authentication and session ownership:** the role and email come from the server-side session, never from the request. A Member can only read, change, cancel or remove their own bookings, and the email in a Member's booking must be the signed-in email (tests T19, T20).
- **Brute-force slowdown:** a wrong Manager passcode waits 400 ms, and after 5 wrong passcodes within 60 seconds the session gets 429.
- **Concurrency:** creating and changing bookings and adding maintenance blocks run inside `BEGIN IMMEDIATE`, so two requests cannot take the same slot (test T31).
- **Router:** `router.php` answers 404 for `/data`, `/db`, `/tests`, dot paths (`/.git`, `/.env`), `*.sqlite` files and the include files `api/lib.php` and `api/config.php`. Without it, `php -S` would serve `data/booking.sqlite` to anyone who guesses the URL. It also sends `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and a Content-Security-Policy.
- **No secrets in the repository:** the manager passcode comes from the `SFB_MANAGER_PASSCODE` environment variable (or is generated and shown once) and is stored only as a password hash in the database. The database file is in `.gitignore`.
- **Known limitation, email-only Member sign-in:** a Member signs in with an email address and no password, so anyone who knows an email can see and manage that member's bookings. This is accepted for the course demo. A real system would verify the email (password or email link).

---

## 11. Testing

### 11.1 Automated API tests

Run `php tests/run_tests.php`. The runner starts its own server and database and writes `tests/results.md`. The table below is a copy of the last run (31 of 31 passed). The details of every case are in [`tests/TEST_CASES.md`](tests/TEST_CASES.md).

| ID | Case | Expected | Result |
|---|---|---|---|
| T01 | GET session as guest | 200, user null, csrf present, config has today | PASS |
| T02 | POST booking without X-CSRF-Token | 403 | PASS |
| T03 | GET bookings as guest | 401 | PASS |
| T04 | Member sign-in with email "abc" | 422, fields.email | PASS |
| T05 | Manager sign-in with wrong passcode | 401 | PASS |
| T06 | Create booking with an empty JSON object | 422, fields memberName, email, facilityId, date, start, duration, type | PASS |
| T07 | Create with email abc, yesterday, duration 5 | 422, fields email, date, duration | PASS |
| T08 | Team booking without team name, players above capacity | 422, fields teamName, players | PASS |
| T09 | memberName Robert'); DROP TABLE bookings;-- | 422 on memberName, bookings still readable | PASS |
| T10 | POST with Content-Type text/plain | 415 | PASS |
| T11 | Valid 1 h Individual booking in a free slot | 201, Approved, cost = price x hours (8.00) | PASS |
| T12 | Valid Team booking | 201, Pending | PASS |
| T13 | Valid 3 h Individual booking | 201, Pending | PASS |
| T14 | Book a slot overlapping an existing booking | 422, fields.start mentions overlap | PASS |
| T15 | Book into the seeded maintenance block of f2 | 422, fields.start mentions maintenance | PASS |
| T16 | PUT own Pending booking to a free time | 200, status stays Pending, GET shows new date and start | PASS |
| T17 | PUT own Pending booking to a conflicting time | 422, fields.start | PASS |
| T18 | PUT an Approved booking | 409 | PASS |
| T19 | Member B edits Member A's booking | 403 | PASS |
| T20 | Member calls approve, Member GETs maintenance | 403 both | PASS |
| T21 | Manager approves a Pending booking twice | 200 then 409 | PASS |
| T22 | Manager rejects without reason, then with reason | 422 then 200, reason stored | PASS |
| T23 | Member cancels more than 24 h ahead, and within 24 h | fee 0, and fee = 50% of cost | PASS |
| T24 | Cancel a Cancelled booking, unknown id, id abc | 409, 404, 422 | PASS |
| T25 | Manager adds a block overlapping bookings, then confirms | 409 with needsConfirmation and affected, then 201 and bookings Cancelled with fee 0 | PASS |
| T26 | Block with end before start, and a block overlapping an existing block | 422 both | PASS |
| T27 | DELETE a Pending booking, then a Cancelled own booking | 409 then 200 | PASS |
| T28 | Reject reason <script>alert(1)</script> | 200; raw body has \u003Cscript and no <script | PASS |
| T29 | PUT /api/facilities.php | 405 with Allow header | PASS |
| T30 | Sign out, then GET bookings with the same cookie | session DELETE 200, then 401 | PASS |
| T31 | Two parallel POSTs for the same free slot | exactly one 201 | PASS |

### 11.2 Manual browser tests

With the server running (`php -S localhost:8000 router.php`):

| # | Test | Expected result | Result |
|---|---|---|---|
| M1 | DevTools, Network tab, throttling *Slow 3G*, reload | The facility list shows *Loading...* | ✅ |
| M2 | Stop the server (Ctrl+C) and click Retry or an action | An error banner appears; after restarting, Retry loads the data without a page reload | ✅ |
| M3 | Minimum capacity 999; filter bookings by a date with none; sign in as a new email such as `new@uni.edu` | Empty-state messages appear | ✅ |
| M4 | Book a free 1 h slot, a Team booking, edit the Pending one, cancel one; as Manager approve, reject with a reason, add an overlapping maintenance block | Each step succeeds (Approved or Pending, fee shown, bookings cancelled with no fee) | ✅ |
| M5 | Watch the tab during M4 | The tab never reloads; the Network tab shows only `fetch` requests to `/api/` | ✅ |
| M6 | Console: `(await fetch('/api/bookings.php?action=approve&id=2',{method:'POST'})).status` | `403` with the CSRF message | ✅ |
| M7 | Sign in as Member, then in the console: `const s = await (await fetch('/api/session.php')).json(); const r = await fetch('/api/bookings.php?action=approve&id=2',{method:'POST',headers:{'X-CSRF-Token':s.csrf}}); console.log(r.status, await r.json());` | `403` and *Only a manager can do this.* | ✅ |
| M8 | Type `<b>x</b>` as a reject reason | It is shown as plain text | ✅ |
| M9 | Use only the keyboard (Tab, Enter, Space); check 375, 768 and 1280 px widths | All controls reachable, focus visible, no sideways page scrolling | ✅ |

---

## 12. Limitations and Future Work

**Limitations (current stage)**
- Members sign in with an email only (no password), so a member's bookings are not protected against someone who knows the email address.
- A single manager account with one shared passcode; no password reset or user management.
- The PHP built-in server (`php -S`) is for local development only. There is no production hosting setup, HTTPS or backup of the database.
- The brute-force counter is kept in the session, so a client that discards its cookie starts again at zero. A real system would count attempts per IP address or account.
- No notifications, payments or recurring bookings. The time zone is a single server setting (`APP_TZ`).

**Future work**
- Real member accounts (password or email link), password hashing for every user, and a manager user table
- Rate limiting by IP address, HTTPS and a production web server
- Email notifications, a manager calendar view, recurring bookings and waiting lists
- Assignment 3 extensions (see course schedule)

---

## 13. Attribution and AI Disclosure

| Item | Source / How it was used |
|---|---|
| Code | Written for this assignment using only HTML, CSS, vanilla JavaScript and PHP (PDO, SQLite). No frameworks, templates, libraries or copied site code. |
| AI assistance | Claude (Anthropic) was used throughout this project. For Assignment 1 it helped write the requirements specification and draft the browser-only code. For Assignment 2 it helped plan the conversion from the Assignment 1 app, and it drafted the PHP JSON API, the SQLite schema and seed script, the router, the `fetch`-based `app.js`, the automated test runner and this README. I ran the app and the test suite on my own machine, took the screenshots, and checked the behaviour in the browser (loading, empty and error states, sign-in, CSRF and role checks). I reviewed and can explain how every part works, including the request path from click to `fetch` to PHP to PDO to JSON to the DOM. |
| Fonts | System font stack (`system-ui`, Segoe UI, Roboto). No external fonts. |
| Icons / images | None used. Status symbols are text characters. Screenshots were taken by me. |
| Credentials | None in the repository. The manager passcode is set in the terminal (`SFB_MANAGER_PASSCODE`). |