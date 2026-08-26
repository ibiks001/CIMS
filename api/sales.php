<?php
// CIMS Sales Management Controller (api/sales.php)
require_once __DIR__ . '/config.php';

// Requires authenticated user (Admin, Manager, or Staff can perform sales)
$userSession = requireAuth(['Administrator', 'Manager', 'Staff']);

$action = $_GET['action'] ?? 'list';
$input = json_decode(file_get_contents('php://input'), true) ?? $_POST;

switch ($action) {
    case 'list':
        $search = trim($_GET['search'] ?? '');
        $filterType = trim($_GET['filterType'] ?? '');
        
        $sql = "SELECT s.id, s.timestamp, s.totalAmount, s.recordedBy, u.fullName as recorderName 
                FROM sales s 
                JOIN users u ON s.recordedBy = u.id 
                WHERE 1=1";
        $params = [];
        
        // 1. Combine with search query if active
        if ($search !== '') {
            $sql .= " AND (s.id LIKE ? OR u.fullName LIKE ?)";
            $params[] = "%$search%";
            $params[] = "%$search%";
        }
        
        // 2. Combine with filter type if active
        if ($filterType === 'date_range') {
            $startDate = trim($_GET['startDate'] ?? '');
            $endDate = trim($_GET['endDate'] ?? '');
            
            if ($startDate !== '') {
                $sql .= " AND s.timestamp >= ?";
                $params[] = $startDate . ' 00:00:00';
            }
            if ($endDate !== '') {
                $sql .= " AND s.timestamp <= ?";
                $params[] = $endDate . ' 23:59:59';
            }
        } elseif ($filterType === 'txn_id') {
            $filterTxnId = trim($_GET['filterTxnId'] ?? '');
            if ($filterTxnId !== '') {
                $sql .= " AND s.id LIKE ?";
                $params[] = "%$filterTxnId%";
            }
        } elseif ($filterType === 'recorded_by') {
            $filterStaffId = trim($_GET['filterStaffId'] ?? '');
            if ($filterStaffId !== '') {
                $sql .= " AND s.recordedBy = ?";
                $params[] = $filterStaffId;
            }
        } elseif ($filterType === 'revenue_amount') {
            $minAmount = trim($_GET['minAmount'] ?? '');
            $maxAmount = trim($_GET['maxAmount'] ?? '');
            if ($minAmount !== '') {
                $sql .= " AND s.totalAmount >= ?";
                $params[] = (float)$minAmount;
            }
            if ($maxAmount !== '') {
                $sql .= " AND s.totalAmount <= ?";
                $params[] = (float)$maxAmount;
            }
        }
        
        $sql .= " ORDER BY s.timestamp DESC";
        
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $sales = $stmt->fetchAll();
        sendJSON($sales);
        break;

    case 'list_staff':
        $stmt = $db->query("SELECT id, fullName FROM users WHERE role IN ('Administrator', 'Manager', 'Staff') ORDER BY fullName ASC");
        $staff = $stmt->fetchAll();
        sendJSON($staff);
        break;

    case 'get_details':
        $id = $_GET['id'] ?? '';
        if (empty($id)) {
            sendJSON(["error" => "Sale ID is required."], 400);
        }
        
        $stmt = $db->prepare("SELECT s.id, s.timestamp, s.totalAmount, s.recordedBy, u.fullName as recorderName 
                              FROM sales s 
                              JOIN users u ON s.recordedBy = u.id 
                              WHERE s.id = ?");
        $stmt->execute([$id]);
        $sale = $stmt->fetch();
        
        if (!$sale) {
            sendJSON(["error" => "Sale transaction not found."], 404);
        }
        
        // Fetch sale items
        $stmt = $db->prepare("SELECT si.*, i.name as itemName 
                              FROM sales_items si 
                              JOIN inventory i ON si.itemId = i.id 
                              WHERE si.saleId = ?");
        $stmt->execute([$id]);
        $items = $stmt->fetchAll();
        
        $sale['items'] = $items;
        sendJSON($sale);
        break;

    case 'checkout':
        // Record new sales transaction (FR7)
        $items = $input['items'] ?? []; // Array of {itemId, quantity}
        
        if (empty($items)) {
            sendJSON(["error" => "No products selected for checkout."], 400);
        }
        
        try {
            $db->beginTransaction();
            
            // Generate sequential TXN-001 format ID
            $stmt = $db->query("SELECT id FROM sales WHERE id LIKE 'TXN-%' ORDER BY id DESC LIMIT 1");
            $lastId = $stmt->fetchColumn();
            if ($lastId) {
                $num = (int)substr($lastId, 4);
                $saleId = 'TXN-' . str_pad($num + 1, 3, '0', STR_PAD_LEFT);
            } else {
                $saleId = 'TXN-001';
            }
            $totalAmount = 0.0;
            
            // Prepare statements for performance and safety
            $sql = "SELECT name, quantity, unitPrice FROM inventory WHERE id = ?";
            if (defined('DB_TYPE') && DB_TYPE === 'mysql') {
                $sql .= " FOR UPDATE";
            }
            $checkStmt = $db->prepare($sql);
            $invUpdateStmt = $db->prepare("UPDATE inventory SET quantity = quantity - ? WHERE id = ?");
            $itemInsertStmt = $db->prepare("INSERT INTO sales_items (saleId, itemId, quantity, unitPrice, totalPrice) VALUES (?, ?, ?, ?, ?)");
            
            $processedItems = [];
            
            // First loop: calculate total and validate inputs/stock
            foreach ($items as $item) {
                $itemId = trim($item['itemId'] ?? '');
                $qty = (int)($item['quantity'] ?? 0);
                
                if (empty($itemId) || $qty <= 0) {
                    throw new Exception("Invalid item details in checkout list.");
                }
                
                // Fetch product details & verify stock availability (FR7)
                $checkStmt->execute([$itemId]);
                $product = $checkStmt->fetch();
                
                if (!$product) {
                    throw new Exception("Product code {$itemId} not found in inventory.");
                }
                
                $availQty = (int)$product['quantity'];
                if ($availQty < $qty) {
                    throw new Exception("Insufficient stock for product '{$product['name']}'. Available: {$availQty}, Requested: {$qty}");
                }
                
                $unitPrice = (float)$product['unitPrice'];
                $totalPrice = $unitPrice * $qty;
                $totalAmount += $totalPrice;
                
                $processedItems[] = [
                    'itemId' => $itemId,
                    'itemName' => $product['name'],
                    'quantity' => $qty,
                    'unitPrice' => $unitPrice,
                    'totalPrice' => $totalPrice
                ];
            }
            
            // Insert Sale Header first to avoid FOREIGN KEY Integrity Constraint Violation
            $stmt = $db->prepare("INSERT INTO sales (id, totalAmount, recordedBy) VALUES (?, ?, ?)");
            $stmt->execute([$saleId, $totalAmount, $userSession['id']]);
            
            // Second loop: update stock, insert items, and write audit log
            foreach ($processedItems as $procItem) {
                // Deduct stock quantity
                $invUpdateStmt->execute([$procItem['quantity'], $procItem['itemId']]);
                
                // Insert into sale items
                $itemInsertStmt->execute([$saleId, $procItem['itemId'], $procItem['quantity'], $procItem['unitPrice'], $procItem['totalPrice']]);
                
                // Log stock_out audit log (FR3.3)
                logTransaction($db, $procItem['itemId'], 'stock_out', $procItem['quantity'], $procItem['unitPrice'], 'POS Sales Checkout', "Recorded in checkout transaction: {$saleId}");
            }
            
            $db->commit();
            
            // Return transaction receipt
            sendJSON([
                "message" => "Checkout completed successfully.",
                "receipt" => [
                    "saleId" => $saleId,
                    "timestamp" => date('Y-m-d H:i:s'),
                    "totalAmount" => $totalAmount,
                    "recordedBy" => $userSession['fullName'],
                    "items" => $processedItems
                ]
            ]);
            
        } catch (Exception $e) {
            $db->rollBack();
            sendJSON(["error" => "Checkout failed: " . $e->getMessage()], 400);
        }
        break;

    default:
        sendJSON(["error" => "Invalid action."], 400);
}
