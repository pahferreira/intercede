const submittedKey = "intercede.submittedAt";
const gateMs = 24 * 60 * 60 * 1000;

export function rememberSubmitted(now = Date.now()) {
	localStorage.setItem(submittedKey, String(now));
}

export function submittedRecently(now = Date.now()) {
	const at = Number(localStorage.getItem(submittedKey) ?? Number.NaN);
	return Number.isFinite(at) && now - at < gateMs;
}
