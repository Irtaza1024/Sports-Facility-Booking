<?php
declare(strict_types=1);
/* GET /api/facilities.php?type=&minCapacity=&date=YYYY-MM-DD&free=1
   Returns facilities (filtered on the server) with free-slot counts for the date. */
require __DIR__ . '/lib.php';

bootstrap(['GET']);
$pdo = db();
complete_past_bookings($pdo);

$type = is_string($_GET['type'] ?? null) ? trim($_GET['type']) : '';
$minCap = filter_var($_GET['minCapacity'] ?? '', FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 1000]]);
$date = (is_string($_GET['date'] ?? null) && valid_date($_GET['date'])) ? $_GET['date'] : null;
$onlyFree = ($_GET['free'] ?? '') === '1';

$sql = 'SELECT * FROM facilities WHERE 1 = 1';
$params = [];
if ($type !== '') {
    $sql .= ' AND type = :type';
    $params[':type'] = $type;
}
if ($minCap !== false && $minCap > 0) {
    $sql .= ' AND capacity >= :cap';
    $params[':cap'] = $minCap;
}
$sql .= ' ORDER BY id';
$stmt = $pdo->prepare($sql);
$stmt->execute($params);

$list = [];
foreach ($stmt->fetchAll() as $f) {
    $free = null;
    if ($date !== null) {
        [$bookings, $blocks] = load_range($pdo, $f['id'], $date, $date);
        $free = count(array_filter(day_slots($bookings, $blocks, $date), static fn($s) => $s['status'] === 'Available'));
        if ($onlyFree && $free === 0) {
            continue;
        }
    }
    $list[] = [
        'id' => $f['id'], 'name' => $f['name'], 'type' => $f['type'], 'capacity' => (int) $f['capacity'],
        'pricePerHour' => (float) $f['price_per_hour'], 'status' => $f['status'], 'freeSlots' => $free,
    ];
}

ok([
    'facilities' => $list,
    'total' => (int) $pdo->query('SELECT COUNT(*) FROM facilities')->fetchColumn(),
    'types' => $pdo->query('SELECT DISTINCT type FROM facilities ORDER BY type')->fetchAll(PDO::FETCH_COLUMN),
    'maintenanceBlocks' => (int) $pdo->query('SELECT COUNT(*) FROM maintenance_blocks')->fetchColumn(),
]);
