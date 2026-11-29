<?php
declare(strict_types=1);
/* Automated API tests (no external dependencies).
   Run from the project folder:  php tests/run_tests.php
   It starts its own PHP server on 127.0.0.1:SFB_TEST_PORT (default 8765) with a throwaway database
   (tests/tmp/test.sqlite), runs cases T01 to T30 (and T31 when the cURL extension is loaded),
   prints PASS or FAIL per case, writes tests/results.md and exits with 0 only if everything passed. */

$root = dirname(__DIR__);
require $root . '/api/config.php';                // APP_TZ, MAX_DAYS_AHEAD
date_default_timezone_set(APP_TZ);

$port = (int) (getenv('SFB_TEST_PORT') ?: 8765);
$base = 'http://127.0.0.1:' . $port;
$tmpDir = __DIR__ . '/tmp';
$dbFile = $tmpDir . '/test.sqlite';
$passcode = 'test-passcode';

/* ---------- Start the server with a fresh database ---------- */
if (!is_dir($tmpDir)) {
    mkdir($tmpDir, 0775, true);
}
foreach ([$dbFile, $dbFile . '-wal', $dbFile . '-shm', $dbFile . '-journal'] as $f) {
    if (file_exists($f)) {
        unlink($f);
    }
}
$env = array_merge(getenv(), [
    'SFB_DB_PATH' => $dbFile,
    'SFB_MANAGER_PASSCODE' => $passcode,
    'PHP_CLI_SERVER_WORKERS' => '4',              // lets T31 run two requests at once (Linux and macOS only)
]);
$proc = proc_open(
    [PHP_BINARY, '-S', '127.0.0.1:' . $port, 'router.php'],
    [0 => ['pipe', 'r'], 1 => ['file', $tmpDir . '/server.log', 'w'], 2 => ['file', $tmpDir . '/server.log', 'a']],
    $pipes,
    $root,
    $env
);
if (!is_resource($proc)) {
    fwrite(STDERR, "Could not start the PHP server.\n");
    exit(2);
}
$stopServer = static function () use (&$proc): void {
    if (is_resource($proc)) {
        proc_terminate($proc);
        proc_close($proc);
        $proc = null;
    }
};
register_shutdown_function($stopServer);

$up = false;
for ($i = 0; $i < 60 && !$up; $i++) {
    $sock = @fsockopen('127.0.0.1', $port, $errno, $errstr, 0.2);
    if ($sock) {
        fclose($sock);
        $up = true;
    } else {
        usleep(100000);
    }
}
if (!$up) {
    fwrite(STDERR, "The test server did not start on port $port (is it busy? set SFB_TEST_PORT).\n");
    $stopServer();
    exit(2);
}

/* ---------- Tiny HTTP client with one cookie jar per simulated user ---------- */
final class Client
{
    public array $cookies = [];
    public string $csrf = '';

    public function __construct(private string $base) {}

