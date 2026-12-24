<?php
declare(strict_types=1);

$dbPath = getenv('TELEMETRY_DB') ?: dirname(__DIR__) . '/var/telemetry.sqlite';
$dbDir = dirname($dbPath);
if (!is_dir($dbDir) && !mkdir($dbDir, 0700, true) && !is_dir($dbDir)) {
    throw new RuntimeException('Unable to create database directory.');
}

$pdo = new PDO('sqlite:' . $dbPath, null, null, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$pdo->exec('PRAGMA journal_mode = WAL;');
$pdo->exec('PRAGMA foreign_keys = ON;');
$pdo->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS telemetry (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    event_time          TEXT NOT NULL,
    received_at         TEXT NOT NULL,
    source              TEXT NOT NULL,
    device_id           TEXT,
    packet_id           TEXT,
    heart_rate_bpm      REAL,
    spo2_percent        REAL,
    motion_g            REAL,
    battery_percent     REAL,
    steps               INTEGER,
    sleep_duration_hours REAL,
    rssi_dbm            INTEGER,
    signal_quality      TEXT,
    quality             TEXT NOT NULL,
    provenance_json     TEXT,
    is_test_data        INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    created_at          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(source, packet_id)
);
CREATE INDEX IF NOT EXISTS idx_telemetry_event_time ON telemetry(event_time);
CREATE INDEX IF NOT EXISTS idx_telemetry_source_event_time ON telemetry(source, event_time);
SQL);
$columns = $pdo->query('PRAGMA table_info(telemetry)')->fetchAll(PDO::FETCH_COLUMN, 1);
if (!in_array('provenance_json', $columns, true)) {
    $pdo->exec('ALTER TABLE telemetry ADD COLUMN provenance_json TEXT;');
}
@chmod($dbPath, 0600);
echo "Database ready: {$dbPath}\n";
