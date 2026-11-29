<?php
declare(strict_types=1);
/* Bookings endpoint (all queries use prepared statements)
   GET    /api/bookings.php                          -> list (Member: own bookings only, Manager: all)
   POST   /api/bookings.php                          -> create a booking request   (JSON body)
   PUT    /api/bookings.php?id=N                     -> change own Pending booking (JSON body, stays Pending)
   POST   /api/bookings.php?action=cancel&id=N       -> Member cancels own booking (fee rules apply)
   POST   /api/bookings.php?action=approve&id=N      -> Manager approves a Pending booking (not after its start)
   POST   /api/bookings.php?action=reject&id=N       -> Manager rejects a Pending booking ({"reason": "..."})
   DELETE /api/bookings.php?id=N                     -> remove a finished booking (Cancelled/Rejected/Completed) */
require __DIR__ . '/lib.php';

$method = bootstrap(['GET', 'POST', 'PUT', 'DELETE']);   // POST/PUT/DELETE also check the CSRF token
$pdo = db();
$user = require_login();                          // guests get 401
$action = is_string($_GET['action'] ?? null) ? $_GET['action'] : '';
$id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);

/* Loads a booking and checks that the signed-in user may touch it (session ownership). */
function load_for_user(PDO $pdo, array $user, int|false $id): array
{
    if ($id === false) {
        fail(422, 'A valid booking id is required.');
    }
    $b = get_booking($pdo, $id);
    if (!$b) {
        fail(404, 'Booking not found.');
    }
    if ($user['role'] !== 'Manager' && strcasecmp($b['email'], $user['email']) !== 0) {
        fail(403, 'You can only manage your own bookings.');
    }
    return $b;
}

function booking_response(PDO $pdo, int $id, int $status = 200): never
{
    ok(['booking' => booking_to_array(get_booking($pdo, $id))], $status);
}

/* Validates the JSON body and enforces that a Member books with the signed-in email. */
function check_booking_input(PDO $pdo, array $user, array $in, ?int $ignoreId): array
{
    [$data, $errors] = validate_booking($pdo, $in, $ignoreId);
    if ($user['role'] === 'Member' && !isset($errors['email']) && strcasecmp($data['email'], $user['email']) !== 0) {
        $errors['email'] = 'Use the email you are signed in with (' . $user['email'] . ').';
    }
    return [$data, $errors];
}

/* ---------- READ ---------- */
if ($method === 'GET') {
    complete_past_bookings($pdo);
    if ($user['role'] === 'Manager') {
        $stmt = $pdo->query('SELECT * FROM bookings ORDER BY date, start_time, id');
    } else {
        $stmt = $pdo->prepare('SELECT * FROM bookings WHERE lower(email) = lower(:e) ORDER BY date, start_time, id');
        $stmt->execute([':e' => $user['email']]);
    }
    ok(['bookings' => array_map('booking_to_array', $stmt->fetchAll())]);
}

/* ---------- CREATE ---------- */
if ($method === 'POST' && $action === '') {
    $in = read_json();
    $pdo->exec('BEGIN IMMEDIATE');                // lock so two requests cannot take the same slot
    try {
        [$data, $errors] = check_booking_input($pdo, $user, $in, null);
        if ($errors) {
            $pdo->exec('ROLLBACK');
            fail(422, 'Please fix the errors in the form.', $errors);
        }
        $facility = get_facility($pdo, $data['facilityId']);
        $isTeam = $data['type'] === 'Team';
        $needsApproval = $isTeam || $data['duration'] > APPROVAL_OVER_HOURS;
        $stmt = $pdo->prepare('INSERT INTO bookings
            (facility_id, member_name, email, date, start_time, duration, type, team_name, players, status, cost, fee, reason)
            VALUES (:f, :n, :e, :d, :s, :du, :t, :tn, :p, :st, :c, 0, \'\')');
        $stmt->execute([
            ':f' => $data['facilityId'], ':n' => $data['memberName'], ':e' => $data['email'], ':d' => $data['date'],
            ':s' => $data['start'], ':du' => $data['duration'], ':t' => $data['type'],
            ':tn' => $isTeam ? $data['teamName'] : '', ':p' => $isTeam ? $data['players'] : 0,
            ':st' => $needsApproval ? 'Pending' : 'Approved',
            ':c' => round((float) $facility['price_per_hour'] * $data['duration'], 2),
        ]);
        $newId = (int) $pdo->lastInsertId();
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->exec('ROLLBACK');
        }
        throw $e;
    }
    booking_response($pdo, $newId, 201);
}

