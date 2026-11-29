<?php
declare(strict_types=1);
/* GET /api/availability.php?facility=f1&date=YYYY-MM-DD[&start=10:00&duration=2&ignore=ID]
   Returns the daily schedule and, if start+duration are given, a live conflict check
   with the next free slot. Contains no personal data, so every role may call it. */
require __DIR__ . '/lib.php';

bootstrap(['GET']);
$pdo = db();
complete_past_bookings($pdo);

$facilityId = is_string($_GET['facility'] ?? null) ? $_GET['facility'] : '';
$date = is_string($_GET['date'] ?? null) ? $_GET['date'] : '';
$facility = $facilityId !== '' ? get_facility($pdo, $facilityId) : null;
if (!$facility) {
    fail(404, 'Facility not found.');
}
if (!valid_date($date)) {
    fail(422, 'A valid date (YYYY-MM-DD) is required.', ['date' => 'Enter a valid date.']);
}

[$bookings, $blocks] = load_range($pdo, $facilityId, $date, $date);
$out = ['facility' => ['id' => $facility['id'], 'name' => $facility['name']], 'date' => $date,
        'slots' => day_slots($bookings, $blocks, $date), 'check' => null];

$start = is_string($_GET['start'] ?? null) ? $_GET['start'] : '';
$duration = filter_var($_GET['duration'] ?? '', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => MAX_DURATION]]);
$ignore = filter_var($_GET['ignore'] ?? '', FILTER_VALIDATE_INT);

if (valid_start_time($start) && $duration !== false) {
    $startH = hour_of($start);
    $ignoreId = $ignore === false ? null : $ignore;
    if ($startH + $duration > CLOSE_HOUR) {
        $out['check'] = ['state' => 'closed', 'message' => 'This booking would end after closing time (' . hour_label(CLOSE_HOUR) . ').'];
    } elseif (is_past($date, $startH)) {
        $out['check'] = ['state' => 'past', 'message' => 'That time is in the past.'];
    } else {
        $c = find_conflict_in($bookings, $blocks, $date, $startH, $duration, $ignoreId);
        if ($c) {
            $out['check'] = ['state' => 'conflict', 'message' => conflict_message($c),
                             'next' => find_next_slot($pdo, $facilityId, $date, $startH, $duration, $ignoreId)];
        } else {
            $out['check'] = ['state' => 'free', 'message' => '✔ This time is free.'];
        }
    }
}
ok($out);
