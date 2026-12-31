-- Migration: Add chapterExtractScript and headers to websites
-- Description: Lets a website provide its chapter images through an API: the script that returns the image URLs and the request headers that API requires. Existing websites keep both columns NULL.

SET @col_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'websites'
      AND COLUMN_NAME = 'chapterExtractScript'
);
SET @s = IF(@col_exists = 0, 'ALTER TABLE websites ADD COLUMN chapterExtractScript TEXT NULL AFTER newBookExtractScript', 'SELECT "chapterExtractScript already exists"');
PREPARE stmt FROM @s;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'websites'
      AND COLUMN_NAME = 'headers'
);
SET @s = IF(@col_exists = 0, 'ALTER TABLE websites ADD COLUMN headers JSON NULL AFTER proxyUrl', 'SELECT "headers already exists"');
PREPARE stmt FROM @s;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
