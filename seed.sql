-- Campus Inventory Management System (CIMS) Mock Data Seed Script
-- Dialect: MySQL/SQLite compatible insertions

-- 1. Insert Categories
INSERT INTO categories (id, name, description) VALUES
(1, 'Electronics', 'Laptops, tablets, mice, keyboards, and tech accessories'),
(2, 'Stationery', 'Notebooks, pens, paper, binders, and classroom essentials'),
(3, 'Apparel', 'Branded university hoodies, t-shirts, caps, and outerwear');

-- 2. Insert Suppliers
INSERT INTO suppliers (id, name, contact, phone, email, address, category) VALUES
('SUP001', 'Campus Tech Distributors', 'Alice Johnson', '+1-555-0199', 'orders@campustech.com', '100 Innovation Way, Tech Park', 'Electronics'),
('SUP002', 'Elite Stationery Supplies', 'Bob Smith', '+1-555-0123', 'sales@elitestationery.com', '45 College Avenue, Academic District', 'Stationery'),
('SUP003', 'Vanguard Uniforms & Apparel', 'Claire Davis', '+1-555-0144', 'contact@vanguarduniforms.com', '88 Fashion Blvd, Garment City', 'Apparel');

-- 3. Insert Users (Passwords: admin123, manager123, staff123, supplier123)
INSERT INTO users (id, username, email, password, role, supplierId, fullName, phone, active) VALUES
('admin', 'admin', 'admin@cims.com', '$2y$10$F640De/JCiXVtBKRb681y.OgarKYfPNp0fy49.IbmNd6.H6UVhPdy', 'Administrator', NULL, 'Jane Doe (Admin)', '+1-555-0101', 1),
('manager', 'manager', 'manager@cims.com', '$2y$10$aLGMTlNi6sW2FZu/.0uwpeUJXNH4U1DDhdeOtAf3/gs5j.2YyHPOO', 'Manager', NULL, 'John Smith (Manager)', '+1-555-0102', 1),
('staff', 'staff', 'staff@cims.com', '$2y$10$UG5kx02LJRApK0bEBC3i8.FQyApLuI2bcWp78TClkdeqvWPd8Zlp.', 'Staff', NULL, 'Mark Jones (Retail Staff)', '+1-555-0103', 1),
('supplier1', 'supplier1', 'supplier@cims.com', '$2y$10$KT0H6hrzTbsxwQINoG4NfeLMxq8iQ54HSMEKdzprwK74gFYxkH/yy', 'Supplier', 'SUP001', 'Alice Johnson (Tech)', '+1-555-0199', 1),
('supplier2', 'supplier2', 'supplier2@cims.com', '$2y$10$KT0H6hrzTbsxwQINoG4NfeLMxq8iQ54HSMEKdzprwK74gFYxkH/yy', 'Supplier', 'SUP002', 'Bob Smith (Stationery)', '+1-555-0123', 1);

-- 4. Insert Inventory Items
INSERT INTO inventory (id, name, categoryId, description, quantity, reorderLevel, unitPrice, supplierId) VALUES
('INV001', 'ThinkPad L14 Gen 4', 1, '14-inch Business Laptop, Ryzen 5, 16GB RAM, 512GB SSD', 15, 5, 899.99, 'SUP001'),
('INV002', 'Logitech MX Master 3S', 1, 'Ergonomic wireless mouse with silent clicks, Pale Grey', 25, 10, 99.99, 'SUP001'),
('INV003', 'Premium Notebook A4', 2, '5-subject spiral-bound notebook, 200 pages, ruled', 150, 30, 4.99, 'SUP002'),
('INV004', 'Pilot Gel Pens (12-Pack)', 2, 'Retractable rolling ball gel pens, black ink, fine point', 8, 20, 14.50, 'SUP002'), -- Set low for testing reorder alert
('INV005', 'University Hoodie (Navy)', 3, 'Heavyweight cotton pullover hoodie with gold seal embroidery', 45, 15, 49.99, 'SUP003');

-- 5. Insert Initial Transaction Records (Audit Trail)
INSERT INTO transactions (id, timestamp, type, itemId, quantity, unitPrice, reason, notes) VALUES
('TRX001', '2026-07-01 09:00:00', 'stock_in', 'INV001', 15, 899.99, 'New shipment received', 'Initial inventory batch intake'),
('TRX002', '2026-07-01 09:10:00', 'stock_in', 'INV002', 25, 99.99, 'New shipment received', 'Initial inventory batch intake'),
('TRX003', '2026-07-01 09:20:00', 'stock_in', 'INV003', 150, 4.99, 'New shipment received', 'Initial inventory batch intake'),
('TRX004', '2026-07-01 09:30:00', 'stock_in', 'INV004', 8, 14.50, 'New shipment received', 'Initial inventory batch intake'),
('TRX005', '2026-07-01 09:40:00', 'stock_in', 'INV005', 45, 49.99, 'New shipment received', 'Initial inventory batch intake');
