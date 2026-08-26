<?php
// CIMS Global Configuration & Database Setup
// Handles session management, CORS/JSON headers, and database connectivity.

// Display errors for development, but in production these would be off.
ini_set('display_errors', 1);
ini_set('display_startup_errors', 1);
error_reporting(E_ALL);

// Enable CORS
if (php_sapi_name() !== 'cli') {
    header("Access-Control-Allow-Origin: *");
    header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With");
    header("Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS");

    if (isset($_SERVER['REQUEST_METHOD']) && $_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
        http_response_code(200);
        exit();
    }

    // Start PHP Session securely (handling isolated tab sessions via token)
    if (session_status() === PHP_SESSION_NONE) {
        $sessionToken = $_SERVER['HTTP_X_SESSION_TOKEN'] ?? $_GET['session_token'] ?? '';
        // Sanitize token to avoid path traversal (only allow alphanumeric, commas, hyphens)
        if (!empty($sessionToken) && preg_match('/^[A-Za-z0-9,-]+$/', $sessionToken)) {
            session_id($sessionToken);
        }
        session_start();
    }
}

// Configuration options
define('DB_TYPE', 'sqlite'); // 'sqlite' or 'mysql'
define('SQLITE_FILE', __DIR__ . '/cims.db');

define('MYSQL_HOST', 'localhost');
define('MYSQL_PORT', '3306');
define('MYSQL_DB', 'cims_db');
define('MYSQL_USER', 'root');
define('MYSQL_PASS', '');

// Connect to Database
try {
    if (DB_TYPE === 'sqlite') {
        $dbExists = file_exists(SQLITE_FILE);
        $db = new PDO("sqlite:" . SQLITE_FILE);
        $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $db->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
        
        // SQLite foreign keys must be explicitly enabled per-connection
        $db->exec("PRAGMA foreign_keys = ON;");
        
        if (!$dbExists) {
            initializeSQLiteDB($db);
        }
    } else {
        // MySQL connection
        $dsn = "mysql:host=" . MYSQL_HOST . ";port=" . MYSQL_PORT . ";dbname=" . MYSQL_DB . ";charset=utf8mb4";
        $db = new PDO($dsn, MYSQL_USER, MYSQL_PASS);
        $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $db->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    }
    // Ensure password_resets table exists (FR1.3)
    $db->exec("CREATE TABLE IF NOT EXISTS password_resets (
        email VARCHAR(255) NOT NULL,
        token VARCHAR(255) NOT NULL,
        expiresAt DATETIME NOT NULL,
        PRIMARY KEY (email, token)
    );");

    // Ensure supplier_activities table exists
    if (DB_TYPE === 'sqlite') {
        $db->exec("CREATE TABLE IF NOT EXISTS supplier_activities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            supplierId VARCHAR(50) NOT NULL,
            type VARCHAR(50) NOT NULL,
            poId VARCHAR(50) NULL,
            description TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );");
    } else {
        $db->exec("CREATE TABLE IF NOT EXISTS supplier_activities (
            id INT AUTO_INCREMENT PRIMARY KEY,
            supplierId VARCHAR(50) NOT NULL,
            type VARCHAR(50) NOT NULL,
            poId VARCHAR(50) NULL,
            description TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );");
    }
} catch (PDOException $e) {
    sendJSON(["error" => "Database connection failed: " . $e->getMessage()], 500);
}

// Response helper
function sendJSON($data, $status = 200) {
    header("Content-Type: application/json; charset=UTF-8");
    http_response_code($status);
    echo json_encode($data);
    exit();
}

// Authentication Check Helper
function requireAuth($allowedRoles = []) {
    if (!isset($_SESSION['user_id'])) {
        sendJSON(["error" => "Unauthorized. Please log in."], 401);
    }
    
    if (!empty($allowedRoles)) {
        $userRole = $_SESSION['user_role'] ?? '';
        if (!in_array($userRole, $allowedRoles)) {
            sendJSON(["error" => "Access denied. Insufficient permissions."], 403);
        }
    }
    
    return [
        'id' => $_SESSION['user_id'],
        'username' => $_SESSION['username'],
        'role' => $_SESSION['user_role'],
        'supplierId' => $_SESSION['supplier_id'] ?? null,
        'fullName' => $_SESSION['full_name']
    ];
}

