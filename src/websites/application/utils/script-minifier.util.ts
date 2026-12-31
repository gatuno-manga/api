const COMMENT_OR_SPACE = /(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)+/y;
const REGEX_LITERAL =
	/\/(?:\\.|\[(?:\\.|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[\w$]*/y;
// Um template só é reconhecido quando suas expressões são simples: aspas,
// chaves, barras ou outro template dentro de `${}` ficam sem casar. `<!--` e
// `-->` também, porque abrem comentário em um script clássico.
const TOKEN =
	/'(?:\\[\s\S]|[^'\\\r\n])*'|"(?:\\[\s\S]|[^"\\\r\n])*"|`(?:\\[\s\S]|\$(?!\{)|\$\{(?:(?!<!--|-->)[^{}'"`/])*\}|[^`\\$])*`|[\w$]+|(?!<!--|-->)[^'"`]/y;

const STARTS_EXPRESSION = /^(?:|.*[(,=:[!&|?;{>])$/s;
const ENDS_OPERAND = /[\w$\]'"`]$/;
// Também podem ser nomes de propriedade, e então a barra seguinte divide.
const OPERATOR_KEYWORD =
	/^(?:await|case|delete|do|else|extends|in|instanceof|new|of|return|throw|typeof|void|yield)$/;

function matchAt(
	pattern: RegExp,
	script: string,
	position: number,
): string | null {
	pattern.lastIndex = position;
	return pattern.exec(script)?.[0] ?? null;
}

/**
 * Devolve null quando não dá para saber se a barra divide ou abre um regex, e
 * em um comentário sem fim, que nunca é um regex.
 */
function readSlash(
	script: string,
	position: number,
	previous: string,
	startsLine: boolean,
): string | null {
	if (script[position + 1] === '*') return null;
	if (STARTS_EXPRESSION.test(previous)) {
		return matchAt(REGEX_LITERAL, script, position);
	}
	// A quebra de linha pode ter encerrado o comando anterior.
	if (startsLine || OPERATOR_KEYWORD.test(previous)) return null;
	return ENDS_OPERAND.test(previous) ? '/' : null;
}

/**
 * Tira comentários e indentação, copiando strings, templates e regex sem
 * alteração. As quebras de linha ficam, porque podem encerrar um comando sem
 * ponto e vírgula. Devolve null quando encontra algo que não sabe ler.
 */
function compactScript(script: string): string | null {
	let compacted = '';
	let previous = '';
	let position = 0;
	let startsLine = false;

	while (position < script.length) {
		const gap = matchAt(COMMENT_OR_SPACE, script, position);
		if (gap) {
			startsLine = /[\r\n\u2028\u2029]/.test(gap);
			compacted += startsLine ? '\n' : ' ';
			position += gap.length;
			continue;
		}

		const token =
			script[position] === '/'
				? readSlash(script, position, previous, startsLine)
				: matchAt(TOKEN, script, position);
		if (!token) return null;

		compacted += token;
		previous = token;
		startsLine = false;
		position += token.length;
	}

	return compacted.trim();
}

/**
 * Minifica um script JavaScript removendo comentários e espaços desnecessários.
 * Ideal para ser chamado antes de persistir o script no banco de dados.
 * Na dúvida, devolve o script original.
 */
export function minifyScrapingScript(
	script: string | undefined | null,
): string {
	if (!script || typeof script !== 'string') {
		return '';
	}

	return compactScript(script) ?? script;
}
