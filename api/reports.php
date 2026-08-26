<?php
// CIMS Reporting & Dashboard Stats Controller (api/reports.php)
require_once __DIR__ . '/config.php';

$action = $_GET['action'] ?? 'dashboard_stats';

// Require appropriate role authorization based on the action
if ($action === 'dashboard_stats' || $action === 'list_activities') {
    $userSession = requireAuth(['Administrator', 'Manager', 'Staff', 'Supplier']);
} else {
    $userSession = requireAuth(['Administrator', 'Manager']);
}

switch ($action) {
    case 'dashboard_stats':
        // FR2: Dashboard Overview stats
        $role = $userSession['role'];
        
        if ($role === 'Supplier') {
            $supplierId = $userSession['supplierId'];
            
            // 1. Total Products supplied by this supplier
            $stmt = $db->prepare("SELECT COUNT(*) as count FROM inventory WHERE supplierId = ?");
            $stmt->execute([$supplierId]);
            $totalProducts = $stmt->fetch()['count'];
            
            // 2. Low Stock Count supplied by this supplier
            $stmt = $db->prepare("SELECT COUNT(*) as count FROM inventory WHERE supplierId = ? AND quantity <= reorderLevel");
            $stmt->execute([$supplierId]);
            $lowStockCount = $stmt->fetch()['count'];
            
            // 3. Active POs
            $stmt = $db->prepare("SELECT COUNT(*) as count FROM purchase_orders WHERE supplierId = ? AND status != 'Rejected'");
            $stmt->execute([$supplierId]);
            $activePOs = $stmt->fetch()['count'];
            
            // 4. Total Procurement Revenue (sum of completed PO totals for this supplier)
            $stmt = $db->prepare("SELECT SUM(poi.quantity * poi.unitPrice) as total 
                                  FROM purchase_orders po 
                                  JOIN purchase_order_items poi ON po.id = poi.purchaseOrderId 
                                  WHERE po.supplierId = ? AND po.status = 'Completed'");
            $stmt->execute([$supplierId]);
            $totalSales = (float)($stmt->fetch()['total'] ?? 0.0);
            
            // 5. Total Valuation of inventory supplied by this supplier
            $stmt = $db->prepare("SELECT SUM(quantity * unitPrice) as total FROM inventory WHERE supplierId = ?");
            $stmt->execute([$supplierId]);
            $inventoryValuation = (float)($stmt->fetch()['total'] ?? 0.0);
            
            // 6. Recent activities related to this supplier's products
            $stmt = $db->prepare("SELECT t.type, t.timestamp, i.name as itemName, t.quantity, t.reason, t.unitPrice 
                                  FROM transactions t 
                                  JOIN inventory i ON t.itemId = i.id 
                                  WHERE i.supplierId = ? 
                                  ORDER BY t.timestamp DESC 
                                  LIMIT 5");
            $stmt->execute([$supplierId]);
            $recentActivities = $stmt->fetchAll();
            
            sendJSON([
                "totalProducts" => $totalProducts,
                "lowStockCount" => $lowStockCount,
                "totalSuppliers" => $activePOs, // Use totalSuppliers field to pass active POs count for Suppliers
                "totalSales" => $totalSales,
                "inventoryValuation" => $inventoryValuation,
                "recentActivities" => $recentActivities
            ]);
        } else {
            // 1. Total Products
            $stmt = $db->query("SELECT COUNT(*) as count FROM inventory");
            $totalProducts = $stmt->fetch()['count'];
            
            // 2. Low Stock Count
            $stmt = $db->query("SELECT COUNT(*) as count FROM inventory WHERE quantity <= reorderLevel");
            $lowStockCount = $stmt->fetch()['count'];
            
            // 3. Active Suppliers
            $stmt = $db->query("SELECT COUNT(*) as count FROM suppliers");
            $totalSuppliers = $stmt->fetch()['count'];
            
            // 4. Total Sales Revenue
            $stmt = $db->query("SELECT SUM(totalAmount) as total FROM sales");
            $totalSales = (float)($stmt->fetch()['total'] ?? 0.0);
            
            // 5. Total Inventory Valuation
            $stmt = $db->query("SELECT SUM(quantity * unitPrice) as total FROM inventory");
            $inventoryValuation = (float)($stmt->fetch()['total'] ?? 0.0);
            
            // 6. Recent Stock Activities (joined logs)
            $stmt = $db->query("SELECT t.type, t.timestamp, i.name as itemName, t.quantity, t.reason, t.unitPrice 
                                FROM transactions t 
                                JOIN inventory i ON t.itemId = i.id 
                                ORDER BY t.timestamp DESC 
                                LIMIT 5");
            $recentActivities = $stmt->fetchAll();
            
            sendJSON([
                "totalProducts" => $totalProducts,
                "lowStockCount" => $lowStockCount,
                "totalSuppliers" => $totalSuppliers,
                "totalSales" => $totalSales,
                "inventoryValuation" => $inventoryValuation,
                "recentActivities" => $recentActivities
            ]);
        }
        break;

    case 'list_activities':
        $role = $userSession['role'];
        if ($role === 'Supplier') {
            $supplierId = $userSession['supplierId'];
            
            // Check if there are any activities in the table for this supplier. If 0, do auto-seeding.
            $stmt = $db->prepare("SELECT COUNT(*) as count FROM supplier_activities WHERE supplierId = ?");
            $stmt->execute([$supplierId]);
            $count = $stmt->fetch()['count'];
            if ((int)$count === 0) {
                // Auto-seed from existing POs
                $stmt = $db->prepare("SELECT * FROM purchase_orders WHERE supplierId = ? ORDER BY orderDate ASC");
                $stmt->execute([$supplierId]);
                $pos = $stmt->fetchAll();
                foreach ($pos as $po) {
                    $poId = $po['id'];
                    $oDate = $po['orderDate'];
                    
                    // PO Accepted
                    if (in_array($po['status'], ['Accepted', 'Processing', 'Dispatched', 'Delivered', 'Completed'])) {
                        $ins = $db->prepare("INSERT INTO supplier_activities (supplierId, type, poId, description, timestamp) VALUES (?, 'po_accepted', ?, ?, ?)");
                        $ins->execute([$supplierId, $poId, "Accepted Purchase Order " . $poId, $oDate]);
                    }
                    
                    // PO Rejected
                    if ($po['status'] === 'Rejected') {
                        $ins = $db->prepare("INSERT INTO supplier_activities (supplierId, type, poId, description, timestamp) VALUES (?, 'po_rejected', ?, ?, ?)");
                        $ins->execute([$supplierId, $poId, "Rejected Purchase Order " . $poId, $oDate]);
                    }
                    
                    // Invoice Uploaded
                    if ((int)$po['invoiceSubmitted'] === 1) {
                        $ins = $db->prepare("INSERT INTO supplier_activities (supplierId, type, poId, description, timestamp) VALUES (?, 'invoice_uploaded', ?, ?, ?)");
                        $ins->execute([$supplierId, $poId, "Uploaded invoice for " . $poId, $oDate]);
                    }
                    
                    // Invoice Approved
                    if ((int)$po['invoiceApproved'] === 1) {
                        $ins = $db->prepare("INSERT INTO supplier_activities (supplierId, type, poId, description, timestamp) VALUES (?, 'invoice_approved', ?, ?, ?)");
                        $ins->execute([$supplierId, $poId, "Invoice approved for " . $poId, $oDate]);
                    }
                    
                    // Payment Received
                    if ((int)$po['paymentSubmitted'] === 1) {
                        $ins = $db->prepare("INSERT INTO supplier_activities (supplierId, type, poId, description, timestamp) VALUES (?, 'payment_received', ?, ?, ?)");
                        $ins->execute([$supplierId, $poId, "Payment received for " . $poId, $oDate]);
                    }
                    
                    // PO Completed
                    if ($po['status'] === 'Completed') {
                        $ins = $db->prepare("INSERT INTO supplier_activities (supplierId, type, poId, description, timestamp) VALUES (?, 'po_completed', ?, ?, ?)");
                        $ins->execute([$supplierId, $poId, "Completed Purchase Order " . $poId, $oDate]);
                    }
                }
            }
            
            // Query activities
            $limit = isset($_GET['limit']) ? (int)$_GET['limit'] : 0;
            if ($limit > 0) {
                $stmt = $db->prepare("SELECT * FROM supplier_activities WHERE supplierId = :sid ORDER BY timestamp DESC, id DESC LIMIT :lim");
                $stmt->bindValue(':sid', $supplierId, PDO::PARAM_STR);
                $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
                $stmt->execute();
            } else {
                $stmt = $db->prepare("SELECT * FROM supplier_activities WHERE supplierId = ? ORDER BY timestamp DESC, id DESC");
                $stmt->execute([$supplierId]);
            }
            $activities = $stmt->fetchAll();
            sendJSON($activities);
        } else {
            sendJSON(["error" => "Access denied. Action only available for Suppliers."], 403);
        }
        break;

    case 'inventory_report':
        // Detailed inventory statistics
        $stmt = $db->query("SELECT i.id, i.name, c.name as categoryName, i.quantity, i.unitPrice, 
                                   (i.quantity * i.unitPrice) as totalValuation, s.name as supplierName 
                            FROM inventory i 
                            JOIN categories c ON i.categoryId = c.id 
                            JOIN suppliers s ON i.supplierId = s.id
                            ORDER BY i.quantity ASC");
        $report = $stmt->fetchAll();
        sendJSON($report);
        break;
        
    case 'sales_report':
        // Detailed sales with items
        $startDate = !empty($_GET['startDate']) ? $_GET['startDate'] : date('Y-m-d', strtotime('-30 days'));
        $endDate = !empty($_GET['endDate']) ? $_GET['endDate'] : date('Y-m-d');
        
        $stmt = $db->prepare("SELECT s.id, s.timestamp, s.totalAmount, u.fullName as recordedBy 
                              FROM sales s 
                              LEFT JOIN users u ON s.recordedBy = u.id 
                              WHERE date(s.timestamp) BETWEEN ? AND ? 
                              ORDER BY s.timestamp DESC");
        $stmt->execute([$startDate, $endDate]);
        $sales = $stmt->fetchAll();
        sendJSON($sales);
        break;
        
    case 'purchases_report':
        // Detailed purchase orders report
        $startDate = !empty($_GET['startDate']) ? $_GET['startDate'] : date('Y-m-d', strtotime('-30 days'));
        $endDate = !empty($_GET['endDate']) ? $_GET['endDate'] : date('Y-m-d');
        
        $stmt = $db->prepare("SELECT po.id, po.orderDate, s.name as supplierName, po.status, 
                                     po.goodsVerified, po.invoiceApproved, po.invoiceSubmitted, po.paymentSubmitted,
                                     (SELECT SUM(poi.quantity * poi.unitPrice) FROM purchase_order_items poi WHERE poi.purchaseOrderId = po.id) as totalValuation
                              FROM purchase_orders po 
                              LEFT JOIN suppliers s ON po.supplierId = s.id 
                              WHERE date(po.orderDate) BETWEEN ? AND ? 
                              ORDER BY po.orderDate DESC");
        $stmt->execute([$startDate, $endDate]);
        $purchases = $stmt->fetchAll();
        sendJSON($purchases);
        break;

    case 'export_csv':
        $type = $_GET['type'] ?? 'inventory';
        $filename = $type . "_report_" . date('Ymd_His') . ".csv";
        
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename=' . $filename);
        
        $output = fopen('php://output', 'w');
        
        if ($type === 'inventory') {
            // Headers
            fputcsv($output, ['Product Code', 'Product Name', 'Category', 'Stock Level', 'Unit Price ($)', 'Valuation ($)', 'Primary Supplier']);
            
            $stmt = $db->query("SELECT i.id, i.name, c.name as categoryName, i.quantity, i.unitPrice, 
                                       (i.quantity * i.unitPrice) as val, s.name as supplierName 
                                FROM inventory i 
                                LEFT JOIN categories c ON i.categoryId = c.id 
                                LEFT JOIN suppliers s ON i.supplierId = s.id");
            while ($row = $stmt->fetch()) {
                fputcsv($output, [$row['id'], $row['name'], $row['categoryName'], $row['quantity'], $row['unitPrice'], number_format($row['val'], 2), $row['supplierName']]);
            }
            
        } elseif ($type === 'sales') {
            fputcsv($output, ['Sale Transaction ID', 'Date & Time', 'Total Amount ($)', 'Recorded By']);
            
            $stmt = $db->query("SELECT s.id, s.timestamp, s.totalAmount, u.fullName 
                                FROM sales s 
                                LEFT JOIN users u ON s.recordedBy = u.id 
                                ORDER BY s.timestamp DESC");
            while ($row = $stmt->fetch()) {
                fputcsv($output, [$row['id'], $row['timestamp'], $row['totalAmount'], $row['fullName']]);
            }
            
        } elseif ($type === 'purchases') {
            fputcsv($output, ['PO Code', 'Order Date', 'Supplier', 'Status', 'Goods Verified', 'Invoice Approved', 'Payment Submitted', 'PO Cost ($)']);
            
            $stmt = $db->query("SELECT po.id, po.orderDate, s.name as supplierName, po.status, 
                                       po.goodsVerified, po.invoiceApproved, po.invoiceSubmitted, po.paymentSubmitted,
                                       (SELECT SUM(poi.quantity * poi.unitPrice) FROM purchase_order_items poi WHERE poi.purchaseOrderId = po.id) as cost
                                FROM purchase_orders po 
                                LEFT JOIN suppliers s ON po.supplierId = s.id 
                                ORDER BY po.orderDate DESC");
            while ($row = $stmt->fetch()) {
                fputcsv($output, [
                    $row['id'], 
                    $row['orderDate'], 
                    $row['supplierName'], 
                    $row['status'], 
                    $row['goodsVerified'] ? 'Yes' : 'No', 
                    $row['invoiceApproved'] ? 'Yes' : 'No', 
                    $row['paymentSubmitted'] ? 'Yes' : 'No', 
                    number_format($row['cost'] ?? 0.0, 2)
                ]);
            }
        }
        
        fclose($output);
        exit();
        break;

    default:
        sendJSON(["error" => "Invalid action."], 400);
}