    /** @return array{status:int, headers:array<string,string>, body:string, json:?array} */
    public function request(string $method, string $path, ?array $json = null, array $headers = [], ?string $raw = null, bool $csrf = true): array
    {
        $h = ['Accept' => 'application/json'];
        $body = null;
        if ($json !== null) {
            $body = json_encode($json);
            $h['Content-Type'] = 'application/json';
        } elseif ($raw !== null) {
            $body = $raw;
        }
        if ($method !== 'GET' && $csrf && $this->csrf !== '') {
            $h['X-CSRF-Token'] = $this->csrf;
        }
        if ($this->cookies) {
            $pairs = [];
            foreach ($this->cookies as $k => $v) {
                $pairs[] = $k . '=' . $v;
            }
            $h['Cookie'] = implode('; ', $pairs);
        }
        $h = array_merge($h, $headers);
        $lines = [];
        foreach ($h as $k => $v) {
            $lines[] = $k . ': ' . $v;
        }
        $ctx = stream_context_create(['http' => [
            'method' => $method, 'header' => implode("\r\n", $lines), 'content' => $body ?? '',
            'ignore_errors' => true, 'timeout' => 15,
        ]]);
        $text = @file_get_contents($this->base . $path, false, $ctx);
        $responseHeaders = function_exists('http_get_last_response_headers')
            ? (http_get_last_response_headers() ?? [])
            : ($http_response_header ?? []);
        if ($text === false || !$responseHeaders) {
            throw new RuntimeException("No response for $method $path");
        }
        $status = 0;
        $out = [];
        foreach ($responseHeaders as $line) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $m)) {
                $status = (int) $m[1];
                $out = [];                        // keep the headers of the last response only
                continue;
            }
            if (str_contains($line, ':')) {
                [$name, $value] = explode(':', $line, 2);
                $name = strtolower(trim($name));
                $value = trim($value);
                if ($name === 'set-cookie') {
                    $pair = explode(';', $value, 2)[0];
                    if (str_contains($pair, '=')) {
                        [$ck, $cv] = explode('=', $pair, 2);
                        $this->cookies[$ck] = $cv;
                    }
                }
                $out[$name] = $value;
            }
        }
        $decoded = json_decode($text, true);
        return ['status' => $status, 'headers' => $out, 'body' => $text, 'json' => is_array($decoded) ? $decoded : null];
    }

    public function session(): array
    {
        $r = $this->request('GET', '/api/session.php');
        $this->csrf = (string) ($r['json']['csrf'] ?? '');
        return $r;
    }

    public function signInMember(string $email): array
    {
        $this->session();
        $r = $this->request('POST', '/api/session.php', ['role' => 'Member', 'email' => $email]);
        $this->csrf = (string) ($r['json']['csrf'] ?? $this->csrf);
        return $r;
    }

    public function signInManager(string $passcode): array
    {
        $this->session();
        $r = $this->request('POST', '/api/session.php', ['role' => 'Manager', 'passcode' => $passcode]);
        $this->csrf = (string) ($r['json']['csrf'] ?? $this->csrf);
        return $r;
    }
}

/* ---------- Result bookkeeping ---------- */
$results = [];
function record(string $id, string $case, string $expected, bool $pass, string $actual): void
{
    global $results;
    $results[$id] = ['id' => $id, 'case' => $case, 'expected' => $expected, 'actual' => $actual, 'pass' => $pass];
    printf("%s %s  %s\n        expected: %s\n        actual:   %s\n", $pass ? 'PASS' : 'FAIL', $id, $case, $expected, $actual);
}
function run_case(string $id, string $case, string $expected, callable $fn): void
{
    try {
        [$pass, $actual] = $fn();
        record($id, $case, $expected, (bool) $pass, (string) $actual);
    } catch (Throwable $e) {
        record($id, $case, $expected, false, 'exception: ' . $e->getMessage());
    }
}
function keys_of(?array $json): string
{
    return implode(',', array_keys((array) ($json['fields'] ?? [])));
}
function has_keys(?array $json, array $needed): bool
{
    $fields = (array) ($json['fields'] ?? []);
    foreach ($needed as $k) {
        if (!array_key_exists($k, $fields)) {
            return false;
        }
    }
    return true;
}
function day(int $offset): string
{
    return date('Y-m-d', strtotime(sprintf('%+d days', $offset)));
}
/** Valid booking body on f7 (Table Tennis Hall, no sample bookings). */
function body(array $over = []): array
{
    return $over + ['memberName' => 'Sam Student', 'email' => 'student@uni.edu', 'facilityId' => 'f7',
                    'date' => day(10), 'start' => '10:00', 'duration' => 1, 'type' => 'Individual',
                    'teamName' => '', 'players' => 0];
}

/* ---------- Simulated users ---------- */
$memberA = new Client($base);   // student@uni.edu
$memberB = new Client($base);   // lina@uni.edu
$manager = new Client($base);
$guest = new Client($base);
$attacker = new Client($base);  // used for wrong-passcode attempts so the other sessions stay clean

$a = $memberA->signInMember('student@uni.edu');
$b = $memberB->signInMember('lina@uni.edu');
$m = $manager->signInManager($passcode);
if ($a['status'] !== 200 || $b['status'] !== 200 || $m['status'] !== 200) {
    fwrite(STDERR, "Setup failed: sign-in returned {$a['status']}, {$b['status']}, {$m['status']}\n");
    $stopServer();
    exit(2);
}
$ctx = [];

