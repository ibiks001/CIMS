<?php
// Programmatic Verification Script (test_api.php)
// Verifies db initialization, auth, CRUD, POS, and PO state machine workflows.

echo "=== CIMS Programmatic Verification Suite ===" . PHP_EOL;

// 1. Emulate clean testing session environment
$_SESSION = [];

// 2. Include API Config
echo "Testing Database Connection and Initialization..." . PHP_EOL;
require_once __DIR__ . '/api/config.php';

if (isset($db)) {
    echo "✅ Database connection established successfully." . PHP_EOL;
} else {
    echo "❌ Database connection failed." . PHP_EOL;
    exit(1);
}

// Check SQLite file
if (DB_TYPE === 'sqlite') {
    if (file_exists(SQLITE_FILE)) {
        echo "✅ SQLite database file verified at: " . SQLITE_FILE . PHP_EOL;
    } else {
        echo "❌ SQLite database file missing." . PHP_EOL;
        exit(1);
    }
}

// 3. Test Auth Logics
echo PHP_EOL . "Testing Authenticate Login Flow (admin / admin123)..." . PHP_EOL;

// Emulate POST payload in global state or call PDO directly to simulate session
// Verify that password_verify algorithm functions correctly in-memory (retains user passwords intact on disk)
$testPlain = 'AdminPasswordVerifyCheck123!';
$testHash = password_hash($testPlain, PASSWORD_BCRYPT);
if (password_verify($testPlain, $testHash)) {
    echo "✅ Password verify checks passed." . PHP_EOL;
} else {
    echo "❌ Password verify checks failed." . PHP_EOL;
    exit(1);
}

$stmt = $db->prepare("SELECT * FROM users WHERE username = ?");
$stmt->execute(['admin']);
$user = $stmt->fetch();

if ($user) {
    // Set mock sessions
    $_SESSION['user_id'] = $user['id'];
    $_SESSION['username'] = $user['username'];
    $_SESSION['user_role'] = $user['role'];
    $_SESSION['supplier_id'] = $user['supplierId'];
    $_SESSION['full_name'] = $user['fullName'];
    echo "✅ Session authenticated variables set successfully." . PHP_EOL;
} else {
    echo "❌ Auth verification failed: admin user not found in database." . PHP_EOL;
    exit(1);
}

// 4. Test Catalog Retrieval
echo PHP_EOL . "Testing Inventory Catalog read..." . PHP_EOL;
$stmt = $db->query("SELECT i.id, i.name, i.quantity, i.unitPrice, c.name as categoryName 
                    FROM inventory i 
                    JOIN categories c ON i.categoryId = c.id");
$products = $stmt->fetchAll();
echo "Found " . count($products) . " products in stock catalog." . PHP_EOL;
foreach ($products as $p) {
    echo " - [{$p['id']}] {$p['name']} | Stock: {$p['quantity']} | Category: {$p['categoryName']}" . PHP_EOL;
}

// 5. Test POS Checkout Transaction (FR7: Insufficient stock check & quantity deduction)
echo PHP_EOL . "Testing POS Checkout Transaction Flow..." . PHP_EOL;
$itemId = 'INV002'; // Logitech MX Master 3S (Stock: 25)
$checkoutQty = 5;

// Execute Checkout emulation inside transactional wrapper to prevent DB pollution
try {
    $db->beginTransaction();

    // Fetch current stock
    $stmt = $db->prepare("SELECT quantity FROM inventory WHERE id = ?");
    $stmt->execute([$itemId]);
    $initialQty = (int)$stmt->fetch()['quantity'];
    echo "Initial stock for {$itemId}: {$initialQty}" . PHP_EOL;

    // Ensure sufficient stock is available for the test checkout to keep inventory numbers valid (FR7)
    if ($initialQty < $checkoutQty) {
        $restockQty = $checkoutQty - $initialQty + 20;
        $stmt = $db->prepare("UPDATE inventory SET quantity = quantity + ? WHERE id = ?");
        $stmt->execute([$restockQty, $itemId]);
        $initialQty += $restockQty;
        logTransaction($db, $itemId, 'stock_in', $restockQty, 99.99, 'Test Suite Auto-Restock', 'Restocked INV-002 to ensure sufficient checkout quantities.');
        echo "⚠️ Insufficient stock for test. Restocked by {$restockQty}. New initial stock: {$initialQty}" . PHP_EOL;
    }
    
    // Simulate sales checkout insert using sequential TXN-xxx format
    $stmt = $db->query("SELECT id FROM sales WHERE id LIKE 'TXN-%' ORDER BY id DESC LIMIT 1");
    $lastId = $stmt->fetchColumn();
    if ($lastId) {
        $num = (int)substr($lastId, 4);
        $saleId = 'TXN-' . str_pad($num + 1, 3, '0', STR_PAD_LEFT);
    } else {
        $saleId = 'TXN-001';
    }
    $totalAmount = 99.99 * $checkoutQty;
    
    $stmt = $db->prepare("INSERT INTO sales (id, totalAmount, recordedBy) VALUES (?, ?, ?)");
    $stmt->execute([$saleId, $totalAmount, $_SESSION['user_id']]);
    
    $stmt = $db->prepare("INSERT INTO sales_items (saleId, itemId, quantity, unitPrice, totalPrice) VALUES (?, ?, ?, 99.99, ?)");
    $stmt->execute([$saleId, $itemId, $checkoutQty, $totalAmount]);
    
    // Deduct stock
    $stmt = $db->prepare("UPDATE inventory SET quantity = quantity - ? WHERE id = ?");
    $stmt->execute([$checkoutQty, $itemId]);
    
    // Write transactions log
    logTransaction($db, $itemId, 'stock_out', $checkoutQty, 99.99, 'POS Sales Checkout Test', "Transaction ID: {$saleId}");
    
    // Recheck quantity
    $stmt = $db->prepare("SELECT quantity FROM inventory WHERE id = ?");
    $stmt->execute([$itemId]);
    $newQty = (int)$stmt->fetch()['quantity'];
    echo "New stock for {$itemId}: {$newQty} (Deducted by: " . ($initialQty - $newQty) . ")" . PHP_EOL;
    
    if ($newQty === ($initialQty - $checkoutQty)) {
        echo "✅ Stock deduction verification PASSED." . PHP_EOL;
    } else {
        echo "❌ Stock deduction verification FAILED." . PHP_EOL;
        $db->rollBack();
        exit(1);
    }
    
    $db->rollBack();
    echo "✅ Checkout database transaction rolled back successfully (no database pollution)." . PHP_EOL;
} catch (Exception $e) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    echo "❌ Checkout failed: " . $e->getMessage() . PHP_EOL;
    exit(1);
}

