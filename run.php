<?php
// CIMS Server Launcher (run.php)
// Probes for an available port and starts the PHP built-in web server.

$startPort = 8081;
$host = '127.0.0.1';
$port = $startPort;

echo "Finding an available localhost port starting from {$startPort}..." . PHP_EOL;

while ($port < 9000) {
    $connection = @fsockopen($host, $port, $errno, $errstr, 0.1);
    if (!is_resource($connection)) {
        // Port is free
        break;
    }
    fclose($connection);
    $port++;
}

echo "✅ Port {$port} is available!" . PHP_EOL;
echo "🚀 Starting CIMS local server at http://localhost:{$port}" . PHP_EOL;
echo "Press Ctrl+C to stop the server." . PHP_EOL . PHP_EOL;

// Start PHP development server on the free port
passthru("php -S 127.0.0.1:{$port}");