/* ---------- Cases ---------- */
run_case('T01', 'GET session as guest', '200, user null, csrf present, config has today', function () use ($guest) {
    $r = $guest->request('GET', '/api/session.php');
    $j = $r['json'] ?? [];
    $pass = $r['status'] === 200 && array_key_exists('user', $j) && $j['user'] === null
        && !empty($j['csrf']) && !empty($j['config']['today']);
    return [$pass, 'status ' . $r['status'] . ', user ' . (array_key_exists('user', $j) ? json_encode($j['user']) : 'missing') . ', today ' . ($j['config']['today'] ?? 'missing')];
});

run_case('T02', 'POST booking without X-CSRF-Token', '403', function () use ($memberA) {
    $r = $memberA->request('POST', '/api/bookings.php', body(['start' => '16:00']), [], null, false);
    return [$r['status'] === 403, 'status ' . $r['status'] . ' ' . ($r['json']['error'] ?? '')];
});

run_case('T03', 'GET bookings as guest', '401', function () {
    global $base;
    $fresh = new Client($base);
    $fresh->session();
    $r = $fresh->request('GET', '/api/bookings.php');
    return [$r['status'] === 401, 'status ' . $r['status']];
});

run_case('T04', 'Member sign-in with email "abc"', '422, fields.email', function () use ($guest) {
    $guest->session();
    $r = $guest->request('POST', '/api/session.php', ['role' => 'Member', 'email' => 'abc']);
    return [$r['status'] === 422 && has_keys($r['json'], ['email']), 'status ' . $r['status'] . ', fields ' . keys_of($r['json'])];
});

run_case('T05', 'Manager sign-in with wrong passcode', '401', function () use ($attacker) {
    $attacker->session();
    $r = $attacker->request('POST', '/api/session.php', ['role' => 'Manager', 'passcode' => 'wrong']);
    return [$r['status'] === 401, 'status ' . $r['status']];
});

run_case('T06', 'Create booking with an empty JSON object', '422, fields memberName, email, facilityId, date, start, duration, type', function () use ($memberA) {
    $r = $memberA->request('POST', '/api/bookings.php', []);
    $need = ['memberName', 'email', 'facilityId', 'date', 'start', 'duration', 'type'];
    return [$r['status'] === 422 && has_keys($r['json'], $need), 'status ' . $r['status'] . ', fields ' . keys_of($r['json'])];
});

run_case('T07', 'Create with email abc, yesterday, duration 5', '422, fields email, date, duration', function () use ($memberA) {
    $r = $memberA->request('POST', '/api/bookings.php', body(['email' => 'abc', 'date' => day(-1), 'duration' => 5]));
    return [$r['status'] === 422 && has_keys($r['json'], ['email', 'date', 'duration']), 'status ' . $r['status'] . ', fields ' . keys_of($r['json'])];
});

run_case('T08', 'Team booking without team name, players above capacity', '422, fields teamName, players', function () use ($memberA) {
    $r = $memberA->request('POST', '/api/bookings.php', body(['type' => 'Team', 'teamName' => '', 'players' => 5]));
    return [$r['status'] === 422 && has_keys($r['json'], ['teamName', 'players']), 'status ' . $r['status'] . ', fields ' . keys_of($r['json'])];
});

run_case('T09', "memberName Robert'); DROP TABLE bookings;--", '422 on memberName, bookings still readable', function () use ($memberA) {
    $r = $memberA->request('POST', '/api/bookings.php', body(['memberName' => "Robert'); DROP TABLE bookings;--"]));
    $g = $memberA->request('GET', '/api/bookings.php');
    $pass = $r['status'] === 422 && has_keys($r['json'], ['memberName']) && $g['status'] === 200 && is_array($g['json']['bookings'] ?? null);
    return [$pass, 'POST ' . $r['status'] . ', fields ' . keys_of($r['json']) . '; GET bookings ' . $g['status']];
});

