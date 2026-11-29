<?php
declare(strict_types=1);
/* =========================================================
   Schema + seed script.
   - Runs automatically the first time the API opens a new database file (see db() in lib.php).
   - Reset by hand with:  php db/seed.php   (drops all tables and seeds them again)
   Needs lib.php loaded first (add_days, today_string, config constants).
   ========================================================= */

function init_database(PDO $pdo, bool $reset): void
{
    if ($reset) {
        $pdo->exec('DROP TABLE IF EXISTS bookings');
        $pdo->exec('DROP TABLE IF EXISTS maintenance_blocks');
        $pdo->exec('DROP TABLE IF EXISTS facilities');
        $pdo->exec('DROP TABLE IF EXISTS users');
    }

    $pdo->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT NOT NULL UNIQUE,
    role          TEXT NOT NULL CHECK (role IN ('Member', 'Manager')),
    password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS facilities (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    type           TEXT NOT NULL,
    capacity       INTEGER NOT NULL CHECK (capacity > 0),
    price_per_hour REAL NOT NULL CHECK (price_per_hour >= 0),
    status         TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Closed'))
);
CREATE TABLE IF NOT EXISTS bookings (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
    member_name TEXT NOT NULL,
    email       TEXT NOT NULL,
    date        TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    start_time  TEXT NOT NULL CHECK (start_time GLOB '[0-2][0-9]:00'),
    duration    INTEGER NOT NULL CHECK (duration BETWEEN 1 AND 3),
    type        TEXT NOT NULL CHECK (type IN ('Individual', 'Team')),
    team_name   TEXT NOT NULL DEFAULT '',
    players     INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed')),
    cost        REAL NOT NULL,
    fee         REAL NOT NULL DEFAULT 0,
    reason      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_bookings_slot ON bookings (facility_id, date);
CREATE INDEX IF NOT EXISTS idx_bookings_email ON bookings (email);
CREATE TABLE IF NOT EXISTS maintenance_blocks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
    date        TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    start_time  TEXT NOT NULL CHECK (start_time GLOB '[0-2][0-9]:00'),
    end_time    TEXT NOT NULL CHECK (end_time GLOB '[0-2][0-9]:00'),
    reason      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blocks_slot ON maintenance_blocks (facility_id, date);
SQL);

    if ((int) $pdo->query('SELECT COUNT(*) FROM facilities')->fetchColumn() > 0) {
        return;                                   // already seeded
    }

    $pdo->beginTransaction();

    // Manager account: the passcode comes from the environment. If it is not set, a random one is
    // generated and shown once (error log, and the terminal when run from the command line).
    // It is never written to any file.
    $passcode = getenv('SFB_MANAGER_PASSCODE');
    if ($passcode === false || $passcode === '') {
        $passcode = bin2hex(random_bytes(6));
        error_log('[sfb] Generated manager passcode: ' . $passcode);
        if (PHP_SAPI === 'cli') {
            fwrite(STDOUT, 'Generated manager passcode: ' . $passcode . PHP_EOL);
        }
    }
    $pdo->prepare('INSERT INTO users (email, role, password_hash) VALUES (:e, :r, :h)')
        ->execute([':e' => MANAGER_EMAIL, ':r' => 'Manager', ':h' => password_hash($passcode, PASSWORD_DEFAULT)]);

    // Same facilities as Assignment 1
    $facilities = [
        ['f1', 'Court A', 'Basketball', 10, 20],
        ['f2', 'Court B', 'Badminton', 4, 12],
        ['f3', 'Main Pitch', 'Football', 22, 40],
        ['f4', 'Tennis Court 1', 'Tennis', 4, 18],
        ['f5', 'Swimming Lane Pool', 'Swimming', 20, 15],
        ['f6', 'Squash Court', 'Squash', 2, 10],
        ['f7', 'Table Tennis Hall', 'Table Tennis', 4, 8],
        ['f8', 'Volleyball Court', 'Volleyball', 12, 25],
    ];
    $insF = $pdo->prepare('INSERT INTO facilities (id, name, type, capacity, price_per_hour, status)
                           VALUES (:id, :n, :t, :c, :p, \'Open\')');
    $price = [];
    foreach ($facilities as [$id, $name, $type, $cap, $p]) {
        $insF->execute([':id' => $id, ':n' => $name, ':t' => $type, ':c' => $cap, ':p' => $p]);
        $price[$id] = $p;
    }

    // Same bookings as Assignment 1 (dates relative to today) plus one past booking that becomes Completed
    $today = today_string();
    $bookings = [
        ['f2', 'Sam Student', 'student@uni.edu', 1, '09:00', 1, 'Individual', '', 0, 'Approved', 0, ''],
        ['f4', 'Sam Student', 'student@uni.edu', 3, '14:00', 3, 'Individual', '', 0, 'Pending', 0, ''],
        ['f3', 'Lina Captain', 'lina@uni.edu', 4, '16:00', 2, 'Team', 'Falcons FC', 18, 'Pending', 0, ''],
        ['f1', 'Omar Khan', 'omar@uni.edu', 2, '10:00', 1, 'Individual', '', 0, 'Approved', 0, ''],
        ['f3', 'Lina Captain', 'lina@uni.edu', 5, '18:00', 3, 'Team', 'Eagles', 15, 'Rejected', 0, 'Pitch reserved for a league match.'],
        ['f6', 'Sam Student', 'student@uni.edu', 6, '12:00', 1, 'Individual', '', 0, 'Cancelled', 0, ''],
        ['f5', 'Maya Ortiz', 'maya@uni.edu', 1, '08:00', 2, 'Individual', '', 0, 'Approved', 0, ''],
        ['f8', 'Sam Student', 'student@uni.edu', 7, '17:00', 3, 'Individual', '', 0, 'Pending', 0, ''],
        ['f1', 'Sam Student', 'student@uni.edu', -2, '11:00', 1, 'Individual', '', 0, 'Approved', 0, ''],
    ];
    $insB = $pdo->prepare('INSERT INTO bookings
        (facility_id, member_name, email, date, start_time, duration, type, team_name, players, status, cost, fee, reason)
        VALUES (:f, :n, :e, :d, :s, :du, :t, :tn, :p, :st, :c, :fee, :r)');
    foreach ($bookings as [$fid, $name, $email, $days, $start, $dur, $type, $team, $players, $status, $fee, $reason]) {
        $insB->execute([':f' => $fid, ':n' => $name, ':e' => $email, ':d' => add_days($today, $days), ':s' => $start,
                        ':du' => $dur, ':t' => $type, ':tn' => $team, ':p' => $players, ':st' => $status,
                        ':c' => $price[$fid] * $dur, ':fee' => $fee, ':r' => $reason]);
    }

    $insM = $pdo->prepare('INSERT INTO maintenance_blocks (facility_id, date, start_time, end_time, reason)
                           VALUES (:f, :d, :s, :e, :r)');
    $insM->execute([':f' => 'f2', ':d' => add_days($today, 2), ':s' => '13:00', ':e' => '16:00', ':r' => 'Net replacement']);
    $insM->execute([':f' => 'f1', ':d' => add_days($today, 3), ':s' => '08:00', ':e' => '10:00', ':r' => 'Floor polishing']);

    $pdo->commit();
}
