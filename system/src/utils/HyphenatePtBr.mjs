const VOWELS = new Set("aáâãàeéêiíoóôõuúüAÁÂÃÀEÉÊIÍOÓÔÕUÚÜ".split(""));
const INSEPARABLE = new Set([
	"bl", "br", "cl", "cr", "dr", "fl", "fr", "gl", "gr",
	"pl", "pr", "tl", "tr", "vr", "ch", "lh", "nh",
]);
const KEEP_DIPHTHONGS = new Set([
	"ai", "ei", "oi", "ui", "au", "eu", "ou",
	"ão", "õe", "ãe", "ia", "ie", "io", "iu",
	"ua", "ue", "uo", "éi", "ói", "éu", "áe", "áo",
]);
const SKIP_ANCESTOR_SELECTOR = "a, button, code, pre, .inline-roll, .content-link, .sd-carousing-tag";

export const EDITORIAL_PROSE_SELECTOR = [
	".sd-gen-single",
	".sd-carousing-text",
	".sd-crawl-clear-desc",
	".sd-crawl-extra-text",
	".sd-turn-card-body > p",
	".sd-potion-card-body > p",
	".sd-focus-card-body > p",
	".sd-death-card-body > p",
	".sd-morale-card-body > p",
	".sd-mishap-item",
	".sd-penance-card-body > p",
	".sd-system-card-body:not(.is-center) > p",
].join(", ");

function isVowel(ch) {
	return Boolean(ch) && VOWELS.has(ch);
}

/**
 * Splits a Portuguese word into syllable chunks suitable for soft hyphenation.
 * @param {string} word
 * @returns {string[]}
 */
export function syllabifyPtBr(word) {
	const value = String(word ?? "");
	if (value.length < 5 || value === value.toUpperCase()) return [value];

	const lower = value.toLowerCase();
	const nuclei = [];
	let i = 0;

	while (i < lower.length) {
		if ((lower[i] === "q" || lower[i] === "g") && lower[i + 1] === "u" && isVowel(lower[i + 2])) {
			i += 2;
			continue;
		}
		if (isVowel(lower[i])) {
			const start = i;
			if (i + 1 < lower.length && isVowel(lower[i + 1])) {
				const pair = lower[i] + lower[i + 1];
				if (KEEP_DIPHTHONGS.has(pair)) {
					i += 2;
					nuclei.push([start, i]);
					continue;
				}
			}
			i += 1;
			nuclei.push([start, i]);
		}
		else {
			i += 1;
		}
	}

	if (nuclei.length <= 1) return [value];

	const splits = [];
	for (let n = 0; n < nuclei.length - 1; n += 1) {
		const endCurr = nuclei[n][1];
		const startNext = nuclei[n + 1][0];
		const consLen = startNext - endCurr;

		if (consLen <= 1) {
			splits.push(endCurr);
		}
		else if (consLen === 2) {
			const pair = lower.slice(endCurr, startNext);
			splits.push(INSEPARABLE.has(pair) ? endCurr : endCurr + 1);
		}
		else {
			const lastTwo = lower.slice(startNext - 2, startNext);
			splits.push(INSEPARABLE.has(lastTwo) ? startNext - 2 : startNext - 1);
		}
	}

	const syllables = [];
	let prev = 0;
	for (const s of splits) {
		syllables.push(value.slice(prev, s));
		prev = s;
	}
	syllables.push(value.slice(prev));

	while (syllables.length > 1 && syllables[0].length < 2) {
		syllables[0] += syllables[1];
		syllables.splice(1, 1);
	}
	while (syllables.length > 1 && syllables[syllables.length - 1].length < 2) {
		const last = syllables.pop();
		syllables[syllables.length - 1] += last;
	}

	return syllables;
}

/**
 * Inserts soft hyphens (\u00AD) into Portuguese words in plain text.
 * Skips words that already contain a soft hyphen to remain idempotent.
 * @param {string} text
 * @returns {string}
 */
export function hyphenatePtBrText(text) {
	const value = String(text ?? "");
	if (!value || value.includes("\u00AD")) return value;
	return value.replace(/[A-Za-zÀ-ÖØ-öø-ÿ]{5,}/g, word => syllabifyPtBr(word).join("\u00AD"));
}

/**
 * Applies PT-BR soft hyphenation to text nodes inside elements matching `selector`.
 * Skips interactive/code/inline-roll descendants so links and formulas are untouched.
 * @param {HTMLElement} root
 * @param {string} [selector=EDITORIAL_PROSE_SELECTOR]
 */
export function hyphenatePtBrElement(root, selector = EDITORIAL_PROSE_SELECTOR) {
	if (!root || typeof root.querySelectorAll !== "function" || typeof document === "undefined") {
		return;
	}

	const containers = root.querySelectorAll(selector);
	for (const container of containers) {
		const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
		const nodes = [];
		while (walker.nextNode()) {
			nodes.push(walker.currentNode);
		}
		for (const node of nodes) {
			const parent = node.parentElement;
			if (parent && parent !== container && parent.closest?.(SKIP_ANCESTOR_SELECTOR)) {
				continue;
			}
			const next = hyphenatePtBrText(node.textContent);
			if (next !== node.textContent) {
				node.textContent = next;
			}
		}
	}
}