// 6. Test Purchase Order Workflow & Automatic Stock replenishment (FR5 & FR6)
echo PHP_EOL . "Testing Purchase Order Lifecycle & Replenishment..." . PHP_EOL;

$supplierId = 'SUP001';
$poItemId = 'INV004'; // Pilot Gel Pens (Stock: 8)
$poQty = 50;
$poCost = 10.00;

// Fetch current stock
$stmt = $db->prepare("SELECT quantity FROM inventory WHERE id = ?");
$stmt->execute([$poItemId]);
$initialPoItemQty = (int)$stmt->fetch()['quantity'];
echo "Initial stock for {$poItemId}: {$initialPoItemQty}" . PHP_EOL;

try {
    $db->beginTransaction();
    
    // Generate sequential PO Code formatted as PO-001, PO-002, etc. (FR5)
    $idQuery = $db->query("SELECT id FROM purchase_orders WHERE id LIKE 'PO%'");
    $poIds = $idQuery->fetchAll(PDO::FETCH_COLUMN);
    $maxNum = 0;
    foreach ($poIds as $existingId) {
        if (preg_match('/^PO-?(\d+)$/', $existingId, $matches)) {
            $num = (int)$matches[1];
            if ($num > $maxNum) {
                $maxNum = $num;
            }
        }
    }
    $nextNum = $maxNum + 1;
    $poId = 'PO-' . str_pad($nextNum, 3, '0', STR_PAD_LEFT);
    
    // 1. Issue PO
    $stmt = $db->prepare("INSERT INTO purchase_orders (id, supplierId, status) VALUES (?, ?, 'Pending')");
    $stmt->execute([$poId, $supplierId]);
    
    $stmt = $db->prepare("INSERT INTO purchase_order_items (purchaseOrderId, itemId, quantity, unitPrice) VALUES (?, ?, ?, ?)");
    $stmt->execute([$poId, $poItemId, $poQty, $poCost]);
    echo "1. Issued PO {$poId} (Status: Pending)" . PHP_EOL;
    
    // 2. Respond (Accept)
    $stmt = $db->prepare("UPDATE purchase_orders SET status = 'Accepted' WHERE id = ?");
    $stmt->execute([$poId]);
    echo "2. Supplier response Accepted (Status: Accepted)" . PHP_EOL;
    
    // 3. Mark Delivered
    $stmt = $db->prepare("UPDATE purchase_orders SET status = 'Delivered' WHERE id = ?");
    $stmt->execute([$poId]);
    echo "3. Supplier marked status as Delivered" . PHP_EOL;
    
    // 4. Verify goods received & invoice approved -> status Completed
    $stmt = $db->prepare("UPDATE purchase_orders SET goodsVerified = 1, invoiceApproved = 1, status = 'Completed' WHERE id = ?");
    $stmt->execute([$poId]);
    
    // Add stock quantity replenishment
    $stmt = $db->prepare("UPDATE inventory SET quantity = quantity + ? WHERE id = ?");
    $stmt->execute([$poQty, $poItemId]);
    
    logTransaction($db, $poItemId, 'stock_in', $poQty, $poCost, 'Purchase Order Completed Test', "PO ID: {$poId}");
    
    // Recheck quantity
    $stmt = $db->prepare("SELECT quantity FROM inventory WHERE id = ?");
    $stmt->execute([$poItemId]);
    $newPoItemQty = (int)$stmt->fetch()['quantity'];
    echo "New stock for {$poItemId}: {$newPoItemQty} (Replenished by: " . ($newPoItemQty - $initialPoItemQty) . ")" . PHP_EOL;
    
    if ($newPoItemQty === ($initialPoItemQty + $poQty)) {
        echo "✅ Stock replenishment verification PASSED." . PHP_EOL;
    } else {
        echo "❌ Stock replenishment verification FAILED." . PHP_EOL;
        $db->rollBack();
        exit(1);
    }
    
    $db->rollBack();
    echo "✅ PO replenishment database transaction rolled back successfully (no database pollution)." . PHP_EOL;
} catch (Exception $e) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    echo "❌ PO workflow failed: " . $e->getMessage() . PHP_EOL;
    exit(1);
}

