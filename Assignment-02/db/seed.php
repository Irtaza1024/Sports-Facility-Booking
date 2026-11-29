<?php
declare(strict_types=1);
/* Reset the database: drops every table, recreates the schema and loads the sample data.
   Run from the project folder:  php db/seed.php
   Set SFB_MANAGER_PASSCODE first to choose the manager passcode (see README). */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    echo "This script can only be run from the command line.\n";
    exit(1);
}

$fromEnv = (getenv('SFB_MANAGER_PASSCODE') ?: '') !== '';
if (!$fromEnv) {
    // Generate it here so that it is created and shown exactly once, even if db() also creates a new file
    putenv('SFB_MANAGER_PASSCODE=' . bin2hex(random_bytes(6)));
    echo 'Generated manager passcode: ' . getenv('SFB_MANAGER_PASSCODE') . "\n";
}

require __DIR__ . '/../api/lib.php';
require_once __DIR__ . '/init.php';

$pdo = db();
init_database($pdo, true);                        // drop, recreate and reseed

$count = static fn(string $t): int => (int) $pdo->query('SELECT COUNT(*) FROM ' . $t)->fetchColumn();
echo 'Database: ' . realpath(DB_PATH) . "\n";
echo 'Facilities: ' . $count('facilities') . ', bookings: ' . $count('bookings')
   . ', maintenance blocks: ' . $count('maintenance_blocks') . "\n";
echo 'Manager passcode source: ' . ($fromEnv ? 'environment variable SFB_MANAGER_PASSCODE'
                                              : 'generated (shown above, not saved anywhere)') . "\n";
