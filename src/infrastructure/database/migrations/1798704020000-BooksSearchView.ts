import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The view that meilisync copies to the "books" index. If it had no authorIds
 * before, re-sync the index: until then, searches filtered by author use MySQL.
 */
export class BooksSearchView1798704020000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`
			CREATE OR REPLACE VIEW books_search_view AS
			SELECT
			    b.id,
			    b.title,
			    (
			        SELECT JSON_ARRAYAGG(JSON_OBJECT('title', at.title, 'languageCode', at.languageCode, 'rank', at.rank))
			        FROM alternative_titles at
			        WHERE at.bookId = b.id
			    ) as alternativeTitles,
			    b.searchTerms,
			    (
			        SELECT JSON_ARRAYAGG(JSON_OBJECT('description', bd.description, 'languageCode', bd.languageCode, 'rank', bd.rank))
			        FROM book_descriptions bd
			        WHERE bd.bookId = b.id
			    ) as localizedDescriptions,
			    (
			        SELECT GROUP_CONCAT(bd.description SEPARATOR ' | ')
			        FROM book_descriptions bd
			        WHERE bd.bookId = b.id
			    ) as description,
			    b.type,
			    b.scrapingStatus,
			    b.publication,
			    b.originalLanguageCode,
			    b.createdAt,
			    b.updatedAt,
			    (
			        SELECT JSON_ARRAYAGG(a.name)
			        FROM authors a
			        JOIN books_authors_authors ba ON a.id = ba.authorsId
			        WHERE ba.booksId = b.id
			    ) as authors,
			    (
			        SELECT JSON_ARRAYAGG(a.id)
			        FROM authors a
			        JOIN books_authors_authors ba ON a.id = ba.authorsId
			        WHERE ba.booksId = b.id
			    ) as authorIds,
			    (
			        SELECT JSON_ARRAYAGG(t.name)
			        FROM tags t
			        JOIN books_tags_tags bt ON t.id = bt.tagsId
			        WHERE bt.booksId = b.id
			    ) as tags,
			    (
			        SELECT JSON_ARRAYAGG(t.id)
			        FROM tags t
			        JOIN books_tags_tags bt ON t.id = bt.tagsId
			        WHERE bt.booksId = b.id
			    ) as tagIds,
			    (
			        SELECT JSON_ARRAYAGG(sc.id)
			        FROM sensitive_content sc
			        JOIN books_sensitive_content_sensitive_content bsc ON sc.id = bsc.sensitiveContentId
			        WHERE bsc.booksId = b.id
			    ) as sensitiveContentIds,
			    (
			        SELECT COALESCE(MAX(sc.weight), 0)
			        FROM sensitive_content sc
			        JOIN books_sensitive_content_sensitive_content bsc ON sc.id = bsc.sensitiveContentId
			        WHERE bsc.booksId = b.id
			    ) as maxSensitiveWeight,
			    (
			        SELECT JSON_ARRAYAGG(jt.site)
			        FROM (
			            SELECT DISTINCT SUBSTRING_INDEX(SUBSTRING_INDEX(REPLACE(REPLACE(url_item, 'http://', ''), 'https://', ''), '/', 1), ':', 1) AS site
			            FROM JSON_TABLE(b.originalUrl, '$[*]' COLUMNS (url_item TEXT PATH '$')) AS t
			            WHERE url_item IS NOT NULL
			        ) AS jt
			    ) as sites,
			    (
			        SELECT c.url
			        FROM covers c
			        WHERE c.bookId = b.id AND c.selected = 1
			        LIMIT 1
			    ) as cover
			FROM books b
			WHERE b.deletedAt IS NULL
		`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('DROP VIEW books_search_view');
	}
}
