-- Campus Inventory Management System (CIMS) Database Schema
-- Dialect: MySQL

CREATE DATABASE IF NOT EXISTS cims_db;
USE cims_db;

-- 1. Categories Table (Optimized with Integer PK)
CREATE TABLE IF NOT EXISTS categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. Suppliers Table
CREATE TABLE IF NOT EXISTS suppliers (
  id VARCHAR(50) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  contact VARCHAR(255),
  phone VARCHAR(50),
  email VARCHAR(100),
  address TEXT,
  category VARCHAR(100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. Users Table
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(50) PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  email VARCHAR(100) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role VARCHAR(50) NOT NULL, -- Administrator, Manager, Staff, Supplier
  supplierId VARCHAR(50) NULL,
  fullName VARCHAR(255) NOT NULL,
  phone VARCHAR(50),
  active TINYINT DEFAULT 1,
  FOREIGN KEY (supplierId) REFERENCES suppliers(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. Inventory Table
CREATE TABLE IF NOT EXISTS inventory (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. Stock Transactions Table (Audit Trail Log)
CREATE TABLE IF NOT EXISTS transactions (
  id VARCHAR(50) PRIMARY KEY,
  timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
  type VARCHAR(50) NOT NULL, -- stock_in, stock_out, adjustment
  itemId VARCHAR(50) NOT NULL,
  quantity INT NOT NULL,
  unitPrice DECIMAL(10, 2) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  notes TEXT,
  FOREIGN KEY (itemId) REFERENCES inventory(id) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6. Purchase Orders Table
CREATE TABLE IF NOT EXISTS purchase_orders (
  id VARCHAR(50) PRIMARY KEY,
  orderDate DATETIME DEFAULT CURRENT_TIMESTAMP,
  supplierId VARCHAR(50) NOT NULL,
  status VARCHAR(50) DEFAULT 'Pending', -- Pending, Accepted, Rejected, Processing, Dispatched, Delivered, Completed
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 7. Purchase Order Items Table (Proposed Normalization)
CREATE TABLE IF NOT EXISTS purchase_order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  purchaseOrderId VARCHAR(50) NOT NULL,
  itemId VARCHAR(50) NOT NULL,
  quantity INT NOT NULL,
  unitPrice DECIMAL(10, 2) NOT NULL,
  FOREIGN KEY (purchaseOrderId) REFERENCES purchase_orders(id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (itemId) REFERENCES inventory(id) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 8. Sales Table
CREATE TABLE IF NOT EXISTS sales (
  id VARCHAR(50) PRIMARY KEY,
  timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
  totalAmount DECIMAL(10, 2) NOT NULL,
  recordedBy VARCHAR(50) NOT NULL,
  FOREIGN KEY (recordedBy) REFERENCES users(id) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 9. Sales Items Table
CREATE TABLE IF NOT EXISTS sales_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  saleId VARCHAR(50) NOT NULL,
  itemId VARCHAR(50) NOT NULL,
  quantity INT NOT NULL,
  unitPrice DECIMAL(10, 2) NOT NULL,
  totalPrice DECIMAL(10, 2) NOT NULL,
  FOREIGN KEY (saleId) REFERENCES sales(id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (itemId) REFERENCES inventory(id) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 10. Password Reset Tokens Table (FR1.3)
CREATE TABLE IF NOT EXISTS password_resets (
  email VARCHAR(255) NOT NULL,
  token VARCHAR(255) NOT NULL,
  expiresAt DATETIME NOT NULL,
  PRIMARY KEY (email, token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
