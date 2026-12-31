-- Migration: Add specificSelector to chapters
SET @col_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'chapters'
      AND COLUMN_NAME = 'specificSelector'
);
SET @s = IF(@col_exists = 0, 'ALTER TABLE chapters ADD COLUMN specificSelector VARCHAR(255) NULL DEFAULT NULL', 'SELECT "specificSelector already exists"');
PREPARE stmt FROM @s;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
