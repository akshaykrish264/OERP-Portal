import { boot } from './boot'

// ERPNext sends dates as "yyyy-mm-dd" and datetimes as "yyyy-mm-dd hh:mm:ss[.ffffff]"
// in the system time zone. They are kept as "wall clock" values: parsed as if
// UTC, never converted, so the supplier sees the same times as the buyer.

export function parseWall(value?: string | null): number | null {
	if (!value) return null
	const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(value)
	if (!m) return null
	return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0))
}

// Server "now" minus browser "now", so countdowns follow the server clock.
const serverNow = parseWall(boot.now)
let offset = serverNow != null ? serverNow - Date.now() : 0

export function syncClock(now?: string | null) {
	const value = parseWall(now)
	if (value != null) offset = value - Date.now()
}

export function nowWall(): number {
	return Date.now() + offset
}

const pad = (n: number) => String(n).padStart(2, '0')

export function formatDate(value?: string | null): string {
	const t = parseWall(value)
	if (t == null) return ''
	const d = new Date(t)
	const parts: Record<string, string> = {
		dd: pad(d.getUTCDate()),
		mm: pad(d.getUTCMonth() + 1),
		yyyy: String(d.getUTCFullYear()),
	}
	return (boot.date_format || 'dd-mm-yyyy').replace(/dd|mm|yyyy/g, (token) => parts[token])
}

export function formatTime(value?: string | null): string {
	const t = parseWall(value)
	if (t == null) return ''
	const d = new Date(t)
	return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

export function formatDateTime(value?: string | null): string {
	if (!value) return ''
	return `${formatDate(value)} ${formatTime(value)}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function formatLongDate(value?: string | null): string {
	const t = parseWall(value)
	if (t == null) return ''
	const d = new Date(t)
	return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

function locale(): string {
	switch (boot.number_format) {
		case '#,##,###.##':
			return 'en-IN'
		case '#.###,##':
			return 'de-DE'
		case '# ###.##':
		case '# ###,##':
			return 'fr-FR'
		case "#'###.##":
			return 'de-CH'
		default:
			return 'en-US'
	}
}

export function formatNumber(value?: number | null, decimals = 2): string {
	const n = Number(value || 0)
	return new Intl.NumberFormat(locale(), {
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals,
	}).format(n)
}

export function formatQty(value?: number | null): string {
	const n = Number(value || 0)
	return new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 }).format(n)
}

export function formatPercent(value?: number | null): string {
	const n = Number(value || 0)
	return `${new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 }).format(n)}%`
}

/** "GST 18%", or "Standard (18%)" when the title does not already state the rate. */
export function taxLabel(tax: { title: string; rate: number }): string {
	const pct = formatPercent(tax.rate)
	return tax.title.includes(pct) ? tax.title : `${tax.title} (${pct})`
}

export function currencySymbol(currency?: string | null): string {
	if (!currency) return ''
	return boot.currency_symbols?.[currency] || currency
}

export function formatMoney(value?: number | null, currency?: string | null): string {
	const symbol = currencySymbol(currency || boot.currency)
	return symbol ? `${symbol} ${formatNumber(value)}` : formatNumber(value)
}

/** Compact amount for KPI tiles: 12,34,567 -> "12.35 L" (en-IN) or "1.23 M". */
export function formatCompactMoney(value: number, currency?: string | null): string {
	const symbol = currencySymbol(currency || boot.currency)
	const n = Math.abs(value)
	let text: string
	if (locale() === 'en-IN') {
		if (n >= 1e7) text = `${(value / 1e7).toFixed(2)} Cr`
		else if (n >= 1e5) text = `${(value / 1e5).toFixed(2)} L`
		else text = formatNumber(value, 0)
	} else {
		text = new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 2 }).format(value)
	}
	return symbol ? `${symbol} ${text}` : text
}

export interface Remaining {
	ms: number
	days: number
	hours: number
	minutes: number
	seconds: number
}

export function remaining(target?: string | null, now = nowWall()): Remaining | null {
	const t = parseWall(target)
	if (t == null) return null
	const ms = t - now
	const abs = Math.max(ms, 0)
	return {
		ms,
		days: Math.floor(abs / 86400000),
		hours: Math.floor((abs % 86400000) / 3600000),
		minutes: Math.floor((abs % 3600000) / 60000),
		seconds: Math.floor((abs % 60000) / 1000),
	}
}

export function formatRemaining(r: Remaining | null): string {
	if (!r) return ''
	if (r.ms <= 0) return 'Closed'
	if (r.days >= 1) return `${r.days}d ${r.hours}h left`
	if (r.hours >= 1) return `${r.hours}h ${pad(r.minutes)}m left`
	return `${r.minutes}m ${pad(r.seconds)}s left`
}

export function formatBytes(bytes?: number | null): string {
	const n = Number(bytes || 0)
	if (!n) return ''
	if (n < 1024) return `${n} B`
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
	return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function initials(text?: string | null): string {
	const words = (text || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
	if (!words.length) return 'NA'
	return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase()
}

export function todayIso(): string {
	const d = new Date(nowWall())
	return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}
