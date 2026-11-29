<?php
declare(strict_types=1);
/* =========================================================
   Shared server code: JSON output, session, CSRF, database,
   booking rules and server-side validation.
   ========================================================= */
require_once __DIR__ . '/config.php';
date_default_timezone_set(APP_TZ);

/* Stray PHP warnings must never corrupt a JSON response: log them, turn them into exceptions */
ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);
set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity)) {
        return false;
    }
    throw new ErrorException($message, 0, $severity, $file, $line);
});

const NAME_PATTERN = '/^[A-Za-z .\'\-]{2,40}$/';
const TEAM_PATTERN = '/^[A-Za-z0-9 .\'\-]{2,40}$/';

set_exception_handler(function (Throwable $e): void {
    error_log('[sfb] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    try {                                         // never leave a transaction open
        $pdo = db();
        if ($pdo->inTransaction()) {
            $pdo->exec('ROLLBACK');
        }
    } catch (Throwable $ignored) {
    }
    if (!headers_sent()) {
        json_response(500, ['ok' => false, 'error' => 'Server error. Please try again later.', 'fields' => new stdClass()]);
    }
});

/* ---------- JSON output ---------- */
function json_response(int $status, array $payload): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    header("Content-Security-Policy: default-src 'none'");
    header('Referrer-Policy: no-referrer');
    // HEX flags turn < > & ' " into \uXXXX so the JSON is safe even if it is ever inlined in HTML
    echo json_encode($payload, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function ok(array $data = [], int $status = 200): never
{
    json_response($status, ['ok' => true] + $data);
}
function fail(int $status, string $message, array $fields = [], array $extra = []): never
{
    json_response($status, ['ok' => false, 'error' => $message, 'fields' => (object) $fields] + $extra);
}

/* ---------- Session, CSRF, request handling ---------- */
function start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    session_name('sfb_session');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'httponly' => true,                       // JavaScript cannot read the cookie
        'samesite' => 'Lax',                      // not sent on cross-site POSTs
        'secure' => !empty($_SERVER['HTTPS']) || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https',
    ]);
    session_start();
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
}

/* null for guests (no sign-in), otherwise role and email from the server-side session */
function current_user(): ?array
{
    if (empty($_SESSION['role']) || empty($_SESSION['email'])) {
        return null;
    }
    return ['role' => (string) $_SESSION['role'], 'email' => (string) $_SESSION['email']];
}

/* Settings the browser needs. The server clock and rules are authoritative. */
function client_config(): array
{
    return ['today' => today_string(), 'openHour' => OPEN_HOUR, 'closeHour' => CLOSE_HOUR,
            'maxDuration' => MAX_DURATION, 'maxDaysAhead' => MAX_DAYS_AHEAD,
            'approvalOverHours' => APPROVAL_OVER_HOURS];
}

function require_csrf(): void
{
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($sent) || $sent === '' || !hash_equals((string) $_SESSION['csrf'], $sent)) {
        fail(403, 'Invalid or missing CSRF token. Reload the page and try again.');
    }
}

/* Call first in every endpoint. Returns the HTTP method. */
function bootstrap(array $allowedMethods): string
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    start_session();
    if (!in_array($method, $allowedMethods, true)) {
        header('Allow: ' . implode(', ', $allowedMethods));
        fail(405, 'Method not allowed.');
    }
    if ($method !== 'GET') {
        require_csrf();
    }
    return $method;
}

function require_login(): array
{
    $user = current_user();
    if ($user === null) {
        fail(401, 'Please sign in.');
    }
    return $user;
}

function require_role(string $role): void
{
    $user = require_login();                      // guest = 401
    if ($user['role'] !== $role) {
        fail(403, 'Only a ' . strtolower($role) . ' can do this.');
    }
}

function read_json(): array
{
    $type = $_SERVER['CONTENT_TYPE'] ?? '';
    if (stripos((string) $type, 'application/json') !== 0) {
        fail(415, 'Content-Type must be application/json.');
    }
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '' || strlen($raw) > 20000) {
        fail(400, 'The request body is empty or too large.');
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        fail(400, 'The request body is not valid JSON.');
    }
    return $data;
}

