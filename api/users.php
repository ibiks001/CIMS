<?php
// CIMS User Management Controller (api/users.php)
require_once __DIR__ . '/config.php';

// Requires authenticated user
$userSession = requireAuth();

$action = $_GET['action'] ?? 'list';
$input = json_decode(file_get_contents('php://input'), true) ?? $_POST;

switch ($action) {
    case 'list':
        // Administrators and Managers can view the user list
        requireAuth(['Administrator', 'Manager']);
        
        $stmt = $db->query("SELECT u.id, u.username, u.email, u.role, u.supplierId, u.fullName, u.phone, u.active, s.name as supplierName 
                            FROM users u LEFT JOIN suppliers s ON u.supplierId = s.id");
        $users = $stmt->fetchAll();
        sendJSON($users);
        break;

    case 'create':
        // Only Administrator can create user accounts
        requireAuth(['Administrator']);
        
        $username = trim($input['username'] ?? '');
        $email = trim($input['email'] ?? '');
        $password = $input['password'] ?? '';
        $role = trim($input['role'] ?? '');
        $supplierId = !empty($input['supplierId']) ? $input['supplierId'] : null;
        $fullName = trim($input['fullName'] ?? '');
        $phone = trim($input['phone'] ?? '');
        
        if (empty($username) || empty($email) || empty($password) || empty($role) || empty($fullName)) {
            sendJSON(["error" => "Please fill in all required fields (username, email, password, role, full name)."], 400);
        }
        
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            sendJSON(["error" => "Invalid email address format."], 400);
        }
        
        $strength = validatePasswordStrength($password);
        if ($strength !== true) {
            sendJSON(["error" => $strength], 400);
        }
        
        // Ensure uniqueness
        $stmt = $db->prepare("SELECT id FROM users WHERE username = ? OR email = ?");
        $stmt->execute([$username, $email]);
        if ($stmt->fetch()) {
            sendJSON(["error" => "Username or Email already exists in the system."], 400);
        }
        
        // Hash password
        $hashedPassword = password_hash($password, PASSWORD_BCRYPT);
        $userId = generateUUID('USR');
        
        $stmt = $db->prepare("INSERT INTO users (id, username, email, password, role, supplierId, fullName, phone, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)");
        $stmt->execute([$userId, $username, $email, $hashedPassword, $role, $supplierId, $fullName, $phone]);
        
        sendJSON(["message" => "User account created successfully.", "userId" => $userId]);
        break;

    case 'update':
        // Only Administrator can update users
        requireAuth(['Administrator']);
        
        $id = $input['id'] ?? '';
        $username = trim($input['username'] ?? '');
        $email = trim($input['email'] ?? '');
        $role = trim($input['role'] ?? '');
        $supplierId = !empty($input['supplierId']) ? $input['supplierId'] : null;
        $fullName = trim($input['fullName'] ?? '');
        $phone = trim($input['phone'] ?? '');
        $active = isset($input['active']) ? (int)$input['active'] : 1;
        
        if (empty($id) || empty($username) || empty($email) || empty($role) || empty($fullName)) {
            sendJSON(["error" => "Missing required fields."], 400);
        }
        
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            sendJSON(["error" => "Invalid email address format."], 400);
        }
        
        // Check uniqueness of username (excluding self)
        $stmt = $db->prepare("SELECT id FROM users WHERE username = ? AND id != ?");
        $stmt->execute([$username, $id]);
        if ($stmt->fetch()) {
            sendJSON(["error" => "Username already in use by another user."], 400);
        }

        // Check uniqueness of email (excluding self)
        $stmt = $db->prepare("SELECT id FROM users WHERE email = ? AND id != ?");
        $stmt->execute([$email, $id]);
        if ($stmt->fetch()) {
            sendJSON(["error" => "Email already in use by another user."], 400);
        }
        
        // If password is also provided (Admin resetting it)
        if (!empty($input['password'])) {
            $strength = validatePasswordStrength($input['password']);
            if ($strength !== true) {
                sendJSON(["error" => $strength], 400);
            }
            $hashedPassword = password_hash($input['password'], PASSWORD_BCRYPT);
            $stmt = $db->prepare("UPDATE users SET username = ?, email = ?, role = ?, supplierId = ?, fullName = ?, phone = ?, active = ?, password = ? WHERE id = ?");
            $stmt->execute([$username, $email, $role, $supplierId, $fullName, $phone, $active, $hashedPassword, $id]);
        } else {
            $stmt = $db->prepare("UPDATE users SET username = ?, email = ?, role = ?, supplierId = ?, fullName = ?, phone = ?, active = ? WHERE id = ?");
            $stmt->execute([$username, $email, $role, $supplierId, $fullName, $phone, $active, $id]);
        }
        
        sendJSON(["message" => "User account updated successfully."]);
        break;

    case 'update_profile':
        // Users updating their own personal contact details (FR1.2)
        $id = $userSession['id'];
        $email = trim($input['email'] ?? '');
        $fullName = trim($input['fullName'] ?? '');
        $phone = trim($input['phone'] ?? '');
        
        if (empty($email) || empty($fullName)) {
            sendJSON(["error" => "Email and Full Name are required."], 400);
        }
        
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            sendJSON(["error" => "Invalid email address format."], 400);
        }
        
        // Check uniqueness of email
        $stmt = $db->prepare("SELECT id FROM users WHERE email = ? AND id != ?");
        $stmt->execute([$email, $id]);
        if ($stmt->fetch()) {
            sendJSON(["error" => "Email already in use."], 400);
        }
        
        $stmt = $db->prepare("UPDATE users SET email = ?, fullName = ?, phone = ? WHERE id = ?");
        $stmt->execute([$email, $fullName, $phone, $id]);
        
        if ($userSession['role'] === 'Supplier' && !empty($userSession['supplierId'])) {
            logSupplierActivity($userSession['supplierId'], 'profile_updated', null, "Profile updated by supplier user: " . $fullName);
        }
        
        // Update session name
        $_SESSION['full_name'] = $fullName;
        
        sendJSON(["message" => "Profile updated successfully."]);
        break;

    case 'toggle_active':
        // Deactivate or activate accounts without hard-deleting
        requireAuth(['Administrator']);
        
        $id = $input['id'] ?? '';
        $active = isset($input['active']) ? (int)$input['active'] : 0;
        
        if (empty($id)) {
            sendJSON(["error" => "User ID is required."], 400);
        }
        
        if ($id === $userSession['id']) {
            sendJSON(["error" => "You cannot deactivate your own account."], 400);
        }
        
        $stmt = $db->prepare("UPDATE users SET active = ? WHERE id = ?");
        $stmt->execute([$active, $id]);
        
        $statusText = $active === 1 ? 'activated' : 'deactivated';
        sendJSON(["message" => "User account successfully {$statusText}."]);
        break;

    default:
        sendJSON(["error" => "Invalid action."], 400);
}
