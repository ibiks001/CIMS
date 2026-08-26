<?php
// CIMS Stock & Product Management Controller (api/inventory.php)
require_once __DIR__ . '/config.php';

// Requires authenticated user (except Suppliers who have separate flows for write actions)
$userSession = requireAuth(['Administrator', 'Manager', 'Staff', 'Supplier']);

$action = $_GET['action'] ?? 'list_products';
$input = json_decode(file_get_contents('php://input'), true) ?? $_POST;

switch ($action) {
    // === Category Management (FR3.2) ===
    case 'list_categories':
        $stmt = $db->query("SELECT c.id, c.name, c.description, COUNT(i.id) as productCount 
                            FROM categories c LEFT JOIN inventory i ON c.id = i.categoryId 
                            GROUP BY c.id, c.name, c.description");
        $categories = $stmt->fetchAll();
        sendJSON($categories);
        break;
        
    case 'create_category':
        requireAuth(['Administrator', 'Manager']);
        $name = trim($input['name'] ?? '');
        $description = trim($input['description'] ?? '');
        
        if (empty($name)) {
            sendJSON(["error" => "Category name is required."], 400);
        }
        
        $stmt = $db->prepare("SELECT id FROM categories WHERE name = ?");
        $stmt->execute([$name]);
        if ($stmt->fetch()) {
            sendJSON(["error" => "Category name already exists."], 400);
        }
        
        $stmt = $db->prepare("INSERT INTO categories (name, description) VALUES (?, ?)");
        $stmt->execute([$name, $description]);
        sendJSON(["message" => "Category created successfully.", "categoryId" => $db->lastInsertId()]);
        break;
        
    case 'update_category':
        requireAuth(['Administrator', 'Manager']);
        $id = (int)($input['id'] ?? 0);
        $name = trim($input['name'] ?? '');
        $description = trim($input['description'] ?? '');
        
        if ($id <= 0 || empty($name)) {
            sendJSON(["error" => "Invalid inputs."], 400);
        }
        
        $stmt = $db->prepare("SELECT id FROM categories WHERE name = ? AND id != ?");
        $stmt->execute([$name, $id]);
        if ($stmt->fetch()) {
            sendJSON(["error" => "Category name already in use."], 400);
        }
        
        $stmt = $db->prepare("UPDATE categories SET name = ?, description = ? WHERE id = ?");
        $stmt->execute([$name, $description, $id]);
        sendJSON(["message" => "Category updated successfully."]);
        break;
        
    case 'delete_category':
        requireAuth(['Administrator', 'Manager']);
        $id = (int)($input['id'] ?? 0);
        
        // Prevent deleting if category has products
        $stmt = $db->prepare("SELECT COUNT(*) as count FROM inventory WHERE categoryId = ?");
        $stmt->execute([$id]);
        $res = $stmt->fetch();
        if ((int)$res['count'] > 0) {
            sendJSON(["error" => "Cannot delete category. It contains active products."], 400);
        }
        
        $stmt = $db->prepare("DELETE FROM categories WHERE id = ?");
        $stmt->execute([$id]);
        sendJSON(["message" => "Category deleted successfully."]);
        break;

    // === Product Management (FR3.1 / FR3.3 / FR4) ===
    case 'list_products':
        $stmt = $db->query("SELECT i.id, i.name, i.categoryId, c.name as categoryName, i.description, 
                                   i.quantity, i.reorderLevel, i.unitPrice, i.supplierId, s.name as supplierName 
                            FROM inventory i 
                            JOIN categories c ON i.categoryId = c.id
                            JOIN suppliers s ON i.supplierId = s.id
                            ORDER BY CAST(REPLACE(REPLACE(i.id, 'INV-', ''), 'INV', '') AS INTEGER) ASC");
        $products = $stmt->fetchAll();
        sendJSON($products);
        break;
        
    case 'create_product':
        requireAuth(['Administrator', 'Manager']);
        
        $id = trim($input['id'] ?? '');
        if (empty($id)) {
            $stmt = $db->query("SELECT id FROM inventory WHERE id LIKE 'INV%'");
            $existingIds = $stmt->fetchAll(PDO::FETCH_COLUMN);
            $maxNum = 0;
            foreach ($existingIds as $extId) {
                if (preg_match('/^INV-?(\d+)$/', $extId, $matches)) {
                    $num = (int)$matches[1];
                    if ($num > $maxNum) {
                        $maxNum = $num;
                    }
                }
            }
            $nextNum = $maxNum + 1;
            $id = 'INV-' . str_pad($nextNum, 3, '0', STR_PAD_LEFT);
        }
        
        $name = trim($input['name'] ?? '');
        $categoryId = (int)($input['categoryId'] ?? 0);
        $description = trim($input['description'] ?? '');
        $quantity = (int)($input['quantity'] ?? 0);
        $reorderLevel = (int)($input['reorderLevel'] ?? 10);
        $unitPrice = (float)($input['unitPrice'] ?? 0.0);
        $supplierId = trim($input['supplierId'] ?? '');
        
        if (empty($id) || empty($name) || $categoryId <= 0 || empty($supplierId) || $unitPrice < 0) {
            sendJSON(["error" => "Please fill in all required fields and ensure numeric values are valid."], 400);
        }
        
        // Check uniqueness of ID
        $stmt = $db->prepare("SELECT id FROM inventory WHERE id = ?");
        $stmt->execute([$id]);
        if ($stmt->fetch()) {
            sendJSON(["error" => "Product ID already exists. Please choose a unique code."], 400);
        }
        
        // Insert product
        $stmt = $db->prepare("INSERT INTO inventory (id, name, categoryId, description, quantity, reorderLevel, unitPrice, supplierId) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$id, $name, $categoryId, $description, $quantity, $reorderLevel, $unitPrice, $supplierId]);
        
        // Log transaction if initial quantity > 0
        if ($quantity > 0) {
            logTransaction($db, $id, 'stock_in', $quantity, $unitPrice, 'Product Initial Seeding', 'Initial inventory batch intake upon registration');
        }
        
        sendJSON(["message" => "Product added successfully.", "productId" => $id]);
        break;
        
    case 'update_product':
        requireAuth(['Administrator', 'Manager']);
        
        $id = trim($input['id'] ?? '');
        $name = trim($input['name'] ?? '');
        $categoryId = (int)($input['categoryId'] ?? 0);
        $description = trim($input['description'] ?? '');
        $reorderLevel = (int)($input['reorderLevel'] ?? 10);
        $unitPrice = (float)($input['unitPrice'] ?? 0.0);
        $supplierId = trim($input['supplierId'] ?? '');
        
        if (empty($id) || empty($name) || $categoryId <= 0 || empty($supplierId) || $unitPrice < 0) {
            sendJSON(["error" => "Missing required product fields."], 400);
        }
        
        $stmt = $db->prepare("UPDATE inventory SET name = ?, categoryId = ?, description = ?, reorderLevel = ?, unitPrice = ?, supplierId = ? WHERE id = ?");
        $stmt->execute([$name, $categoryId, $description, $reorderLevel, $unitPrice, $supplierId, $id]);
        
        sendJSON(["message" => "Product information updated successfully."]);
        break;
        
    case 'adjust_stock':
        // Handle manual adjustments (FR3.3 and FR14 stock adjustments)
        requireAuth(['Administrator', 'Manager']);
        
        $id = trim($input['id'] ?? '');
        $newQuantity = (int)($input['quantity'] ?? -1);
        $reason = trim($input['reason'] ?? ''); // e.g. Damaged item removed, Expired item removed, Correction
        $notes = trim($input['notes'] ?? '');
        
        if (empty($id) || $newQuantity < 0 || empty($reason)) {
            sendJSON(["error" => "Missing parameters for stock adjustment."], 400);
        }
        
        // Fetch current quantity
        $stmt = $db->prepare("SELECT quantity, unitPrice FROM inventory WHERE id = ?");
        $stmt->execute([$id]);
        $prod = $stmt->fetch();
        
        if (!$prod) {
            sendJSON(["error" => "Product not found."], 404);
        }
        
        $oldQuantity = (int)$prod['quantity'];
        $diff = $newQuantity - $oldQuantity;
        
        if ($diff === 0) {
            sendJSON(["message" => "No changes made to quantity."]);
        }
        
        $type = $diff > 0 ? 'stock_in' : 'stock_out';
        
        // Update database
        $updateStmt = $db->prepare("UPDATE inventory SET quantity = ? WHERE id = ?");
        $updateStmt->execute([$newQuantity, $id]);
        
        // Log transaction
        logTransaction($db, $id, $type, abs($diff), $prod['unitPrice'], $reason, $notes);
        
        sendJSON(["message" => "Stock adjusted successfully.", "newQuantity" => $newQuantity]);
        break;
        
    case 'delete_product':
        requireAuth(['Administrator', 'Manager']);
        $id = trim($input['id'] ?? '');
        
        if (empty($id)) {
            sendJSON(["error" => "Product ID is required."], 400);
        }
        
        // Check if there are sales or PO records associated
        // We will restrict hard deletion if references exist to preserve referential integrity
        $stmt = $db->prepare("SELECT COUNT(*) as count FROM sales_items WHERE itemId = ?");
        $stmt->execute([$id]);
        $salesCount = $stmt->fetch();
        
        $stmt = $db->prepare("SELECT COUNT(*) as count FROM purchase_order_items WHERE itemId = ?");
        $stmt->execute([$id]);
        $poCount = $stmt->fetch();
        
        if ((int)$salesCount['count'] > 0 || (int)$poCount['count'] > 0) {
            sendJSON(["error" => "Cannot delete product. It has historical sales or purchase records. Adjust its quantity to 0 instead."], 400);
        }
        
        // Delete transactions
        $stmt = $db->prepare("DELETE FROM transactions WHERE itemId = ?");
        $stmt->execute([$id]);
        
        // Delete product
        $stmt = $db->prepare("DELETE FROM inventory WHERE id = ?");
        $stmt->execute([$id]);
        
        sendJSON(["message" => "Product deleted successfully."]);
        break;
        
    case 'low_stock_alerts':
        // FR4.2 Stock Alert Panel
        $stmt = $db->query("SELECT id, name, quantity, reorderLevel, supplierId 
                            FROM inventory 
                            WHERE quantity <= reorderLevel");
        $alerts = $stmt->fetchAll();
        sendJSON($alerts);
        break;
        
    case 'transactions_log':
        // Admin or Manager logs
        requireAuth(['Administrator', 'Manager']);
        $stmt = $db->query("SELECT t.id, t.timestamp, t.type, t.itemId, i.name as itemName, t.quantity, t.unitPrice, t.reason, t.notes 
                            FROM transactions t 
                            JOIN inventory i ON t.itemId = i.id 
                            ORDER BY t.timestamp DESC");
        $logs = $stmt->fetchAll();
        sendJSON($logs);
        break;

    default:
        sendJSON(["error" => "Invalid action."], 400);
}