/* ---------- Database (PDO + SQLite) ---------- */
function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $dir = dirname(DB_PATH);
    if (!is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    $fresh = !file_exists(DB_PATH);
    $pdo = new PDO('sqlite:' . DB_PATH, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON');
    $pdo->exec('PRAGMA busy_timeout = 3000');
    if ($fresh) {                                 // first run: create schema and sample data
        require_once __DIR__ . '/../db/init.php';
        init_database($pdo, false);
    }
    return $pdo;
}

/* ---------- Date and time helpers ---------- */
function today_string(): string { return date('Y-m-d'); }
function add_days(string $date, int $n): string
{
    return (new DateTimeImmutable($date . ' 12:00:00'))->modify(sprintf('%+d days', $n))->format('Y-m-d');
}
function valid_date(string $d): bool
{
    return (bool) preg_match('/^\d{4}-\d{2}-\d{2}$/', $d)
        && checkdate((int) substr($d, 5, 2), (int) substr($d, 8, 2), (int) substr($d, 0, 4));
}
function slot_start(string $date, int $h): DateTimeImmutable
{
    return new DateTimeImmutable(sprintf('%s %02d:00:00', $date, $h));
}
/* Start times are HH:00 from OPEN_HOUR to CLOSE_HOUR - 1, end times from OPEN_HOUR + 1 to CLOSE_HOUR */
function valid_start_time(string $t): bool
{
    return (bool) preg_match('/^(\d{2}):00$/', $t, $m) && (int) $m[1] >= OPEN_HOUR && (int) $m[1] <= CLOSE_HOUR - 1;
}
function valid_end_time(string $t): bool
{
    return (bool) preg_match('/^(\d{2}):00$/', $t, $m) && (int) $m[1] >= OPEN_HOUR + 1 && (int) $m[1] <= CLOSE_HOUR;
}
function hour_of(string $t): int { return (int) substr($t, 0, 2); }
function hour_label(int $h): string { return sprintf('%02d:00', $h); }
function is_past(string $date, int $h): bool { return slot_start($date, $h)->getTimestamp() <= time(); }

/* ---------- Facilities, bookings, rules ---------- */
function get_facility(PDO $pdo, string $id): ?array
{
    $s = $pdo->prepare('SELECT * FROM facilities WHERE id = :id');
    $s->execute([':id' => $id]);
    return $s->fetch() ?: null;
}

function get_booking(PDO $pdo, int $id): ?array
{
    $s = $pdo->prepare('SELECT * FROM bookings WHERE id = :id');
    $s->execute([':id' => $id]);
    return $s->fetch() ?: null;
}

/* Cancellation policy: more than 24 h = free, 24 h or less = 50% fee, after start = not allowed */
function calc_cancellation(array $row): array
{
    $hoursLeft = (slot_start($row['date'], hour_of($row['start_time']))->getTimestamp() - time()) / 3600;
    if ($hoursLeft <= 0) {
        return ['allowed' => false, 'fee' => 0.0];
    }
    if ($hoursLeft > 24) {
        return ['allowed' => true, 'fee' => 0.0];
    }
    return ['allowed' => true, 'fee' => round((float) $row['cost'] * 0.5, 2)];
}

function booking_to_array(array $r): array
{
    $b = [
        'id' => (int) $r['id'],
        'facilityId' => $r['facility_id'],
        'memberName' => $r['member_name'],
        'email' => $r['email'],
        'date' => $r['date'],
        'start' => $r['start_time'],
        'duration' => (int) $r['duration'],
        'type' => $r['type'],
        'teamName' => $r['team_name'],
        'players' => (int) $r['players'],
        'status' => $r['status'],
        'cost' => (float) $r['cost'],
        'fee' => (float) $r['fee'],
        'reason' => $r['reason'],
    ];
    if (in_array($r['status'], ACTIVE_STATUSES, true)) {
        $b['cancellation'] = calc_cancellation($r);
    }
    return $b;
}

/* Approved bookings whose end time has passed become Completed.
   Pending bookings whose end time has passed were never reviewed: they become Rejected. */
function complete_past_bookings(PDO $pdo): void
{
    $rows = $pdo->query("SELECT id, date, start_time, duration, status FROM bookings WHERE status IN ('Pending', 'Approved')")->fetchAll();
    $done = $pdo->prepare("UPDATE bookings SET status = 'Completed' WHERE id = :id AND status = 'Approved'");
    $expire = $pdo->prepare("UPDATE bookings SET status = 'Rejected', reason = :r WHERE id = :id AND status = 'Pending'");
    foreach ($rows as $r) {
        if (!is_past($r['date'], hour_of($r['start_time']) + (int) $r['duration'])) {
            continue;
        }
        if ($r['status'] === 'Approved') {
            $done->execute([':id' => $r['id']]);
        } else {
            $expire->execute([':r' => 'Expired: not reviewed before the start time.', ':id' => $r['id']]);
        }
    }
}

/* Active bookings and maintenance blocks of one facility between two dates */
function load_range(PDO $pdo, string $facilityId, string $from, string $to): array
{
    $b = $pdo->prepare("SELECT id, date, start_time, duration, status FROM bookings
                        WHERE facility_id = :f AND date BETWEEN :a AND :b AND status IN ('Pending', 'Approved')");
    $b->execute([':f' => $facilityId, ':a' => $from, ':b' => $to]);
    $m = $pdo->prepare('SELECT id, date, start_time, end_time, reason FROM maintenance_blocks
                        WHERE facility_id = :f AND date BETWEEN :a AND :b');
    $m->execute([':f' => $facilityId, ':a' => $from, ':b' => $to]);
    return [$b->fetchAll(), $m->fetchAll()];
}

function find_conflict_in(array $bookings, array $blocks, string $date, int $startH, int $duration, ?int $ignoreId): ?array
{
    $endH = $startH + $duration;
    foreach ($bookings as $b) {
        if ($b['date'] !== $date || ($ignoreId !== null && (int) $b['id'] === $ignoreId)) {
            continue;
        }
        $s = hour_of($b['start_time']);
        $e = $s + (int) $b['duration'];
        if ($startH < $e && $s < $endH) {
            return ['kind' => 'booking', 'from' => $s, 'to' => $e, 'status' => $b['status']];
        }
    }
    foreach ($blocks as $bl) {
        if ($bl['date'] !== $date) {
            continue;
        }
        $s = hour_of($bl['start_time']);
        $e = hour_of($bl['end_time']);
        if ($startH < $e && $s < $endH) {
            return ['kind' => 'maintenance', 'from' => $s, 'to' => $e, 'reason' => $bl['reason']];
        }
    }
    return null;
}

function find_conflict(PDO $pdo, string $facilityId, string $date, int $startH, int $duration, ?int $ignoreId): ?array
{
    [$bookings, $blocks] = load_range($pdo, $facilityId, $date, $date);
    return find_conflict_in($bookings, $blocks, $date, $startH, $duration, $ignoreId);
}

function conflict_message(array $c): string
{
    if ($c['kind'] === 'maintenance') {
        return 'That time overlaps a maintenance block (' . hour_label($c['from']) . ' to ' . hour_label($c['to']) . ', ' . $c['reason'] . ').';
    }
    return 'That time overlaps ' . ($c['status'] === 'Approved' ? 'an ' : 'a ') . $c['status'] . ' booking (' . hour_label($c['from']) . ' to ' . hour_label($c['to']) . ').';
}

/* One day of hourly slots: Maintenance / Booked / Pending / Past / Available */
function day_slots(array $bookings, array $blocks, string $date): array
{
    $slots = [];
    for ($h = OPEN_HOUR; $h < CLOSE_HOUR; $h++) {
        $status = 'Available';
        $found = false;
        foreach ($blocks as $bl) {
            if ($bl['date'] === $date && $h >= hour_of($bl['start_time']) && $h < hour_of($bl['end_time'])) {
                $status = 'Maintenance';
                $found = true;
                break;
            }
        }
        if (!$found) {
            foreach ($bookings as $b) {
                $s = hour_of($b['start_time']);
                if ($b['date'] === $date && $h >= $s && $h < $s + (int) $b['duration']) {
                    $status = $b['status'] === 'Approved' ? 'Booked' : 'Pending';
                    $found = true;
                    break;
                }
            }
        }
        if (!$found && is_past($date, $h)) {
            $status = 'Past';
        }
        $slots[] = ['hour' => $h, 'label' => hour_label($h) . ' to ' . hour_label($h + 1), 'status' => $status];
    }
    return $slots;
}

function find_next_slot(PDO $pdo, string $facilityId, string $date, int $startH, int $duration, ?int $ignoreId): ?array
{
    $limit = add_days(today_string(), MAX_DAYS_AHEAD);      // the server rejects dates after this
    [$bookings, $blocks] = load_range($pdo, $facilityId, $date, $limit);
    for ($day = 0; $day <= MAX_DAYS_AHEAD; $day++) {
        $d = add_days($date, $day);
        if ($d > $limit) {
            break;
        }
        $first = $day === 0 ? $startH + 1 : OPEN_HOUR;
        for ($h = $first; $h + $duration <= CLOSE_HOUR; $h++) {
            if (!is_past($d, $h) && find_conflict_in($bookings, $blocks, $d, $h, $duration, $ignoreId) === null) {
                return ['date' => $d, 'start' => hour_label($h)];
            }
        }
    }
    return null;
}

/* ---------- Server-side validation of a booking (never trust the browser) ---------- */
/* Returns [cleanData, errors]. $errors maps field name => message. */
function validate_booking(PDO $pdo, array $in, ?int $ignoreId): array
{
    $e = [];
    $str = static fn(string $k): string => (isset($in[$k]) && is_string($in[$k])) ? trim($in[$k]) : '';
    $d = [
        'memberName' => $str('memberName'),
        'email' => $str('email'),
        'facilityId' => $str('facilityId'),
        'date' => $str('date'),
        'start' => $str('start'),
        'duration' => filter_var($in['duration'] ?? null, FILTER_VALIDATE_INT),
        'type' => $str('type'),
        'teamName' => $str('teamName'),
        'players' => filter_var($in['players'] ?? 0, FILTER_VALIDATE_INT),
    ];

    if ($d['memberName'] === '') {
        $e['memberName'] = 'This field is required.';
    } elseif (!preg_match(NAME_PATTERN, $d['memberName'])) {
        $e['memberName'] = '2 to 40 letters, spaces, apostrophes or hyphens.';
    }

    if ($d['email'] === '') {
        $e['email'] = 'This field is required.';
    } elseif (strlen($d['email']) > 254 || !filter_var($d['email'], FILTER_VALIDATE_EMAIL)) {
        $e['email'] = 'Enter a valid value, for example name@example.com.';
    }

    $facility = null;
    if ($d['facilityId'] === '') {
        $e['facilityId'] = 'Choose a facility.';
    } else {
        $facility = get_facility($pdo, $d['facilityId']);
        if (!$facility) {
            $e['facilityId'] = 'That facility does not exist.';
        } elseif ($facility['status'] !== 'Open') {
            $e['facilityId'] = 'That facility is not open for booking.';
        }
    }

    if ($d['date'] === '') {
        $e['date'] = 'This field is required.';
    } elseif (!valid_date($d['date'])) {
        $e['date'] = 'Enter a valid date.';
    } elseif ($d['date'] < today_string()) {
        $e['date'] = 'The date cannot be in the past.';
    } elseif ($d['date'] > add_days(today_string(), MAX_DAYS_AHEAD)) {
        $e['date'] = 'Bookings are only possible in the next ' . MAX_DAYS_AHEAD . ' days.';
    }

    if (!valid_start_time($d['start'])) {
        $e['start'] = 'Choose a start time between ' . hour_label(OPEN_HOUR) . ' and ' . hour_label(CLOSE_HOUR - 1) . '.';
    }

    if ($d['duration'] === false || $d['duration'] < 1 || $d['duration'] > MAX_DURATION) {
        $e['duration'] = 'Duration must be 1 to ' . MAX_DURATION . ' hours.';
    }

    if (!in_array($d['type'], ['Individual', 'Team'], true)) {
        $e['type'] = 'Booking type must be Individual or Team.';
    } elseif ($d['type'] === 'Team') {
        if ($d['teamName'] === '') {
            $e['teamName'] = 'This field is required.';
        } elseif (!preg_match(TEAM_PATTERN, $d['teamName'])) {
            $e['teamName'] = '2 to 40 letters, numbers, spaces, apostrophes or hyphens.';
        }
        if ($d['players'] === false || $d['players'] < 1) {
            $e['players'] = 'Enter the number of players (at least 1).';
        } elseif ($facility && $d['players'] > (int) $facility['capacity']) {
            $e['players'] = $facility['name'] . ' holds at most ' . $facility['capacity'] . ' players.';
        }
    }

    if ($facility && !isset($e['date']) && !isset($e['start']) && !isset($e['duration'])) {
        $startH = hour_of($d['start']);
        if ($startH + $d['duration'] > CLOSE_HOUR) {
            $e['start'] = 'The booking must be inside opening hours (' . hour_label(OPEN_HOUR) . ' to ' . hour_label(CLOSE_HOUR) . ').';
        } elseif (is_past($d['date'], $startH)) {
            $e['start'] = 'That time has already passed. Choose a future time.';
        } else {
            $c = find_conflict($pdo, $d['facilityId'], $d['date'], $startH, $d['duration'], $ignoreId);
            if ($c) {
                $e['start'] = conflict_message($c);
            }
        }
    }
    return [$d, $e];
}