run_case('T10', 'POST with Content-Type text/plain', '415', function () use ($memberA) {
    $r = $memberA->request('POST', '/api/bookings.php', null, ['Content-Type' => 'text/plain'], json_encode(body()));
    return [$r['status'] === 415, 'status ' . $r['status']];
});

run_case('T11', 'Valid 1 h Individual booking in a free slot', '201, Approved, cost = price x hours (8.00)', function () use ($memberA, &$ctx) {
    $r = $memberA->request('POST', '/api/bookings.php', body());
    $bk = $r['json']['booking'] ?? [];
    $ctx['b11'] = $bk['id'] ?? 0;
    $pass = $r['status'] === 201 && ($bk['status'] ?? '') === 'Approved' && abs(($bk['cost'] ?? -1) - 8.0) < 0.001;
    return [$pass, 'status ' . $r['status'] . ', ' . ($bk['status'] ?? '?') . ', cost ' . ($bk['cost'] ?? '?')];
});

run_case('T12', 'Valid Team booking', '201, Pending', function () use ($memberA, &$ctx) {
    $r = $memberA->request('POST', '/api/bookings.php', body(['start' => '12:00', 'type' => 'Team', 'teamName' => 'Test Team', 'players' => 3]));
    $bk = $r['json']['booking'] ?? [];
    $ctx['b12'] = $bk['id'] ?? 0;
    return [$r['status'] === 201 && ($bk['status'] ?? '') === 'Pending', 'status ' . $r['status'] . ', ' . ($bk['status'] ?? '?')];
});

run_case('T13', 'Valid 3 h Individual booking', '201, Pending', function () use ($memberA, &$ctx) {
    $r = $memberA->request('POST', '/api/bookings.php', body(['date' => day(11), 'start' => '14:00', 'duration' => 3]));
    $bk = $r['json']['booking'] ?? [];
    $ctx['b13'] = $bk['id'] ?? 0;
    return [$r['status'] === 201 && ($bk['status'] ?? '') === 'Pending', 'status ' . $r['status'] . ', ' . ($bk['status'] ?? '?')];
});

run_case('T14', 'Book a slot overlapping an existing booking', '422, fields.start mentions overlap', function () use ($memberA) {
    $r = $memberA->request('POST', '/api/bookings.php', body());
    $msg = (string) ($r['json']['fields']['start'] ?? '');
    return [$r['status'] === 422 && stripos($msg, 'overlap') !== false, 'status ' . $r['status'] . ', start: ' . $msg];
});

run_case('T15', 'Book into the seeded maintenance block of f2', '422, fields.start mentions maintenance', function () use ($memberA) {
    $r = $memberA->request('POST', '/api/bookings.php', body(['facilityId' => 'f2', 'date' => day(2), 'start' => '14:00']));
    $msg = (string) ($r['json']['fields']['start'] ?? '');
    return [$r['status'] === 422 && stripos($msg, 'maintenance') !== false, 'status ' . $r['status'] . ', start: ' . $msg];
});

run_case('T16', 'PUT own Pending booking to a free time', '200, status stays Pending, GET shows new date and start', function () use ($memberA, &$ctx) {
    $new = body(['date' => day(12), 'start' => '09:00', 'duration' => 1]);   // 1 h would auto-approve on create
    $r = $memberA->request('PUT', '/api/bookings.php?id=' . $ctx['b13'], $new);
    $g = $memberA->request('GET', '/api/bookings.php');
    $found = null;
    foreach ($g['json']['bookings'] ?? [] as $bk) {
        if ($bk['id'] === $ctx['b13']) {
            $found = $bk;
        }
    }
    $pass = $r['status'] === 200 && ($r['json']['booking']['status'] ?? '') === 'Pending'
        && $found && $found['date'] === day(12) && $found['start'] === '09:00' && $found['status'] === 'Pending';
    return [$pass, 'PUT ' . $r['status'] . ', status ' . ($r['json']['booking']['status'] ?? '?') . ', GET shows ' . ($found['date'] ?? '?') . ' ' . ($found['start'] ?? '?')];
});

