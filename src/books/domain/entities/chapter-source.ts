/** Another page that has the same chapter, which the chapter can be read from. */
export class ChapterSource {
	id: string;
	chapterId: string;
	url: string;
	/** The index in the list of the website; unknown for a page that the chapter left. */
	listedIndex: number | null;
	specificSelector: string | null;
	/** As the website's script gave them. */
	scanGroups: unknown;
	/** Last failure since the chapter was last stored. */
	failedAt: Date | null;
	/** Last time its version was compared with the current one. */
	triedAt: Date | null;
}
