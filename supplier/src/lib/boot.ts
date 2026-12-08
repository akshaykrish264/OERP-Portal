// Boot data rendered into index.html by oerp_portal/www/supplier.py
// (oerp_portal.portal_api.session_payload plus branding).

export interface SupplierRef {
	name: string
	supplier_name: string
}

export interface Boot {
	user: string
	full_name?: string
	email?: string
	user_image?: string | null
	is_portal_user?: boolean
	suppliers?: SupplierRef[]
	now: string
	date_format: string
	time_format: string
	number_format: string
	currency: string | null
	currency_symbols: Record<string, string>
	company: string | null
	app_title?: string
	logo?: string | null
	favicon?: string | null
	csrf_token?: string
}

declare global {
	interface Window {
		boot?: Boot
		csrf_token?: string
	}
}

const fallback: Boot = {
	user: 'Guest',
	now: '',
	date_format: 'dd-mm-yyyy',
	time_format: 'HH:mm:ss',
	number_format: '#,###.##',
	currency: null,
	currency_symbols: {},
	company: null,
}

export const boot: Boot = { ...fallback, ...(window.boot || {}) }

export const isGuest = () => !boot.user || boot.user === 'Guest'

export const logoUrl = () => boot.logo || '/assets/oerp_theme/images/OERP_THEME-Webware.png'