run_case('T17', 'PUT own Pending booking to a conflicting time', '422, fields.start', function () use ($memberA, &$ctx) {
    $r = $memberA->request('PUT', '/api/bookings.php?id=' . $ctx['b12'],
        body(['type' => 'Team', 'teamName' => 'Test Team', 'players' => 3]));   // 10:00 on day 10 is taken by T11
    return [$r['status'] === 422 && has_keys($r['json'], ['start']), 'status ' . $r['status'] . ', fields ' . keys_of($r['json'])];
});

run_case('T18', 'PUT an Approved booking', '409', function () use ($memberA, &$ctx) {
    $r = $memberA->request('PUT', '/api/bookings.php?id=' . $ctx['b11'], body(['start' => '15:00']));
    return [$r['status'] === 409, 'status ' . $r['status']];
});

run_case('T19', "Member B edits Member A's booking", '403', function () use ($memberB, &$ctx) {
    $r = $memberB->request('PUT', '/api/bookings.php?id=' . $ctx['b13'], body(['memberName' => 'Lina Captain', 'email' => 'lina@uni.edu']));
    return [$r['status'] === 403, 'status ' . $r['status']];
});

run_case('T20', 'Member calls approve, Member GETs maintenance', '403 both', function () use ($memberA) {
    $r1 = $memberA->request('POST', '/api/bookings.php?action=approve&id=2');
    $r2 = $memberA->request('GET', '/api/maintenance.php');
    return [$r1['status'] === 403 && $r2['status'] === 403, 'approve ' . $r1['status'] . ', maintenance ' . $r2['status']];
});

run_case('T21', 'Manager approves a Pending booking twice', '200 then 409', function () use ($manager, &$ctx) {
    $r1 = $manager->request('POST', '/api/bookings.php?action=approve&id=' . $ctx['b12']);
    $r2 = $manager->request('POST', '/api/bookings.php?action=approve&id=' . $ctx['b12']);
    $pass = $r1['status'] === 200 && ($r1['json']['booking']['status'] ?? '') === 'Approved' && $r2['status'] === 409;
    return [$pass, 'first ' . $r1['status'] . ', second ' . $r2['status']];
});

run_case('T22', 'Manager rejects without reason, then with reason', '422 then 200, reason stored', function () use ($manager, &$ctx) {
    $url = '/api/bookings.php?action=reject&id=' . $ctx['b13'];
    $r1 = $manager->request('POST', $url, []);
    $r2 = $manager->request('POST', $url, ['reason' => 'Court needed for a league match.']);
    $bk = $r2['json']['booking'] ?? [];
    $pass = $r1['status'] === 422 && $r2['status'] === 200 && ($bk['status'] ?? '') === 'Rejected'
        && ($bk['reason'] ?? '') === 'Court needed for a league match.';
    return [$pass, 'first ' . $r1['status'] . ', second ' . $r2['status'] . ', reason "' . ($bk['reason'] ?? '') . '"'];
});

run_case('T23', 'Member cancels more than 24 h ahead, and within 24 h', 'fee 0, and fee = 50% of cost', function () use ($memberA, &$ctx) {
    // Free cancellation: the booking from T11 (10 days ahead)
    $r1 = $memberA->request('POST', '/api/bookings.php?action=cancel&id=' . $ctx['b11']);
    // Within 24 h: a free f7 slot that starts between now + 1 h and now + 23 h, inside opening hours
    $ts = (intdiv(time(), 3600) + 2) * 3600;
    while ((int) date('G', $ts) < OPEN_HOUR || (int) date('G', $ts) > CLOSE_HOUR - 1) {
        $ts += 3600;
    }
    if ($ts > time() + 23 * 3600) {
        throw new RuntimeException('no slot found in the next 23 hours');
    }
    $c = $memberA->request('POST', '/api/bookings.php', body(['date' => date('Y-m-d', $ts), 'start' => date('H', $ts) . ':00']));
    $id = $c['json']['booking']['id'] ?? 0;
    $r2 = $memberA->request('POST', '/api/bookings.php?action=cancel&id=' . $id);
    $cost = (float) ($r2['json']['booking']['cost'] ?? 0);
    $fee2 = (float) ($r2['json']['booking']['fee'] ?? -1);
    $pass = $c['status'] === 201 && $r1['status'] === 200 && abs((float) ($r1['json']['booking']['fee'] ?? -1)) < 0.001
        && $r2['status'] === 200 && $cost > 0 && abs($fee2 - $cost * 0.5) < 0.001;
    return [$pass, 'far: ' . $r1['status'] . ' fee ' . ($r1['json']['booking']['fee'] ?? '?') . '; near (' . date('Y-m-d H:i', $ts) . '): create ' . $c['status'] . ', cancel ' . $r2['status'] . ' cost ' . $cost . ' fee ' . $fee2];
});

