<?php
declare(strict_types=1);
/* Router for the PHP built-in server:  php -S localhost:8000 router.php
   It serves only the files the browser needs and hides everything else (database, scripts, includes). */

const STATIC_TYPES = [
    'html' => 'text/html; charset=utf-8', 'css' => 'text/css; charset=utf-8',
    'js' => 'application/javascript; charset=utf-8', 'png' => 'image/png', 'jpg' => 'image/jpeg',
    'svg' => 'image/svg+xml', 'ico' => 'image/x-icon',
];

function send_security_headers(bool $html): void
{
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header('X-Frame-Options: DENY');
    if ($html) {
        header("Content-Security-Policy: default-src 'self'; img-src 'self' data:; script-src 'self'; "
             . "style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    }
}

function not_found(): never
{
    http_response_code(404);
    send_security_headers(false);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Not found';
    exit;
}

$path = rawurldecode((string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));
if ($path === '' || $path[0] !== '/' || str_contains($path, "\0") || str_contains($path, '\\')) {
    not_found();
}

/* Block hidden and internal paths */
$segments = array_values(array_filter(explode('/', $path), static fn(string $p): bool => $p !== ''));
foreach ($segments as $seg) {
    if ($seg === '..' || $seg[0] === '.') {       // path traversal and dot files (.git, .env, .htaccess)
        not_found();
    }
}
$lower = strtolower($path);
$first = strtolower($segments[0] ?? '');
if (in_array($first, ['data', 'db', 'tests'], true)) {
    not_found();
}
if (preg_match('/\.(sqlite|sqlite-wal|sqlite-shm|env)$/', $lower)) {
    not_found();
}
if ($lower === '/api/lib.php' || $lower === '/api/config.php') {      // include files, never entry points
    not_found();
}

if ($path === '/') {
    $path = '/index.html';
}

/* API scripts */
if (preg_match('#^/api/[A-Za-z0-9_]+\.php$#', $path)) {
    $file = __DIR__ . $path;
    if (!is_file($file)) {
        not_found();
    }
    send_security_headers(false);
    require $file;
    return true;
}

/* Static files from the project root (only the allowed types) */
$file = __DIR__ . $path;
$ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
if (is_file($file) && isset(STATIC_TYPES[$ext]) && dirname(realpath($file)) !== false
    && str_starts_with(realpath($file), realpath(__DIR__) . DIRECTORY_SEPARATOR)) {
    header('Content-Type: ' . STATIC_TYPES[$ext]);
    header('Content-Length: ' . (string) filesize($file));
    send_security_headers($ext === 'html');
    readfile($file);
    return true;
}

not_found();
