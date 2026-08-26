<?php
// CIMS Purchase Order Controller (api/purchase_orders.php)
require_once __DIR__ . '/config.php';

$userSession = requireAuth();

$action = $_GET['action'] ?? 'list';
$input = json_decode(file_get_contents('php://input'), true) ?? $_POST;

switch ($action) {
    case 'list':
        if ($userSession['role'] === 'Supplier') {
            // Suppliers can only view POs assigned to their supplier account
            $supplierId = $userSession['supplierId'];
            if (empty($supplierId)) {
                sendJSON([], 200);
            }
            $stmt = $db->prepare("SELECT po.*, s.name as supplierName 
                                  FROM purchase_orders po 
                                  JOIN suppliers s ON po.supplierId = s.id 
                                  WHERE po.supplierId = ? 
                                  ORDER BY po.orderDate DESC");
            $stmt->execute([$supplierId]);
        } else {
            // Admins and Managers can view all POs
            $stmt = $db->query("SELECT po.*, s.name as supplierName 
                                FROM purchase_orders po 
                                JOIN suppliers s ON po.supplierId = s.id 
                                ORDER BY po.orderDate DESC");
        }
        $pos = $stmt->fetchAll();
        sendJSON($pos);
        break;

    case 'get_details':
        $id = $_GET['id'] ?? '';
        if (empty($id)) {
            sendJSON(["error" => "Purchase Order ID is required."], 400);
        }
        
        // Fetch PO header
        $stmt = $db->prepare("SELECT po.*, s.name as supplierName, s.contact as supplierContact, s.phone as supplierPhone, s.email as supplierEmail 
                              FROM purchase_orders po 
                              JOIN suppliers s ON po.supplierId = s.id 
                              WHERE po.id = ?");
        $stmt->execute([$id]);
        $po = $stmt->fetch();
        
        if (!$po) {
            sendJSON(["error" => "Purchase Order not found."], 404);
        }
        
        // Security check for suppliers
        if ($userSession['role'] === 'Supplier' && $po['supplierId'] !== $userSession['supplierId']) {
            sendJSON(["error" => "Access denied. You do not own this purchase order."], 403);
        }
        
        // Fetch PO items
        $stmt = $db->prepare("SELECT poi.*, i.name as itemName 
                              FROM purchase_order_items poi 
                              JOIN inventory i ON poi.itemId = i.id 
                              WHERE poi.purchaseOrderId = ?");
        $stmt->execute([$id]);
        $items = $stmt->fetchAll();
        
        $po['items'] = $items;
        sendJSON($po);
        break;

    case 'create':
        requireAuth(['Administrator', 'Manager']);
        
        $supplierId = trim($input['supplierId'] ?? '');
        $expectedDeliveryDate = trim($input['expectedDeliveryDate'] ?? '');
        $officerMessage = trim($input['officerMessage'] ?? '');
        $items = $input['items'] ?? []; // Array of {itemId, quantity, unitPrice}
        
        if (empty($supplierId) || empty($items)) {
            sendJSON(["error" => "Supplier ID and at least one item are required."], 400);
        }
        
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
            
            // Insert PO Header
            $stmt = $db->prepare("INSERT INTO purchase_orders (id, supplierId, status, expectedDeliveryDate, officerMessage) VALUES (?, ?, 'Pending', ?, ?)");
            $stmt->execute([$poId, $supplierId, !empty($expectedDeliveryDate) ? $expectedDeliveryDate : null, !empty($officerMessage) ? $officerMessage : null]);
            
            // Insert PO Items
            $itemStmt = $db->prepare("INSERT INTO purchase_order_items (purchaseOrderId, itemId, quantity, unitPrice) VALUES (?, ?, ?, ?)");
            foreach ($items as $item) {
                $itemId = trim($item['itemId'] ?? '');
                $qty = (int)($item['quantity'] ?? 0);
                $price = (float)($item['unitPrice'] ?? 0.0);
                
                if (empty($itemId) || $qty <= 0 || $price < 0) {
                    throw new Exception("Invalid item details in order.");
                }
                
                $itemStmt->execute([$poId, $itemId, $qty, $price]);
            }
            
            $db->commit();
            sendJSON(["message" => "Purchase Order created successfully.", "poId" => $poId]);
        } catch (Exception $e) {
            $db->rollBack();
            sendJSON(["error" => "Failed to create Purchase Order: " . $e->getMessage()], 500);
        }
        break;

    case 'update':
        requireAuth(['Administrator', 'Manager']);
        $poId = trim($input['id'] ?? '');
        $supplierId = trim($input['supplierId'] ?? '');
        $expectedDeliveryDate = trim($input['expectedDeliveryDate'] ?? '');
        $officerMessage = trim($input['officerMessage'] ?? '');
        $items = $input['items'] ?? []; // Array of {itemId, quantity, unitPrice}
        
        if (empty($poId) || empty($supplierId) || empty($items)) {
            sendJSON(["error" => "PO ID, Supplier ID and at least one item are required."], 400);
        }
        
        // Fetch PO header and verify it's still Pending
        $stmt = $db->prepare("SELECT status FROM purchase_orders WHERE id = ?");
        $stmt->execute([$poId]);
        $po = $stmt->fetch();
        
        if (!$po) {
            sendJSON(["error" => "Purchase Order not found."], 404);
        }
        
        if ($po['status'] !== 'Pending') {
            sendJSON(["error" => "Only Pending purchase orders can be edited."], 400);
        }
        
        try {
            $db->beginTransaction();
            
            // Update PO Header
            $stmt = $db->prepare("UPDATE purchase_orders SET supplierId = ?, expectedDeliveryDate = ?, modified = 1, officerMessage = ? WHERE id = ?");
            $stmt->execute([$supplierId, !empty($expectedDeliveryDate) ? $expectedDeliveryDate : null, !empty($officerMessage) ? $officerMessage : null, $poId]);
            
            // Delete old items
            $stmt = $db->prepare("DELETE FROM purchase_order_items WHERE purchaseOrderId = ?");
            $stmt->execute([$poId]);
            
            // Insert new items
            $itemStmt = $db->prepare("INSERT INTO purchase_order_items (purchaseOrderId, itemId, quantity, unitPrice) VALUES (?, ?, ?, ?)");
            foreach ($items as $item) {
                $itemId = trim($item['itemId'] ?? '');
                $qty = (int)($item['quantity'] ?? 0);
                $price = (float)($item['unitPrice'] ?? 0.0);
                
                if (empty($itemId) || $qty <= 0 || $price < 0) {
                    throw new Exception("Invalid item details in order.");
                }
                
                $itemStmt->execute([$poId, $itemId, $qty, $price]);
            }
            
            $db->commit();
            sendJSON(["message" => "Purchase Order updated successfully."]);
        } catch (Exception $e) {
            $db->rollBack();
            sendJSON(["error" => "Failed to update Purchase Order: " . $e->getMessage()], 500);
        }
        break;

    case 'cancel':
        requireAuth(['Administrator', 'Manager']);
        $id = $input['id'] ?? '';
        
        $stmt = $db->prepare("SELECT status FROM purchase_orders WHERE id = ?");
        $stmt->execute([$id]);
        $po = $stmt->fetch();
        
        if (!$po) {
            sendJSON(["error" => "Purchase Order not found."], 404);
        }
        
        if ($po['status'] !== 'Pending') {
            sendJSON(["error" => "Only Pending purchase orders can be cancelled."], 400);
        }
        
        $stmt = $db->prepare("UPDATE purchase_orders SET status = 'Rejected', rejectionReason = 'Cancelled by administrator/manager' WHERE id = ?");
        $stmt->execute([$id]);
        
        sendJSON(["message" => "Purchase Order cancelled successfully."]);
        break;

    case 'respond':
        // Suppliers respond to Pending POs (FR6: accept/reject)
        requireAuth(['Supplier']);
        $id = $input['id'] ?? '';
        $responseStatus = trim($input['status'] ?? ''); // Accepted or Rejected
        $rejectionReason = trim($input['rejectionReason'] ?? '');
        $expectedDeliveryDate = trim($input['expectedDeliveryDate'] ?? '');
        
        $stmt = $db->prepare("SELECT * FROM purchase_orders WHERE id = ?");
        $stmt->execute([$id]);
        $po = $stmt->fetch();
        
        if (!$po) {
            sendJSON(["error" => "Purchase Order not found."], 404);
        }
        
        if ($po['supplierId'] !== $userSession['supplierId']) {
            sendJSON(["error" => "Access denied. You do not own this purchase order."], 403);
        }
        
        if ($po['status'] !== 'Pending') {
            sendJSON(["error" => "Purchase Order has already been processed."], 400);
        }
        
        if ($responseStatus === 'Rejected' && empty($rejectionReason)) {
            sendJSON(["error" => "A rejection reason is mandatory when rejecting an order."], 400);
        }
        
        if ($responseStatus === 'Accepted') {
            $stmt = $db->prepare("UPDATE purchase_orders SET status = 'Accepted', expectedDeliveryDate = ? WHERE id = ?");
            $stmt->execute([!empty($expectedDeliveryDate) ? $expectedDeliveryDate : null, $id]);
            logSupplierActivity($po['supplierId'], 'po_accepted', $id, "Accepted Purchase Order " . $id);
            sendJSON(["message" => "Purchase Order accepted."]);
        } else {
            $stmt = $db->prepare("UPDATE purchase_orders SET status = 'Rejected', rejectionReason = ? WHERE id = ?");
            $stmt->execute([$rejectionReason, $id]);
            logSupplierActivity($po['supplierId'], 'po_rejected', $id, "Rejected Purchase Order " . $id);
            sendJSON(["message" => "Purchase Order rejected."]);
        }
        break;

    case 'update_status':
        // Suppliers update status: Accepted -> Processing -> Dispatched -> Delivered
        // Admins/Managers can update as well
        $id = $input['id'] ?? '';
        $newStatus = trim($input['status'] ?? '');
        
        $stmt = $db->prepare("SELECT * FROM purchase_orders WHERE id = ?");
        $stmt->execute([$id]);
        $po = $stmt->fetch();
        
        if (!$po) {
            sendJSON(["error" => "Purchase Order not found."], 404);
        }
        
        // Supplier role checks
        if ($userSession['role'] === 'Supplier') {
            if ($po['supplierId'] !== $userSession['supplierId']) {
                sendJSON(["error" => "Access denied. You do not own this purchase order."], 403);
            }
            // Verify allowed transitions
            $allowed = ['Processing', 'Dispatched', 'Delivered'];
            if (!in_array($newStatus, $allowed)) {
                sendJSON(["error" => "Suppliers can only update status to: Processing, Dispatched, or Delivered."], 400);
            }
        } else {
            // Manager/Admin checks
            requireAuth(['Administrator', 'Manager']);
        }
        
        $stmt = $db->prepare("UPDATE purchase_orders SET status = ? WHERE id = ?");
        $stmt->execute([$newStatus, $id]);
        
        logSupplierActivity($po['supplierId'], 'delivery_status_updated', $id, "Updated " . $id . " status to " . $newStatus);
        
        sendJSON(["message" => "Purchase Order status updated to {$newStatus}."]);
        break;

    case 'submit_invoice':
        // Supplier submits invoice (FR6)
        requireAuth(['Supplier']);
        $id = $input['id'] ?? '';
        $invoiceDetails = trim($input['invoiceDetails'] ?? '');
        
        $stmt = $db->prepare("SELECT * FROM purchase_orders WHERE id = ?");
        $stmt->execute([$id]);
        $po = $stmt->fetch();
        
        if (!$po) {
            sendJSON(["error" => "Purchase Order not found."], 404);
        }
        
        if ($po['supplierId'] !== $userSession['supplierId']) {
            sendJSON(["error" => "Access denied."], 403);
        }
        
        if ($po['status'] !== 'Delivered' && $po['status'] !== 'Completed') {
            sendJSON(["error" => "Invoice can only be submitted once goods are Delivered."], 400);
        }
        
        $stmt = $db->prepare("UPDATE purchase_orders SET invoiceSubmitted = 1, invoiceDetails = ? WHERE id = ?");
        $stmt->execute([$invoiceDetails, $id]);
        
        logSupplierActivity($po['supplierId'], 'invoice_uploaded', $id, "Uploaded invoice for " . $id);
        
        sendJSON(["message" => "Invoice submitted successfully."]);
        break;

    case 'verify_and_complete':
        // Admin or Manager verifies goods and/or approves invoice (FR5)
        requireAuth(['Administrator', 'Manager']);
        $id = $input['id'] ?? '';
        $actionType = trim($input['type'] ?? ''); // 'goods' or 'invoice'
        $approve = isset($input['approve']) ? (int)$input['approve'] : 1;
        
        $stmt = $db->prepare("SELECT * FROM purchase_orders WHERE id = ?");
        $stmt->execute([$id]);
        $po = $stmt->fetch();
        
        if (!$po) {
            sendJSON(["error" => "Purchase Order not found."], 404);
        }
        
        if ($po['status'] === 'Completed') {
            sendJSON(["error" => "Purchase Order is already completed."], 400);
        }
        
        try {
            $db->beginTransaction();
            
            if ($actionType === 'goods') {
                $stmt = $db->prepare("UPDATE purchase_orders SET goodsVerified = ? WHERE id = ?");
                $stmt->execute([$approve, $id]);
            } else if ($actionType === 'invoice') {
                $stmt = $db->prepare("UPDATE purchase_orders SET invoiceApproved = ? WHERE id = ?");
                $stmt->execute([$approve, $id]);
                if ((int)$approve === 1) {
                    logSupplierActivity($po['supplierId'], 'invoice_approved', $id, "Invoice approved for " . $id);
                }
            }
            
            // Re-fetch PO details to check completion criteria
            $checkStmt = $db->prepare("SELECT * FROM purchase_orders WHERE id = ?");
            $checkStmt->execute([$id]);
            $updatedPo = $checkStmt->fetch();
            
            // Completion criteria: both goods verified AND invoice approved
            if ((int)$updatedPo['goodsVerified'] === 1 && (int)$updatedPo['invoiceApproved'] === 1) {
                // Update status to Completed
                $stmt = $db->prepare("UPDATE purchase_orders SET status = 'Completed' WHERE id = ?");
                $stmt->execute([$id]);
                
                logSupplierActivity($po['supplierId'], 'po_completed', $id, "Completed Purchase Order " . $id);
                
                // Fetch PO items
                $itemStmt = $db->prepare("SELECT * FROM purchase_order_items WHERE purchaseOrderId = ?");
                $itemStmt->execute([$id]);
                $items = $itemStmt->fetchAll();
                
                // Add quantities to inventory and write transaction log (FR5 & FR3.3)
                $invUpdate = $db->prepare("UPDATE inventory SET quantity = quantity + ? WHERE id = ?");
                foreach ($items as $item) {
                    $invUpdate->execute([$item['quantity'], $item['itemId']]);
                    
                    // Log stock_in audit trail
                    logTransaction($db, $item['itemId'], 'stock_in', $item['quantity'], $item['unitPrice'], 'Purchase Order Completed', "Intake from Completed PO: {$id}");
                }
            }
            
            $db->commit();
            sendJSON(["message" => "Verification recorded successfully.", "poStatus" => ((int)$updatedPo['goodsVerified'] === 1 && (int)$updatedPo['invoiceApproved'] === 1) ? 'Completed' : $updatedPo['status']]);
        } catch (Exception $e) {
            $db->rollBack();
            sendJSON(["error" => "Verification failed: " . $e->getMessage()], 500);
        }
        break;

    case 'submit_payment':
        // Manager or Admin records payment to supplier (FR5)
        requireAuth(['Administrator', 'Manager']);
        $id = trim($input['id'] ?? $_POST['id'] ?? '');
        $paymentDetails = trim($input['paymentDetails'] ?? $_POST['paymentDetails'] ?? '');
        
        if (empty($id)) {
            sendJSON(["error" => "Purchase Order ID is required."], 400);
        }
        
        $stmt = $db->prepare("SELECT status, supplierId FROM purchase_orders WHERE id = ?");
        $stmt->execute([$id]);
        $po = $stmt->fetch();
        
        if (!$po) {
            sendJSON(["error" => "Purchase Order not found."], 404);
        }
        
        $receiptFile = '';
        if (isset($_FILES['receipt']) && $_FILES['receipt']['error'] === UPLOAD_ERR_OK) {
            $fileTmpPath = $_FILES['receipt']['tmp_name'];
            $fileName = $_FILES['receipt']['name'];
            $fileExtension = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
            
            // Allow certain file formats
            $allowedExtensions = ['jpg', 'jpeg', 'png', 'pdf', 'doc', 'docx'];
            if (!in_array($fileExtension, $allowedExtensions)) {
                sendJSON(["error" => "Invalid file extension. Allowed formats: " . implode(', ', $allowedExtensions)], 400);
            }
            
            // Clean filename and generate unique name
            $newFileName = 'PAY_' . $id . '_' . time() . '.' . $fileExtension;
            $uploadFileDir = __DIR__ . '/../uploads/';
            $dest_path = $uploadFileDir . $newFileName;
            
            if (move_uploaded_file($fileTmpPath, $dest_path)) {
                $receiptFile = $newFileName;
            } else {
                sendJSON(["error" => "Failed to save uploaded receipt file."], 500);
            }
        }
        
        $stmt = $db->prepare("UPDATE purchase_orders SET paymentSubmitted = 1, paymentDetails = ?, paymentReceipt = ? WHERE id = ?");
        $stmt->execute([$paymentDetails, $receiptFile ?: null, $id]);
        
        logSupplierActivity($po['supplierId'], 'payment_received', $id, "Payment received for " . $id);
        
        sendJSON([
            "message" => "Supplier payment details and receipt proof recorded successfully.",
            "paymentReceipt" => $receiptFile
        ]);
        break;

    default:
        sendJSON(["error" => "Invalid action."], 400);
}
