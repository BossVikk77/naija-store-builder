/** HTML that is already safe to send. Everything else is escaped. */
export class Safe {
	readonly text: string;
	constructor(text: string) {
		this.text = text;
	}
}

const escapes: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
};

function render(value: unknown): string {
	if (value instanceof Safe) return value.text;
	if (Array.isArray(value)) return value.map(render).join("");
	if (value === null || value === undefined || value === false) return "";
	return String(value).replace(/[&<>"']/g, (c) => escapes[c]!);
}

export function html(parts: TemplateStringsArray, ...values: unknown[]): Safe {
	return new Safe(parts.reduce((out, part, i) => out + render(values[i - 1]) + part));
}

export function naira(kobo: number): string {
	const digits = kobo % 100 === 0 ? 0 : 2;
	return `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** "18,500" or "₦18,500.50" to kobo. Null when it isn't a sensible amount. */
export function toKobo(text: string): number | null {
	const clean = text.replace(/[₦,\s]/g, "");
	if (!/^\d{1,9}(\.\d{1,2})?$/.test(clean)) return null;
	const [whole, part = ""] = clean.split(".");
	return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}

/** Any common way of typing a Nigerian mobile number to +234XXXXXXXXXX. */
export function phoneNumber(text: string): string | null {
	const digits = text.replace(/[\s().-]/g, "").replace(/^(\+?234|00234)?0?/, "");
	return /^[789][01]\d{8}$/.test(digits) ? `+234${digits}` : null;
}

export function when(ms: number): string {
	return new Date(ms).toLocaleString("en-GB", {
		timeZone: "Africa/Lagos",
		dateStyle: "medium",
		timeStyle: "short",
	});
}

export function randomToken(): string {
	return [...crypto.getRandomValues(new Uint8Array(16))]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

/** A form field as trimmed text, cut to a sensible length. */
export function field(form: FormData, name: string, max = 200): string {
	const value = form.get(name);
	return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function redirect(to: string, headers: Record<string, string> = {}): Response {
	return new Response(null, {
		status: 303,
		headers: { Location: to, "Cache-Control": "no-store", ...headers },
	});
}