// Helper to generate Unique IDs
function generateUUID($prefix = '') {
    return $prefix . strtoupper(substr(md5(uniqid(mt_rand(), true)), 0, 8));
}

// Stock Transaction Log Helper
function logTransaction($db, $itemId, $type, $quantity, $unitPrice, $reason, $notes = '') {
    // Generate next sequential TRX ID (TRX-001 format)
    $stmt = $db->query("SELECT id FROM transactions WHERE id LIKE 'TRX%'");
    $existingIds = $stmt->fetchAll(PDO::FETCH_COLUMN);
    $maxNum = 0;
    foreach ($existingIds as $extId) {
        if (preg_match('/^TRX-?(\d+)$/i', $extId, $matches)) {
            $num = (int)$matches[1];
            if ($num > $maxNum) {
                $maxNum = $num;
            }
        }
    }
    $nextNum = $maxNum + 1;
    $trxId = 'TRX-' . str_pad($nextNum, 3, '0', STR_PAD_LEFT);

    $stmt = $db->prepare("INSERT INTO transactions (id, type, itemId, quantity, unitPrice, reason, notes) VALUES (?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        $trxId,
        $type,
        $itemId,
        $quantity,
        $unitPrice,
        $reason,
        $notes
    ]);
}

// Automatic DB Initializer for local SQLite testing
function initializeSQLiteDB($db) {
    // 1. Create Tables
    $queries = [
        "CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name VARCHAR(100) NOT NULL UNIQUE,
            description TEXT
        );",
        "CREATE TABLE IF NOT EXISTS suppliers (
            id VARCHAR(50) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            contact VARCHAR(255),
            phone VARCHAR(50),
            email VARCHAR(100),
            address TEXT,
            category VARCHAR(100)
        );",
        "CREATE TABLE IF NOT EXISTS users (
            id VARCHAR(50) PRIMARY KEY,
            username VARCHAR(100) NOT NULL UNIQUE,
            email VARCHAR(100) NOT NULL UNIQUE,
            password VARCHAR(255) NOT NULL,
            role VARCHAR(50) NOT NULL,
            supplierId VARCHAR(50) NULL,
            fullName VARCHAR(255) NOT NULL,
            phone VARCHAR(50),
            active TINYINT DEFAULT 1,
            FOREIGN KEY (supplierId) REFERENCES suppliers(id) ON DELETE SET NULL
        );",
        "CREATE TABLE IF NOT EXISTS inventory (
            id VARCHAR(50) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            categoryId INT NOT NULL,
            description TEXT,
            quantity INT DEFAULT 0,
            reorderLevel INT DEFAULT 10,
            unitPrice DECIMAL(10, 2) NOT NULL,
            supplierId VARCHAR(50) NOT NULL,
            FOREIGN KEY (categoryId) REFERENCES categories(id) ON UPDATE CASCADE,
            FOREIGN KEY (supplierId) REFERENCES suppliers(id) ON UPDATE CASCADE
        );",
        "CREATE TABLE IF NOT EXISTS transactions (
            id VARCHAR(50) PRIMARY KEY,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            type VARCHAR(50) NOT NULL,
            itemId VARCHAR(50) NOT NULL,
            quantity INT NOT NULL,
            unitPrice DECIMAL(10, 2) NOT NULL,
            reason VARCHAR(255) NOT NULL,
            notes TEXT,
            FOREIGN KEY (itemId) REFERENCES inventory(id) ON UPDATE CASCADE
        );",
        "CREATE TABLE IF NOT EXISTS purchase_orders (
            id VARCHAR(50) PRIMARY KEY,
            orderDate DATETIME DEFAULT CURRENT_TIMESTAMP,
            supplierId VARCHAR(50) NOT NULL,
            status VARCHAR(50) DEFAULT 'Pending',
            invoiceApproved TINYINT DEFAULT 0,
            goodsVerified TINYINT DEFAULT 0,
            rejectionReason TEXT,
            expectedDeliveryDate DATETIME,
            invoiceSubmitted TINYINT DEFAULT 0,
            invoiceDetails TEXT,
            paymentSubmitted TINYINT DEFAULT 0,
            paymentDetails TEXT,
            paymentReceipt VARCHAR(255) NULL,
            modified TINYINT DEFAULT 0,
            officerMessage VARCHAR(255) DEFAULT NULL,
            FOREIGN KEY (supplierId) REFERENCES suppliers(id) ON UPDATE CASCADE
        );",
        "CREATE TABLE IF NOT EXISTS purchase_order_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            purchaseOrderId VARCHAR(50) NOT NULL,
            itemId VARCHAR(50) NOT NULL,
            quantity INT NOT NULL,
            unitPrice DECIMAL(10, 2) NOT NULL,
            FOREIGN KEY (purchaseOrderId) REFERENCES purchase_orders(id) ON DELETE CASCADE,
            FOREIGN KEY (itemId) REFERENCES inventory(id) ON UPDATE CASCADE
        );",
        "CREATE TABLE IF NOT EXISTS sales (
            id VARCHAR(50) PRIMARY KEY,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            totalAmount DECIMAL(10, 2) NOT NULL,
            recordedBy VARCHAR(50) NOT NULL,
            FOREIGN KEY (recordedBy) REFERENCES users(id) ON UPDATE CASCADE
        );",
        "CREATE TABLE IF NOT EXISTS sales_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            saleId VARCHAR(50) NOT NULL,
            itemId VARCHAR(50) NOT NULL,
            quantity INT NOT NULL,
            unitPrice DECIMAL(10, 2) NOT NULL,
            totalPrice DECIMAL(10, 2) NOT NULL,
            FOREIGN KEY (saleId) REFERENCES sales(id) ON DELETE CASCADE,
            FOREIGN KEY (itemId) REFERENCES inventory(id) ON UPDATE CASCADE
        );"
    ];

    foreach ($queries as $q) {
        $db->exec($q);
    }

    // 2. Insert Seed Data (Same as seed.sql)
    $db->exec("INSERT INTO categories (id, name, description) VALUES
        (1, 'Electronics', 'Laptops, tablets, mice, keyboards, and tech accessories'),
        (2, 'Stationery', 'Notebooks, pens, paper, binders, and classroom essentials'),
        (3, 'Apparel', 'Branded university hoodies, t-shirts, caps, and outerwear');");

    $db->exec("INSERT INTO suppliers (id, name, contact, phone, email, address, category) VALUES
        ('SUP001', 'Campus Tech Distributors', 'Alice Johnson', '+1-555-0199', 'orders@campustech.com', '100 Innovation Way, Tech Park', 'Electronics'),
        ('SUP002', 'Elite Stationery Supplies', 'Bob Smith', '+1-555-0123', 'sales@elitestationery.com', '45 College Avenue, Academic District', 'Stationery'),
        ('SUP003', 'Vanguard Uniforms & Apparel', 'Claire Davis', '+1-555-0144', 'contact@vanguarduniforms.com', '88 Fashion Blvd, Garment City', 'Apparel');");

    $db->exec("INSERT INTO users (id, username, email, password, role, supplierId, fullName, phone, active) VALUES
        ('admin', 'admin', 'admin@cims.com', '\$2y\$10\$F640De/JCiXVtBKRb681y.OgarKYfPNp0fy49.IbmNd6.H6UVhPdy', 'Administrator', NULL, 'Jane Doe (Admin)', '+1-555-0101', 1),
        ('manager', 'manager', 'manager@cims.com', '\$2y\$10\$aLGMTlNi6sW2FZu/.0uwpeUJXNH4U1DDhdeOtAf3/gs5j.2YyHPOO', 'Manager', NULL, 'John Smith (Manager)', '+1-555-0102', 1),
        ('staff', 'staff', 'staff@cims.com', '\$2y\$10\$UG5kx02LJRApK0bEBC3i8.FQyApLuI2bcWp78TClkdeqvWPd8Zlp.', 'Staff', NULL, 'Mark Jones (Retail Staff)', '+1-555-0103', 1),
        ('supplier1', 'supplier1', 'supplier@cims.com', '\$2y\$10\$KT0H6hrzTbsxwQINoG4NfeLMxq8iQ54HSMEKdzprwK74gFYxkH/yy', 'Supplier', 'SUP001', 'Alice Johnson (Tech)', '+1-555-0199', 1),
        ('supplier2', 'supplier2', 'supplier2@cims.com', '\$2y\$10\$KT0H6hrzTbsxwQINoG4NfeLMxq8iQ54HSMEKdzprwK74gFYxkH/yy', 'Supplier', 'SUP002', 'Bob Smith (Stationery)', '+1-555-0123', 1);");

    $db->exec("INSERT INTO inventory (id, name, categoryId, description, quantity, reorderLevel, unitPrice, supplierId) VALUES
        ('INV001', 'ThinkPad L14 Gen 4', 1, '14-inch Business Laptop, Ryzen 5, 16GB RAM, 512GB SSD', 15, 5, 899.99, 'SUP001'),
        ('INV002', 'Logitech MX Master 3S', 1, 'Ergonomic wireless mouse with silent clicks, Pale Grey', 25, 10, 99.99, 'SUP001'),
        ('INV003', 'Premium Notebook A4', 2, '5-subject spiral-bound notebook, 200 pages, ruled', 150, 30, 4.99, 'SUP002'),
        ('INV004', 'Pilot Gel Pens (12-Pack)', 2, 'Retractable rolling ball gel pens, black ink, fine point', 8, 20, 14.50, 'SUP002'),
        ('INV005', 'University Hoodie (Navy)', 3, 'Heavyweight cotton pullover hoodie with gold seal embroidery', 45, 15, 49.99, 'SUP003');");

    $db->exec("INSERT INTO transactions (id, timestamp, type, itemId, quantity, unitPrice, reason, notes) VALUES
        ('TRX001', datetime('now', '-5 days'), 'stock_in', 'INV001', 15, 899.99, 'New shipment received', 'Initial inventory batch intake'),
        ('TRX002', datetime('now', '-5 days'), 'stock_in', 'INV002', 25, 99.99, 'New shipment received', 'Initial inventory batch intake'),
        ('TRX003', datetime('now', '-5 days'), 'stock_in', 'INV003', 150, 4.99, 'New shipment received', 'Initial inventory batch intake'),
        ('TRX004', datetime('now', '-5 days'), 'stock_in', 'INV004', 8, 14.50, 'New shipment received', 'Initial inventory batch intake'),
        ('TRX005', datetime('now', '-5 days'), 'stock_in', 'INV005', 45, 49.99, 'New shipment received', 'Initial inventory batch intake');");
}

function validatePasswordStrength($password) {
    if (strlen($password) < 8) {
        return "Password must be at least 8 characters long.";
    }
    if (!preg_match('/[A-Z]/', $password)) {
        return "Password must contain at least one uppercase letter.";
    }
    if (!preg_match('/[a-z]/', $password)) {
        return "Password must contain at least one lowercase letter.";
    }
    if (!preg_match('/[0-9]/', $password)) {
        return "Password must contain at least one number.";
    }
    if (!preg_match('/[!@#$%^&*(),.?":{}|<>]/', $password)) {
        return "Password must contain at least one special character.";
    }
    return true;
}

function logSupplierActivity($supplierId, $type, $poId, $description) {
    global $db;
    try {
        $stmt = $db->prepare("INSERT INTO supplier_activities (supplierId, type, poId, description) VALUES (?, ?, ?, ?)");
        $stmt->execute([$supplierId, $type, $poId, $description]);
    } catch (Exception $e) {
        error_log("Failed to log supplier activity: " . $e->getMessage());
    }
}
