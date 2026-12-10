-- COA system — MySQL 8.0+ (idempotent)
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS orders (          -- MES pack barcode (Offline_MESpackbarcode.xlsx), one row per production order
  order_no VARCHAR(20) NOT NULL PRIMARY KEY,
  design VARCHAR(120) NULL,
  product_code_raw VARCHAR(120) NULL,         -- e.g. 31010278L17630-V3 (first 8 chars = material code)
  format VARCHAR(60) NULL,
  customer VARCHAR(255) NULL,
  product_name VARCHAR(255) NULL,             -- printed as "Design No." on the COA (same as the Excel)
  produced_date DATE NULL,
  expiry_date DATE NULL,
  po_no VARCHAR(120) NULL,
  customer_order_no VARCHAR(60) NULL,
  imported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_orders_customer (customer(100))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS materials (       -- Others!A:B
  material_code VARCHAR(20) NOT NULL PRIMARY KEY,
  product_code VARCHAR(190) NULL,
  customer_name VARCHAR(255) NULL,
  customer_code VARCHAR(40) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customers (       -- Others!F:G
  customer_name VARCHAR(255) NOT NULL PRIMARY KEY,
  customer_code VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_specs (   -- Data sheet; spec = {"5": "14±2", "12": "162±0.5", ...} keyed by Excel column number
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  product_code VARCHAR(190) NOT NULL,
  customer_code VARCHAR(40) NOT NULL DEFAULT '',
  customer_name VARCHAR(255) NULL,
  spec JSON NOT NULL,
  UNIQUE KEY uq_spec (product_code, customer_code),
  KEY ix_spec_customer (customer_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS template_map (    -- Cus-Tem sheet: customer code -> COA template
  kind ENUM('aseptic','strip') NOT NULL,
  customer_code VARCHAR(40) NOT NULL,
  customer_name VARCHAR(255) NULL,
  template VARCHAR(40) NOT NULL,
  PRIMARY KEY (kind, customer_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS strip_specs (     -- Strip spec sheet
  material_code VARCHAR(20) NOT NULL PRIMARY KEY,
  name VARCHAR(60) NULL, grammage VARCHAR(40) NULL, thickness VARCHAR(40) NULL, width VARCHAR(40) NULL,
  tensile VARCHAR(40) NULL, elongation VARCHAR(40) NULL, adhesion VARCHAR(40) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS test_results (    -- Testing report (Offline_Hasil analisa.xlsx), one row per order
  order_no VARCHAR(20) NOT NULL PRIMARY KEY,
  measures JSON NOT NULL,                     -- {"web_width":162.02,"gm":124,...}
  imported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS coas (            -- saved certificates
  id CHAR(36) NOT NULL PRIMARY KEY,
  template_code VARCHAR(40) NOT NULL,
  order_no VARCHAR(20) NULL,
  production_no VARCHAR(60) NULL,
  customer VARCHAR(255) NULL,
  doc JSON NOT NULL,                          -- all cell values of the sheet
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY ix_coas_order (order_no), KEY ix_coas_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS cap_results (     -- COA "CAP" (LAMI-FRM-QCS-092): typed results, one row per Production No.
  production_no VARCHAR(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
  customer VARCHAR(255) NULL,
  product VARCHAR(255) NULL,
  doc JSON NOT NULL,                          -- {"values":{"E6":"2.65",...},"judge":{},"showSignatures":true}
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY ix_cap_time (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS import_log (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  kind VARCHAR(30) NOT NULL, filename VARCHAR(255) NULL, rows_in INT NOT NULL DEFAULT 0, rows_saved INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, KEY ix_log_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