/* ---------- UPDATE (change date/time of an own Pending booking) ---------- */
if ($method === 'PUT' && $action === '') {
    require_role('Member');
    $existing = load_for_user($pdo, $user, $id);  // 404 / 403 (session ownership)
    if ($existing['status'] !== 'Pending') {
        fail(409, 'Only Pending bookings can be changed.');
    }
    $in = read_json();
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $existing = get_booking($pdo, (int) $existing['id']);   // re-read inside the lock
        if (!$existing || $existing['status'] !== 'Pending') {
            $pdo->exec('ROLLBACK');
            fail(409, 'Only Pending bookings can be changed.');
        }
        [$data, $errors] = check_booking_input($pdo, $user, $in, (int) $existing['id']);
        if ($errors) {
            $pdo->exec('ROLLBACK');
            fail(422, 'Please fix the errors in the form.', $errors);
        }
        $facility = get_facility($pdo, $data['facilityId']);
        $isTeam = $data['type'] === 'Team';
        // An edit never upgrades a Pending booking: the manager still decides
        $stmt = $pdo->prepare('UPDATE bookings SET facility_id = :f, member_name = :n, email = :e, date = :d,
            start_time = :s, duration = :du, type = :t, team_name = :tn, players = :p, status = \'Pending\', cost = :c
            WHERE id = :id AND status = \'Pending\'');
        $stmt->execute([
            ':f' => $data['facilityId'], ':n' => $data['memberName'], ':e' => $data['email'], ':d' => $data['date'],
            ':s' => $data['start'], ':du' => $data['duration'], ':t' => $data['type'],
            ':tn' => $isTeam ? $data['teamName'] : '', ':p' => $isTeam ? $data['players'] : 0,
            ':c' => round((float) $facility['price_per_hour'] * $data['duration'], 2),
            ':id' => $existing['id'],
        ]);
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->exec('ROLLBACK');
        }
        throw $e;
    }
    booking_response($pdo, (int) $existing['id']);
}

/* ---------- CANCEL (Member) ---------- */
if ($method === 'POST' && $action === 'cancel') {
    require_role('Member');
    $b = load_for_user($pdo, $user, $id);
    if (!in_array($b['status'], ACTIVE_STATUSES, true)) {
        fail(409, 'Only Pending or Approved bookings can be cancelled.');
    }
    $c = calc_cancellation($b);
    if (!$c['allowed']) {
        fail(409, 'This booking has already started and cannot be cancelled.');
    }
    $pdo->prepare("UPDATE bookings SET status = 'Cancelled', fee = :fee WHERE id = :id AND status IN ('Pending', 'Approved')")
        ->execute([':fee' => $c['fee'], ':id' => $b['id']]);
    booking_response($pdo, (int) $b['id']);
}

/* ---------- APPROVE / REJECT (Manager) ---------- */
if ($method === 'POST' && ($action === 'approve' || $action === 'reject')) {
    require_role('Manager');
    $b = load_for_user($pdo, $user, $id);
    if ($b['status'] !== 'Pending') {
        fail(409, 'Only Pending bookings can be approved or rejected.');
    }
    if ($action === 'approve') {
        if (is_past($b['date'], hour_of($b['start_time']))) {
            fail(409, 'The start time has passed. Reject this request or let it expire.');
        }
        $pdo->prepare("UPDATE bookings SET status = 'Approved' WHERE id = :id AND status = 'Pending'")
            ->execute([':id' => $b['id']]);
    } else {
        $in = read_json();
        $reason = is_string($in['reason'] ?? null) ? trim($in['reason']) : '';
        if ($reason === '' || mb_strlen($reason) > 200) {
            fail(422, 'Enter a reason (1 to 200 characters).', ['reason' => 'Please enter a reason (1 to 200 characters).']);
        }
        $pdo->prepare("UPDATE bookings SET status = 'Rejected', reason = :r WHERE id = :id AND status = 'Pending'")
            ->execute([':r' => $reason, ':id' => $b['id']]);
    }
    booking_response($pdo, (int) $b['id']);
}

/* ---------- DELETE (remove a finished booking from the list) ---------- */
if ($method === 'DELETE') {
    $b = load_for_user($pdo, $user, $id);
    if (in_array($b['status'], ACTIVE_STATUSES, true)) {
        fail(409, 'Cancel the booking first. Only Cancelled, Rejected or Completed bookings can be removed.');
    }
    $pdo->prepare('DELETE FROM bookings WHERE id = :id')->execute([':id' => $b['id']]);
    ok(['deleted' => (int) $b['id']]);
}

fail(400, 'Unknown action.');
