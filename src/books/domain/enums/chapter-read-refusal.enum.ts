/** Why one item of a batch read/unread call was refused. */
export enum ChapterReadRefusal {
	CHAPTER_NOT_FOUND = 'chapter_not_found',
	CHAPTER_FORBIDDEN = 'chapter_forbidden',
	INVALID = 'invalid',
	TEMPORARY_FAILURE = 'temporary_failure',
}
