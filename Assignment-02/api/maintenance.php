<?php
declare(strict_types=1);
/* Maintenance blocks (Manager only)
   GET    /api/maintenance.php        -> list blocks
   POST   /api/maintenance.php        -> add a block. If it overlaps active bookings the server answers 409 with the
                                         list ("affected"); repeat the request with "confirm": true to cancel those
                                         bookings (no fee) and add the block.
   DELETE /api/maintenance.php?id=N   -> remove a block */
require __DIR__ . '/lib.php';

$method = bootstrap(['GET', 'POST', 'DELETE']);
require_role('Manager');
$pdo = db();

function block_to_array(array $r): array
{
    return ['id' => (int) $r['id'], 'facilityId' => $r['facility_id'], 'date' => $r['date'],
            'start' => $r['start_time'], 'end' => $r['end_time'], 'reason' => $r['reason']];
}

if ($method === 'GET') {
    $rows = $pdo->query('SELECT * FROM maintenance_blocks ORDER BY date, start_time, id')->fetchAll();
    ok(['blocks' => array_map('block_to_array', $rows)]);
}

if ($method === 'DELETE') {
    $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) {
        fail(422, 'A valid block id is required.');
    }
    $stmt = $pdo->prepare('DELETE FROM maintenance_blocks WHERE id = :id');
    $stmt->execute([':id' => $id]);
    if ($stmt->rowCount() === 0) {
        fail(404, 'Maintenance block not found.');
    }
    ok(['deleted' => $id]);
}

/* ---------- POST: validate ---------- */
$in = read_json();
$str = static fn(string $k): string => (isset($in[$k]) && is_string($in[$k])) ? trim($in[$k]) : '';
$b = ['facilityId' => $str('facilityId'), 'date' => $str('date'), 'start' => $str('start'),
      'end' => $str('end'), 'reason' => $str('reason')];
$e = [];

$facility = $b['facilityId'] !== '' ? get_facility($pdo, $b['facilityId']) : null;
if ($b['facilityId'] === '') {
    $e['facilityId'] = 'Choose a facility.';
} elseif (!$facility) {
    $e['facilityId'] = 'That facility does not exist.';
}
if ($b['date'] === '') {
    $e['date'] = 'This field is required.';
} elseif (!valid_date($b['date'])) {
    $e['date'] = 'Enter a valid date.';
} elseif ($b['date'] < today_string()) {
    $e['date'] = 'The date cannot be in the past.';
} elseif ($b['date'] > add_days(today_string(), MAX_DAYS_AHEAD)) {
    $e['date'] = 'Blocks can only be added for the next ' . MAX_DAYS_AHEAD . ' days.';
}
if (!valid_start_time($b['start'])) {
    $e['start'] = 'Choose a start time between ' . hour_label(OPEN_HOUR) . ' and ' . hour_label(CLOSE_HOUR - 1) . '.';
}
if (!valid_end_time($b['end'])) {
    $e['end'] = 'Choose an end time between ' . hour_label(OPEN_HOUR + 1) . ' and ' . hour_label(CLOSE_HOUR) . '.';
}
if (!isset($e['start']) && !isset($e['end'])) {
    if (hour_of($b['end']) <= hour_of($b['start'])) {
        $e['end'] = 'The end time must be after the start time.';
    } elseif (!isset($e['date']) && is_past($b['date'], hour_of($b['end']))) {
        $e['date'] = 'This block is in the past.';
    }
}
if ($b['reason'] === '') {
    $e['reason'] = 'This field is required.';
} elseif (mb_strlen($b['reason']) > 80 || preg_match('/[\x00-\x1F\x7F]/', $b['reason'])) {
    $e['reason'] = 'Use at most 80 characters, without control characters.';
}
if ($e) {
    fail(422, 'Please fix the errors in the form.', $e);
}

/* ---------- POST: overlap checks (inside one lock) ---------- */
$s = hour_of($b['start']);
$en = hour_of($b['end']);
$confirm = ($in['confirm'] ?? false) === true;

$pdo->exec('BEGIN IMMEDIATE');
try {
    // 1. Overlap with an existing block of the same facility and date -> 422 on start
    $stmt = $pdo->prepare('SELECT * FROM maintenance_blocks WHERE facility_id = :f AND date = :d');
    $stmt->execute([':f' => $b['facilityId'], ':d' => $b['date']]);
    foreach ($stmt->fetchAll() as $bl) {
        $bs = hour_of($bl['start_time']);
        $be = hour_of($bl['end_time']);
        if ($s < $be && $bs < $en) {
            $pdo->exec('ROLLBACK');
            fail(422, 'Please fix the errors in the form.', [
                'start' => 'This overlaps an existing maintenance block (' . hour_label($bs) . ' to ' . hour_label($be) . ').',
            ]);
        }
    }

    // 2. Overlap with active bookings -> warning step (409) until the manager confirms
    $stmt = $pdo->prepare("SELECT * FROM bookings WHERE facility_id = :f AND date = :d AND status IN ('Pending', 'Approved')");
    $stmt->execute([':f' => $b['facilityId'], ':d' => $b['date']]);
    $affected = array_values(array_filter($stmt->fetchAll(), static function (array $r) use ($s, $en): bool {
        $bs = hour_of($r['start_time']);
        return $s < $bs + (int) $r['duration'] && $bs < $en;
    }));

    if ($affected && !$confirm) {
        $pdo->exec('ROLLBACK');
        $list = array_map(static fn(array $r): array => [
            'id' => (int) $r['id'], 'memberName' => $r['member_name'], 'status' => $r['status'],
            'description' => $facility['name'] . ', ' . $r['date'] . ', ' . $r['start_time'] . ' to '
                             . hour_label(hour_of($r['start_time']) + (int) $r['duration']),
        ], $affected);
        fail(409, 'This block overlaps existing bookings.', [], ['needsConfirmation' => true, 'affected' => $list]);
    }

    $cancel = $pdo->prepare("UPDATE bookings SET status = 'Cancelled', fee = 0, reason = :r WHERE id = :id");
    foreach ($affected as $r) {
        $cancel->execute([':r' => 'Cancelled for maintenance: ' . $b['reason'], ':id' => $r['id']]);
    }
    $ins = $pdo->prepare('INSERT INTO maintenance_blocks (facility_id, date, start_time, end_time, reason)
                          VALUES (:f, :d, :s, :e, :r)');
    $ins->execute([':f' => $b['facilityId'], ':d' => $b['date'], ':s' => $b['start'], ':e' => $b['end'], ':r' => $b['reason']]);
    $newId = (int) $pdo->lastInsertId();
    $pdo->exec('COMMIT');
} catch (Throwable $ex) {
    if ($pdo->inTransaction()) {
        $pdo->exec('ROLLBACK');
    }
    throw $ex;
}

ok(['block' => ['id' => $newId, 'facilityId' => $b['facilityId'], 'date' => $b['date'],
                'start' => $b['start'], 'end' => $b['end'], 'reason' => $b['reason']],
    'cancelled' => count($affected)], 201);
