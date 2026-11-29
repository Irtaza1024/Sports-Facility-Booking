# Test cases (automated, `php tests/run_tests.php`)

The runner starts its own PHP server on port 8765 (change with `SFB_TEST_PORT`) with a throwaway database
(`tests/tmp/test.sqlite`) and the manager passcode `test-passcode`. Three simulated users each have their own
cookie jar: Member A (`student@uni.edu`), Member B (`lina@uni.edu`) and the Manager. Dates and times are chosen
at run time relative to now. Booking tests use facility `f7`, which has no sample bookings. The full output of the
last run (with the actual values) is written to `tests/results.md`.

| ID | Request | Expected result | Result |
|---|---|---|---|
| T01 | `GET /api/session.php` as guest | 200, `user` is null, `csrf` present, `config.today` present | PASS |
| T02 | `POST /api/bookings.php` as signed-in Member without `X-CSRF-Token` | 403 | PASS |
| T03 | `GET /api/bookings.php` as guest | 401 | PASS |
| T04 | `POST /api/session.php` Member with email `abc` | 422, `fields.email` | PASS |
| T05 | `POST /api/session.php` Manager with wrong passcode | 401 | PASS |
| T06 | `POST /api/bookings.php` with an empty JSON object | 422, fields memberName, email, facilityId, date, start, duration, type | PASS |
| T07 | Create with email `abc`, yesterday's date, duration 5 | 422, fields email, date, duration | PASS |
| T08 | Team booking without team name, players above capacity | 422, fields teamName, players | PASS |
| T09 | `memberName` = `Robert'); DROP TABLE bookings;--`, then `GET /api/bookings.php` | 422 on memberName; bookings still readable | PASS |
| T10 | `POST /api/bookings.php` with `Content-Type: text/plain` | 415 | PASS |
| T11 | Valid 1 h Individual booking in a free slot | 201, Approved, cost = price x hours | PASS |
| T12 | Valid Team booking | 201, Pending | PASS |
| T13 | Valid 3 h Individual booking | 201, Pending | PASS |
| T14 | Book a slot overlapping an existing booking | 422, `fields.start` mentions overlap | PASS |
| T15 | Book into the seeded maintenance block of f2 | 422, `fields.start` mentions maintenance | PASS |
| T16 | `PUT` own Pending booking to a free time (1 h, which would auto-approve on create) | 200, status stays Pending, `GET` shows new date and start | PASS |
| T17 | `PUT` own Pending booking to a conflicting time | 422, `fields.start` | PASS |
| T18 | `PUT` an Approved booking | 409 | PASS |
| T19 | Member B sends `PUT` for Member A's booking | 403 | PASS |
| T20 | Member calls `?action=approve`; Member calls `GET /api/maintenance.php` | 403 both | PASS |
| T21 | Manager approves a Pending booking, then approves it again | 200 then 409 | PASS |
| T22 | Manager rejects without reason, then with a reason | 422 then 200, reason stored | PASS |
| T23 | Member cancels a booking more than 24 h ahead, and one starting within 24 h | fee 0, and fee equal to 50 percent of cost | PASS |
| T24 | Cancel an already Cancelled booking, unknown id, id `abc` | 409, 404, 422 | PASS |
| T25 | Manager adds a block overlapping bookings, then repeats with `confirm: true` | 409 with `needsConfirmation` and `affected`, then 201 and those bookings Cancelled with fee 0 | PASS |
| T26 | Block with end before start; block overlapping an existing block | 422 both | PASS |
| T27 | `DELETE` a Pending booking, then `DELETE` a Cancelled own booking | 409 then 200 | PASS |
| T28 | Reject with reason `<script>alert(1)</script>` | 200; raw body contains `\u003Cscript` and does not contain `<script` | PASS |
| T29 | `PUT /api/facilities.php` | 405 with `Allow` header | PASS |
| T30 | `DELETE /api/session.php`, then `GET /api/bookings.php` with the old cookie | 200, then 401 | PASS |
| T31 | Two parallel `POST`s for the same free slot (only when the cURL extension is loaded) | exactly one 201 | PASS |

The Result column shows the result of the last run on the development machine. Run the suite yourself and
compare with `tests/results.md`.