run_case('T24', 'Cancel a Cancelled booking, unknown id, id abc', '409, 404, 422', function () use ($memberA, &$ctx) {
    $r1 = $memberA->request('POST', '/api/bookings.php?action=cancel&id=' . $ctx['b11']);
    $r2 = $memberA->request('POST', '/api/bookings.php?action=cancel&id=99999');
    $r3 = $memberA->request('POST', '/api/bookings.php?action=cancel&id=abc');
    return [$r1['status'] === 409 && $r2['status'] === 404 && $r3['status'] === 422, $r1['status'] . ', ' . $r2['status'] . ', ' . $r3['status']];
});

run_case('T25', 'Manager adds a block overlapping bookings, then confirms', '409 with needsConfirmation and affected, then 201 and bookings Cancelled with fee 0', function () use ($manager, &$ctx) {
    $blk = ['facilityId' => 'f7', 'date' => day(10), 'start' => '09:00', 'end' => '13:00', 'reason' => 'Test maintenance'];
    $r1 = $manager->request('POST', '/api/maintenance.php', $blk);
    $r2 = $manager->request('POST', '/api/maintenance.php', $blk + ['confirm' => true]);
    $all = $manager->request('GET', '/api/bookings.php');
    $row = null;
    foreach ($all['json']['bookings'] ?? [] as $bk) {
        if ($bk['id'] === $ctx['b12']) {
            $row = $bk;
        }
    }
    $pass = $r1['status'] === 409 && ($r1['json']['needsConfirmation'] ?? false) === true && count($r1['json']['affected'] ?? []) >= 1
        && $r2['status'] === 201 && $row && $row['status'] === 'Cancelled' && abs($row['fee']) < 0.001;
    return [$pass, 'first ' . $r1['status'] . ' (affected ' . count($r1['json']['affected'] ?? []) . '), second ' . $r2['status']
        . ', booking ' . ($row['status'] ?? '?') . ' fee ' . ($row['fee'] ?? '?')];
});

run_case('T26', 'Block with end before start, and a block overlapping an existing block', '422 both', function () use ($manager) {
    $r1 = $manager->request('POST', '/api/maintenance.php', ['facilityId' => 'f6', 'date' => day(9), 'start' => '15:00', 'end' => '14:00', 'reason' => 'Bad times']);
    $r2 = $manager->request('POST', '/api/maintenance.php', ['facilityId' => 'f2', 'date' => day(2), 'start' => '14:00', 'end' => '15:00', 'reason' => 'Overlap']);
    return [$r1['status'] === 422 && has_keys($r1['json'], ['end']) && $r2['status'] === 422 && has_keys($r2['json'], ['start']),
        $r1['status'] . ' (' . keys_of($r1['json']) . '), ' . $r2['status'] . ' (' . keys_of($r2['json']) . ')'];
});

run_case('T27', 'DELETE a Pending booking, then a Cancelled own booking', '409 then 200', function () use ($memberA, &$ctx) {
    $r1 = $memberA->request('DELETE', '/api/bookings.php?id=2');                  // Sam's seeded Pending booking
    $r2 = $memberA->request('DELETE', '/api/bookings.php?id=' . $ctx['b11']);    // cancelled in T23
    return [$r1['status'] === 409 && $r2['status'] === 200, $r1['status'] . ', ' . $r2['status']];
});

