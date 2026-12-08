import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'

export const API = 'oerp_portal.portal_api.'

type Params = Record<string, unknown> | undefined

/** GET a portal_api method; `data` is the method's return value (Frappe's "message"). */
export function useApi<T>(method: string, params?: Params, enabled = true) {
	const key = enabled ? [API + method, JSON.stringify(params || {})] : null
	const response = useFrappeGetCall<{ message: T }>(API + method, params as Record<string, unknown>, key, {
		revalidateOnFocus: false,
		shouldRetryOnError: false,
	})
	return { ...response, data: response.data?.message }
}

export function useApiPost<T>(method: string) {
	return useFrappePostCall<{ message: T }>(API + method)
}

// DOMParser documents are inert: no scripts, no image loads, no event handlers.
const stripTags = (text: string) => (new DOMParser().parseFromString(text, 'text/html').body.textContent || '').trim()

/** Readable message from a Frappe error response (frappe.throw text when there is one). */
export function errorMessage(error: unknown): string {
	const err = error as {
		_server_messages?: string
		exception?: string
		message?: string
		httpStatus?: number
		exc_type?: string
	} | null
	if (!err) return ''
	if (err._server_messages) {
		try {
			const messages = (JSON.parse(err._server_messages) as string[]).map((raw) => {
				try {
					const parsed = JSON.parse(raw)
					return typeof parsed === 'string' ? parsed : parsed.message
				} catch {
					return raw
				}
			})
			const text = stripTags(messages.filter(Boolean).join('\n'))
			if (text) return text
		} catch {
			/* fall through */
		}
	}
	if (err.exception) {
		const text = stripTags(err.exception.replace(/^[\w.]+(Error|Exception):\s*/, ''))
		if (text) return text
	}
	if (err.httpStatus === 403) return 'You do not have access to this.'
	if (err.httpStatus === 404) return 'This record was not found.'
	return err.message && err.message !== 'There was an error.' ? err.message : 'Something went wrong. Please try again.'
}

export const isNotFound = (error: unknown) => {
	const err = error as { httpStatus?: number; exc_type?: string } | null
	return err?.httpStatus === 404 || err?.exc_type === 'DoesNotExistError'
}

export const isForbidden = (error: unknown) => {
	const err = error as { httpStatus?: number; exc_type?: string } | null
	return err?.httpStatus === 403 || err?.exc_type === 'PermissionError'
}

async function post(method: string, body: Record<string, unknown>) {
	const response = await fetch(`/api/method/${method}`, {
		method: 'POST',
		credentials: 'include',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			'X-Frappe-CSRF-Token': window.csrf_token || '',
		},
		body: JSON.stringify(body),
	})
	const data = await response.json().catch(() => ({}))
	if (!response.ok) throw { httpStatus: response.status, ...data }
	return data
}

export const login = (usr: string, pwd: string) => post('login', { usr, pwd })

export async function logout() {
	try {
		await post('logout', {})
	} finally {
		window.location.replace('/supplier/login')
	}
}

export const updatePassword = (old_password: string, new_password: string) =>
	post('frappe.core.doctype.user.user.update_password', { old_password, new_password, logout_all_sessions: 0 })

export const testPasswordStrength = (new_password: string) =>
	post('frappe.core.doctype.user.user.test_password_strength', { new_password })

export const printUrl = (doctype: string, name: string, format = 'Standard') =>
	`/printview?doctype=${encodeURIComponent(doctype)}&name=${encodeURIComponent(name)}&format=${encodeURIComponent(format)}&trigger_print=1`
