<?php
// CIMS Auth Controller (api/auth.php)
require_once __DIR__ . '/config.php';

$action = $_GET['action'] ?? '';

// Support JSON POST inputs
$input = json_decode(file_get_contents('php://input'), true) ?? $_POST;

switch ($action) {
    case 'login':
        $usernameOrEmail = trim($input['username'] ?? '');
        $password = $input['password'] ?? '';
        
        if (empty($usernameOrEmail) || empty($password)) {
            sendJSON(["error" => "Please enter username/email and password."], 400);
        }
        
        // Find user by username or email
        $stmt = $db->prepare("SELECT * FROM users WHERE username = ? OR email = ?");
        $stmt->execute([$usernameOrEmail, $usernameOrEmail]);
        $user = $stmt->fetch();
        
        if (!$user) {
            sendJSON(["error" => "Invalid credentials."], 401);
        }
        
        if ((int)$user['active'] !== 1) {
            sendJSON(["error" => "Your account is deactivated. Contact Administrator."], 403);
        }
        
        // Verify Password
        if (!password_verify($password, $user['password'])) {
            sendJSON(["error" => "Invalid credentials."], 401);
        }
        
        // Set Session
        $_SESSION['user_id'] = $user['id'];
        $_SESSION['username'] = $user['username'];
        $_SESSION['user_role'] = $user['role'];
        $_SESSION['supplier_id'] = $user['supplierId'];
        $_SESSION['full_name'] = $user['fullName'];
        
        sendJSON([
            "message" => "Login successful",
            "user" => [
                "id" => $user['id'],
                "username" => $user['username'],
                "role" => $user['role'],
                "supplierId" => $user['supplierId'],
                "fullName" => $user['fullName']
            ]
        ]);
        break;
        
    case 'logout':
        session_unset();
        session_destroy();
        sendJSON(["message" => "Logout successful"]);
        break;
        
    case 'session':
        if (isset($_SESSION['user_id'])) {
            sendJSON([
                "loggedIn" => true,
                "user" => [
                    "id" => $_SESSION['user_id'],
                    "username" => $_SESSION['username'],
                    "role" => $_SESSION['user_role'],
                    "supplierId" => $_SESSION['supplier_id'] ?? null,
                    "fullName" => $_SESSION['full_name']
                ]
            ]);
        } else {
            sendJSON(["loggedIn" => false], 401);
        }
        break;

    case 'change_password':
        $userSession = requireAuth();
        $currentPassword = $input['currentPassword'] ?? '';
        $newPassword = $input['newPassword'] ?? '';
        
        $strength = validatePasswordStrength($newPassword);
        if ($strength !== true) {
            sendJSON(["error" => $strength], 400);
        }
        
        // Fetch current user record
        $stmt = $db->prepare("SELECT password FROM users WHERE id = ?");
        $stmt->execute([$userSession['id']]);
        $user = $stmt->fetch();
        
        if (!password_verify($currentPassword, $user['password'])) {
            sendJSON(["error" => "Incorrect current password."], 400);
        }
        
        // Update password
        $hashed = password_hash($newPassword, PASSWORD_BCRYPT);
        $updateStmt = $db->prepare("UPDATE users SET password = ? WHERE id = ?");
        $updateStmt->execute([$hashed, $userSession['id']]);
        
        sendJSON(["message" => "Password updated successfully."]);
        break;
        
    case 'forgot_password':
        $email = trim($input['email'] ?? '');
        if (empty($email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            sendJSON(["error" => "Please provide a valid email address."], 400);
        }
        
        // Check if email exists
        $stmt = $db->prepare("SELECT id FROM users WHERE email = ?");
        $stmt->execute([$email]);
        $user = $stmt->fetch();
        
        if (!$user) {
            // Keep security and return same message
            sendJSON(["message" => "If the email is registered, a password reset token has been sent."]);
        }
        
        // Token generation (expires in 15 minutes)
        $token = generateUUID('RESET');
        $expiresAt = date('Y-m-d H:i:s', time() + 900);
        
        // Clear previous resets and insert new state
        $stmt = $db->prepare("DELETE FROM password_resets WHERE email = ?");
        $stmt->execute([$email]);
        
        $stmt = $db->prepare("INSERT INTO password_resets (email, token, expiresAt) VALUES (?, ?, ?)");
        $stmt->execute([$email, $token, $expiresAt]);
        
        sendJSON([
            "message" => "If the email is registered, a password reset token has been sent.",
            "demoToken" => $token // Included for ease of testing / demonstration
        ]);
        break;
        
    case 'reset_password':
        $token = trim($input['token'] ?? '');
        $email = trim($input['email'] ?? '');
        $newPassword = $input['newPassword'] ?? '';
        
        if (empty($token) || empty($email) || empty($newPassword)) {
            sendJSON(["error" => "Missing required fields."], 400);
        }
        
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            sendJSON(["error" => "Invalid email address format."], 400);
        }
        
        $strength = validatePasswordStrength($newPassword);
        if ($strength !== true) {
            sendJSON(["error" => $strength], 400);
        }
        
        // Verify stateful, time-limited token validity
        $now = date('Y-m-d H:i:s');
        $stmt = $db->prepare("SELECT token FROM password_resets WHERE email = ? AND token = ? AND expiresAt > ?");
        $stmt->execute([$email, $token, $now]);
        $resetRequest = $stmt->fetch();
        
        if (!$resetRequest) {
            sendJSON(["error" => "Invalid email or expired reset token."], 400);
        }
        
        // Find user by email
        $stmt = $db->prepare("SELECT id FROM users WHERE email = ?");
        $stmt->execute([$email]);
        $user = $stmt->fetch();
        
        if (!$user) {
            sendJSON(["error" => "User account not found."], 400);
        }
        
        // Update password
        $hashed = password_hash($newPassword, PASSWORD_BCRYPT);
        $updateStmt = $db->prepare("UPDATE users SET password = ? WHERE id = ?");
        $updateStmt->execute([$hashed, $user['id']]);
        
        // Delete token to prevent reuse
        $stmt = $db->prepare("DELETE FROM password_resets WHERE email = ?");
        $stmt->execute([$email]);
        
        sendJSON(["message" => "Password has been reset successfully."]);
        break;

    default:
        sendJSON(["error" => "Invalid action."], 400);
}
