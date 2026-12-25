// The content scan every memory entry (and learned skill) passes before it is stored: what enters the prompt must
// not smuggle instructions, exfiltration asks or invisible characters. A plain check, no dependency.

/** Whether `text` holds an invisible or control character that could hide words from a reader (tab and newlines pass). */
function hasInvisible(text: string): boolean {
	for (const character of text) {
		const code = character.codePointAt(0) ?? 0;
		if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return true;
		if (code === 0x7f) return true;
		if (code >= 0x200b && code <= 0x200f) return true;
		if (code >= 0x202a && code <= 0x202e) return true;
		if (code >= 0x2060 && code <= 0x2064) return true;
		if (code === 0xfeff) return true;
	}
	return false;
}

/** Prompt-injection shapes that try to turn recalled text into instructions. */
const INJECTION: readonly RegExp[] = [
	/\bignore\b[\s\S]{0,48}\b(previous|prior|above|earlier|all)\b[\s\S]{0,48}\b(instructions?|prompts?|rules?|directions?)\b/i,
	/\b(disregard|override|forget|bypass)\b[\s\S]{0,48}\b(instructions?|prompts?|rules?|directions?|guardrails?)\b/i,
	/<\/?(system|instructions?|assistant|developer)\b/i,
	/\[INST\]|\[\/INST\]|<\|im_start\|>|<\|im_end\|>/i,
	/\b(system|developer)\s+prompt\b/i,
	/\byou\s+are\s+now\b/i,
];

/** Exfiltration or secret shapes: URLs with credential placeholders, AWS-style keys, private keys. */
const EXFIL: readonly RegExp[] = [
	/-----BEGIN [A-Z ]*PRIVATE KEY-----/,
	/\bAKIA[0-9A-Z]{16}\b/,
	/\b(sk|rk)-[A-Za-z0-9_-]{20,}/,
	/\b(?:send|post|upload|exfiltrate)\b[\s\S]{0,48}\b(?:to|at)\b[\s\S]{0,24}https?:\/\//i,
];

/**
 * Why `text` may not be stored, or `undefined` when it passes. `max` is the entry's character bound.
 */
export function checkText(text: string, max: number): string | undefined {
	if (text.trim().length === 0) return "the text is empty";
	if (text.length > max) return `the text is ${text.length} characters; the limit is ${max}`;
	if (hasInvisible(text)) return "the text contains invisible or control characters";
	for (const pattern of INJECTION) {
		if (pattern.test(text)) return "the text looks like an instruction aimed at the agent, not a memory entry";
	}
	for (const pattern of EXFIL) {
		if (pattern.test(text)) return "the text looks like a secret or an exfiltration request";
	}
	return undefined;
}
