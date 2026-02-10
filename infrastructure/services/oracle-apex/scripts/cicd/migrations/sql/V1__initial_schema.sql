-- Migration: initial_schema
-- Version: 1
-- Created: Example migration template
-- Author: CI/CD Pipeline

-- Description:
-- This is an example migration file showing the naming convention.
-- Flyway versioned migrations use the format: V{version}__{description}.sql
--
-- Place your actual schema migrations in this directory.
-- Each migration runs exactly once and is tracked in the flyway_schema_history table.

-- Example table creation:
-- CREATE TABLE example_config (
--     config_key VARCHAR2(100) PRIMARY KEY,
--     config_value VARCHAR2(4000),
--     created_at TIMESTAMP DEFAULT SYSTIMESTAMP,
--     updated_at TIMESTAMP
-- );

-- Example index:
-- CREATE INDEX idx_example_config_key ON example_config(config_key);

-- Add comments for documentation:
-- COMMENT ON TABLE example_config IS 'Application configuration key-value store';
-- COMMENT ON COLUMN example_config.config_key IS 'Configuration parameter name';

SELECT 'V1__initial_schema.sql executed successfully' AS status FROM dual;
