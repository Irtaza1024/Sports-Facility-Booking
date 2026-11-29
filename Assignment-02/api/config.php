<?php
declare(strict_types=1);

/* Shared settings. Change APP_TZ to your own time zone (PHP time zone names). */
const APP_TZ = 'Asia/Karachi';

const OPEN_HOUR = 8;             // opening hours 08:00 to 22:00
const CLOSE_HOUR = 22;
const MAX_DURATION = 3;          // longest booking (hours)
const APPROVAL_OVER_HOURS = 2;   // longer than this needs manager approval
const MAX_DAYS_AHEAD = 30;
const ACTIVE_STATUSES = ['Pending', 'Approved'];   // statuses that block a slot

/* SQLite file. Tests choose another file with the SFB_DB_PATH environment variable.
   On a real host keep it OUTSIDE the web root if you can. */
define('DB_PATH', getenv('SFB_DB_PATH') ?: __DIR__ . '/../data/booking.sqlite');

/* Demo manager account (seeded into the users table as a password hash).
   The passcode comes from the SFB_MANAGER_PASSCODE environment variable (see README). */
const MANAGER_EMAIL = 'manager@uni.edu';
