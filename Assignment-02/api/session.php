<?php
declare(strict_types=1);
/* GET    /api/session.php  -> CSRF token, who is signed in (null for guests) and the client config
   POST   /api/session.php  -> sign in as Member (email) or Manager (passcode)
   DELETE /api/session.php  -> sign out (the session is destroyed, a fresh CSRF token is issued) */
require __DIR__ . '/lib.php';

const LOGIN_MAX_FAILS = 5;       // wrong manager passcodes allowed ...
const LOGIN_WINDOW_SECONDS = 60; // ... within this many seconds

$method = bootstrap(['GET', 'POST', 'DELETE']);

if ($method === 'GET') {
    ok(['csrf' => $_SESSION['csrf'], 'user' => current_user(), 'config' => client_config()]);
}

if ($method === 'DELETE') {
    $_SESSION = [];                               // forget role, email and the failure counter
    session_regenerate_id(true);
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    ok(['csrf' => $_SESSION['csrf'], 'user' => null, 'config' => client_config()]);
}

$in = read_json();
$role = is_string($in['role'] ?? null) ? $in['role'] : '';
if (!in_array($role, ['Member', 'Manager'], true)) {
    fail(422, 'Role must be Member or Manager.', ['role' => 'Choose Member or Manager.']);
}

if ($role === 'Member') {
    $email = is_string($in['email'] ?? null) ? trim($in['email']) : '';
    if ($email === '' || strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        fail(422, 'Enter a valid email address.', ['email' => 'Enter a valid email address.']);
    }
} else {
    // Keep only the recent failures, then block when there are too many
    $now = time();
    $fails = array_values(array_filter(
        is_array($_SESSION['login_fails'] ?? null) ? $_SESSION['login_fails'] : [],
        static fn($t): bool => is_int($t) && $now - $t < LOGIN_WINDOW_SECONDS
    ));
    $_SESSION['login_fails'] = $fails;
    if (count($fails) >= LOGIN_MAX_FAILS) {
        fail(429, 'Too many attempts. Wait a minute and try again.');
    }

    $pass = is_string($in['passcode'] ?? null) ? $in['passcode'] : '';
    $row = db()->query("SELECT email, password_hash FROM users WHERE role = 'Manager' LIMIT 1")->fetch();
    if (!$row || $pass === '' || !password_verify($pass, $row['password_hash'])) {
        $_SESSION['login_fails'][] = $now;
        usleep(400000);                           // slow down guessing
        fail(401, 'Incorrect manager passcode.', ['passcode' => 'Incorrect manager passcode.']);
    }
    $email = $row['email'];
}

session_regenerate_id(true);                      // new session id on privilege change
$_SESSION['role'] = $role;
$_SESSION['email'] = $email;
$_SESSION['csrf'] = bin2hex(random_bytes(32));
unset($_SESSION['login_fails']);
ok(['csrf' => $_SESSION['csrf'], 'user' => current_user(), 'config' => client_config()]);