run_case('T28', 'Reject reason <script>alert(1)</script>', '200; raw body has \\u003Cscript and no <script', function () use ($manager) {
    $r = $manager->request('POST', '/api/bookings.php?action=reject&id=8', ['reason' => '<script>alert(1)</script>']);
    $pass = $r['status'] === 200 && str_contains($r['body'], '\u003Cscript') && !str_contains($r['body'], '<script');
    return [$pass, 'status ' . $r['status'] . ', escaped ' . (str_contains($r['body'], '\u003Cscript') ? 'yes' : 'no') . ', raw tag ' . (str_contains($r['body'], '<script') ? 'present' : 'absent')];
});

run_case('T29', 'PUT /api/facilities.php', '405 with Allow header', function () use ($memberA) {
    $r = $memberA->request('PUT', '/api/facilities.php', []);
    return [$r['status'] === 405 && isset($r['headers']['allow']), 'status ' . $r['status'] . ', Allow: ' . ($r['headers']['allow'] ?? 'missing')];
});

if (extension_loaded('curl')) {
    run_case('T31', 'Two parallel POSTs for the same free slot', 'exactly one 201', function () use ($memberA, $base) {
        $payload = json_encode(body(['date' => day(15), 'start' => '10:00']));
        $cookie = 'sfb_session=' . $memberA->cookies['sfb_session'];
        $mh = curl_multi_init();
        $handles = [];
        for ($i = 0; $i < 2; $i++) {
            $ch = curl_init($base . '/api/bookings.php');
            curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $payload, CURLOPT_RETURNTRANSFER => true,
                CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-CSRF-Token: ' . $memberA->csrf, 'Cookie: ' . $cookie]]);
            curl_multi_add_handle($mh, $ch);
            $handles[] = $ch;
        }
        do {
            curl_multi_exec($mh, $running);
            curl_multi_select($mh, 0.2);
        } while ($running > 0);
        $codes = [];
        foreach ($handles as $ch) {
            $codes[] = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            curl_multi_remove_handle($mh, $ch);
        }
        curl_multi_close($mh);
        sort($codes);
        return [$codes === [201, 422], 'status codes ' . implode(', ', $codes)];
    });
}

run_case('T30', 'Sign out, then GET bookings with the same cookie', 'session DELETE 200, then 401', function () use ($memberA) {
    $oldCookie = $memberA->cookies['sfb_session'];
    $r1 = $memberA->request('DELETE', '/api/session.php');
    $replay = new Client($GLOBALS['base']);           // replay the old session cookie
    $replay->cookies['sfb_session'] = $oldCookie;
    $r2 = $replay->request('GET', '/api/bookings.php');
    $r3 = $memberA->request('GET', '/api/bookings.php');
    $pass = $r1['status'] === 200 && is_array($r1['json']) && array_key_exists('user', $r1['json']) && $r1['json']['user'] === null && $r2['status'] === 401 && $r3['status'] === 401;
    return [$pass, 'DELETE ' . $r1['status'] . ', old cookie ' . $r2['status'] . ', new cookie ' . $r3['status']];
});

$stopServer();

/* ---------- Summary and results.md ---------- */
ksort($results);
$passed = count(array_filter($results, static fn(array $r): bool => $r['pass']));
$total = count($results);
echo "\n==== $passed of $total cases passed ====\n";

$md = "# Test results\n\nRun on " . date('Y-m-d H:i') . ' (' . APP_TZ . '), PHP ' . PHP_VERSION . ". Result: **$passed of $total passed**.\n\n"
    . "| ID | Case | Expected | Actual | Result |\n|---|---|---|---|---|\n";
foreach ($results as $r) {
    $cell = static fn(string $t): string => str_replace(['|', "\n"], ['\\|', ' '], $t);
    $md .= '| ' . $r['id'] . ' | ' . $cell($r['case']) . ' | ' . $cell($r['expected']) . ' | ' . $cell($r['actual']) . ' | ' . ($r['pass'] ? 'PASS' : 'FAIL') . " |\n";
}
file_put_contents(__DIR__ . '/results.md', $md);
exit($passed === $total ? 0 : 1);
