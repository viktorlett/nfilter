-- nfilter schema (MySQL 8+). Safe to run repeatedly.

CREATE TABLE IF NOT EXISTS nf_databases (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(191) NOT NULL,
  description TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- User-defined, typed columns of a database.
CREATE TABLE IF NOT EXISTS nf_columns (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  database_id INT UNSIGNED NOT NULL,
  name VARCHAR(191) NOT NULL,
  `key` VARCHAR(64) NOT NULL,
  type ENUM('text','number','email','phone','date','boolean','select') NOT NULL,
  required TINYINT(1) NOT NULL DEFAULT 0,
  options JSON NULL,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_column_key (database_id, `key`),
  CONSTRAINT fk_columns_db FOREIGN KEY (database_id) REFERENCES nf_databases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Rows. Values live in a JSON document keyed by column key.
CREATE TABLE IF NOT EXISTS nf_records (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  database_id INT UNSIGNED NOT NULL,
  data JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_records_db (database_id, id),
  CONSTRAINT fk_records_db FOREIGN KEY (database_id) REFERENCES nf_databases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Saved views: a named filter + sort over a database.
CREATE TABLE IF NOT EXISTS nf_views (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  database_id INT UNSIGNED NOT NULL,
  name VARCHAR(191) NOT NULL,
  filter JSON NOT NULL,
  sorts JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_views_db FOREIGN KEY (database_id) REFERENCES nf_databases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One execution of an action (email / sms / whatsapp) against a view.
CREATE TABLE IF NOT EXISTS nf_action_runs (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  view_id INT UNSIGNED NULL,
  database_id INT UNSIGNED NOT NULL,
  channel ENUM('email','sms','whatsapp') NOT NULL,
  provider VARCHAR(64) NOT NULL,
  status ENUM('running','completed','failed') NOT NULL DEFAULT 'running',
  config JSON NOT NULL,
  total INT NOT NULL DEFAULT 0,
  sent INT NOT NULL DEFAULT 0,
  failed INT NOT NULL DEFAULT 0,
  skipped INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP NULL,
  KEY idx_runs_view (view_id),
  CONSTRAINT fk_runs_db FOREIGN KEY (database_id) REFERENCES nf_databases(id) ON DELETE CASCADE,
  CONSTRAINT fk_runs_view FOREIGN KEY (view_id) REFERENCES nf_views(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Per-recipient outcome of a run (the outbox).
CREATE TABLE IF NOT EXISTS nf_action_messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_id INT UNSIGNED NOT NULL,
  record_id BIGINT UNSIGNED NULL,
  recipient VARCHAR(255) NULL,
  subject VARCHAR(500) NULL,
  body TEXT NULL,
  status ENUM('sent','failed','skipped') NOT NULL,
  provider_message_id VARCHAR(191) NULL,
  error VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_messages_run (run_id),
  CONSTRAINT fk_messages_run FOREIGN KEY (run_id) REFERENCES nf_action_runs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
