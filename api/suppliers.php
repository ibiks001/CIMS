<?php
// CIMS Supplier Management Controller (api/suppliers.php)
require_once __DIR__ . '/config.php';

// Requires authenticated user
$userSession = requireAuth(['Administrator', 'Manager', 'Staff']);

$action = $_GET['action'] ?? 'list';
$input = json_decode(file_get_contents('php://input'), true) ?? $_POST;

switch ($action) {
    case 'list':
        $stmt = $db->query("SELECT * FROM suppliers ORDER BY CAST(REPLACE(REPLACE(id, 'SUP-', ''), 'SUP', '') AS INTEGER) ASC");
        $suppliers = $stmt->fetchAll();
        sendJSON($suppliers);
        break;

    case 'create':
        requireAuth(['Administrator', 'Manager']);
        
        $id = trim($input['id'] ?? '');
        if (empty($id)) {
            $stmt = $db->query("SELECT id FROM suppliers WHERE id LIKE 'SUP%'");
            $existingIds = $stmt->fetchAll(PDO::FETCH_COLUMN);
            $maxNum = 0;
            foreach ($existingIds as $extId) {
                if (preg_match('/^SUP-?(\d+)$/', $extId, $matches)) {
                    $num = (int)$matches[1];
                    if ($num > $maxNum) {
                        $maxNum = $num;
                    }
                }
            }
            $nextNum = $maxNum + 1;
            $id = 'SUP-' . str_pad($nextNum, 3, '0', STR_PAD_LEFT);
        } else {
            // Normalize ID format to SUP-### if provided as SUP###
            if (substr($id, 0, 3) === 'SUP' && strpos($id, '-') === false) {
                $id = 'SUP-' . substr($id, 3);
            }
        }
        $name = trim($input['name'] ?? '');
        $contact = trim($input['contact'] ?? '');
        $phone = trim($input['phone'] ?? '');
        $email = trim($input['email'] ?? '');
        $address = trim($input['address'] ?? '');
        $category = trim($input['category'] ?? ''); // Associated supply type
        
        if (empty($id) || empty($name)) {
            sendJSON(["error" => "Supplier ID and Name are required."], 400);
        }
        
        // Check uniqueness of ID
        $stmt = $db->prepare("SELECT id FROM suppliers WHERE id = ?");
        $stmt->execute([$id]);
        if ($stmt->fetch()) {
            sendJSON(["error" => "Supplier ID already exists."], 400);
        }
        
        $stmt = $db->prepare("INSERT INTO suppliers (id, name, contact, phone, email, address, category) VALUES (?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$id, $name, $contact, $phone, $email, $address, $category]);
        
        sendJSON(["message" => "Supplier registered successfully.", "supplierId" => $id]);
        break;

    case 'update':
        $role = $userSession['role'];
        if ($role === 'Supplier') {
            $id = $userSession['supplierId'];
        } else {
            requireAuth(['Administrator', 'Manager']);
            $id = trim($input['id'] ?? '');
        }
        
        $name = trim($input['name'] ?? '');
        $contact = trim($input['contact'] ?? '');
        $phone = trim($input['phone'] ?? '');
        $email = trim($input['email'] ?? '');
        $address = trim($input['address'] ?? '');
        $category = trim($input['category'] ?? '');
        
        if (empty($id)) {
            sendJSON(["error" => "Supplier ID is required."], 400);
        }
        
        $stmt = $db->prepare("SELECT * FROM suppliers WHERE id = ?");
        $stmt->execute([$id]);
        $currentSupplier = $stmt->fetch();
        if (!$currentSupplier) {
            sendJSON(["error" => "Supplier not found."], 404);
        }
        
        if ($role === 'Supplier') {
            $name = $currentSupplier['name'];
            $category = $currentSupplier['category'];
        } else {
            if (empty($name)) {
                sendJSON(["error" => "Supplier Name is required."], 400);
            }
        }
        
        $stmt = $db->prepare("UPDATE suppliers SET name = ?, contact = ?, phone = ?, email = ?, address = ?, category = ? WHERE id = ?");
        $stmt->execute([$name, $contact, $phone, $email, $address, $category, $id]);
        
        sendJSON(["message" => "Supplier information updated successfully."]);
        break;
        
    case 'delete':
        requireAuth(['Administrator', 'Manager']);
        $id = trim($input['id'] ?? '');
        
        if (empty($id)) {
            sendJSON(["error" => "Supplier ID is required."], 400);
        }
        
        // Prevent deleting if linked to inventory products
        $stmt = $db->prepare("SELECT COUNT(*) as count FROM inventory WHERE supplierId = ?");
        $stmt->execute([$id]);
        $prodCount = $stmt->fetch();
        
        // Prevent deleting if linked to purchase orders
        $stmt = $db->prepare("SELECT COUNT(*) as count FROM purchase_orders WHERE supplierId = ?");
        $stmt->execute([$id]);
        $poCount = $stmt->fetch();
        
        if ((int)$prodCount['count'] > 0 || (int)$poCount['count'] > 0) {
            sendJSON(["error" => "Cannot delete supplier. It is linked to active inventory products or historical purchase orders."], 400);
        }
        
        // Clean up linked supplier users
        $stmt = $db->prepare("UPDATE users SET supplierId = NULL WHERE supplierId = ?");
        $stmt->execute([$id]);
        
        // Delete supplier
        $stmt = $db->prepare("DELETE FROM suppliers WHERE id = ?");
        $stmt->execute([$id]);
        
        sendJSON(["message" => "Supplier deleted successfully."]);
        break;

    default:
        sendJSON(["error" => "Invalid action."], 400);
}