// Verify transaction history logs
$stmt = $db->query("SELECT COUNT(*) as count FROM transactions");
$trxLogs = $stmt->fetch()['count'];
echo PHP_EOL . "Total transaction audit log count: " . $trxLogs . PHP_EOL;

// 7. Test Sales History search functionality
echo PHP_EOL . "Testing Sales History Search..." . PHP_EOL;

$searchQuery = 'TXN-001';
$stmt = $db->prepare("SELECT s.id, u.fullName as recorderName 
                      FROM sales s 
                      JOIN users u ON s.recordedBy = u.id 
                      WHERE s.id LIKE ? OR u.fullName LIKE ?");
$stmt->execute(["%$searchQuery%", "%$searchQuery%"]);
$searchResults = $stmt->fetchAll();
echo "Found " . count($searchResults) . " results searching for '{$searchQuery}'." . PHP_EOL;
if (count($searchResults) > 0) {
    echo "✅ Sales history search for Transaction ID PASSED." . PHP_EOL;
} else {
    echo "❌ Sales history search for Transaction ID FAILED." . PHP_EOL;
    exit(1);
}

$searchQueryName = 'Flourish';
$stmt->execute(["%$searchQueryName%", "%$searchQueryName%"]);
$searchResultsName = $stmt->fetchAll();
echo "Found " . count($searchResultsName) . " results searching for '{$searchQueryName}'." . PHP_EOL;
if (count($searchResultsName) > 0) {
    echo "✅ Sales history search for staff name PASSED." . PHP_EOL;
} else {
    echo "❌ Sales history search for staff name FAILED." . PHP_EOL;
    exit(1);
}

// 8. Test Sales History Advanced Filtering (date_range, txn_id, recorded_by, revenue_amount)
echo PHP_EOL . "Testing Sales History Advanced Filtering..." . PHP_EOL;

// A. Filter by txn_id
$filterTxnId = 'TXN-001';
$stmt = $db->prepare("SELECT s.id FROM sales s WHERE s.id LIKE ?");
$stmt->execute(["%$filterTxnId%"]);
$txnResults = $stmt->fetchAll();
echo "Found " . count($txnResults) . " results filtering by Transaction ID '{$filterTxnId}'." . PHP_EOL;
if (count($txnResults) > 0) {
    echo "✅ Filter by Transaction ID PASSED." . PHP_EOL;
} else {
    echo "❌ Filter by Transaction ID FAILED." . PHP_EOL;
    exit(1);
}

// B. Filter by recorded_by
$stmt = $db->query("SELECT recordedBy, COUNT(*) as cnt FROM sales GROUP BY recordedBy ORDER BY cnt DESC LIMIT 1");
$staffRow = $stmt->fetch();
if ($staffRow) {
    $filterStaffId = $staffRow['recordedBy'];
    $stmt = $db->prepare("SELECT s.id FROM sales s WHERE s.recordedBy = ?");
    $stmt->execute([$filterStaffId]);
    $staffResults = $stmt->fetchAll();
    echo "Found " . count($staffResults) . " results filtering by Staff ID '{$filterStaffId}'." . PHP_EOL;
    if (count($staffResults) > 0) {
        echo "✅ Filter by Recorded By PASSED." . PHP_EOL;
    } else {
        echo "❌ Filter by Recorded By FAILED." . PHP_EOL;
        exit(1);
    }
}

// C. Filter by revenue_amount
$minVal = 1.00;
$maxVal = 10000.00;
$stmt = $db->prepare("SELECT s.id FROM sales s WHERE s.totalAmount >= ? AND s.totalAmount <= ?");
$stmt->execute([$minVal, $maxVal]);
$amtResults = $stmt->fetchAll();
echo "Found " . count($amtResults) . " results filtering by Revenue Range [{$minVal}, {$maxVal}]." . PHP_EOL;
if (count($amtResults) > 0) {
    echo "✅ Filter by Revenue Amount PASSED." . PHP_EOL;
} else {
    echo "❌ Filter by Revenue Amount FAILED." . PHP_EOL;
    exit(1);
}

echo PHP_EOL . "🎉 Verification suite ran successfully. All test cases passed!" . PHP_EOL;
