import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, FileText, LockKeyhole, Package, Receipt } from 'lucide-react'
import { errorMessage, login } from '@/lib/api'
import { logoUrl } from '@/lib/boot'
import { Notice, Spinner } from '@/components/ui'

export default function Login() {
	const [params] = useSearchParams()
	const [usr, setUsr] = useState('')
	const [pwd, setPwd] = useState('')
	const [show, setShow] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState('')

	const target = () => {
		const next = params.get('next') || '/'
		// only paths inside the portal
		return next.startsWith('/') && !next.startsWith('//') ? `/supplier${next === '/' ? '' : next}` : '/supplier'
	}

	const submit = async (event: FormEvent) => {
		event.preventDefault()
		setError('')
		setBusy(true)
		try {
			await login(usr.trim(), pwd)
			// full reload: the page must be rendered again for the new session (CSRF token, boot data)
			window.location.replace(target())
		} catch (err) {
			const status = (err as { httpStatus?: number }).httpStatus
			setError(status === 401 ? 'Incorrect email or password.' : errorMessage(err))
			setBusy(false)
		}
	}

	return (
		<div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
			<div className="relative hidden overflow-hidden bg-gradient-to-br from-[#023E62] via-brand to-[#0B7BC0] p-12 text-white lg:flex lg:flex-col lg:justify-between">
				<div className="absolute -top-24 -right-24 h-80 w-80 rounded-full bg-white/5" aria-hidden />
				<div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-white/5" aria-hidden />
				<div className="relative inline-flex w-fit rounded-xl bg-white px-4 py-3 shadow-sm">
					<img src={logoUrl()} alt="" className="h-9 w-auto max-w-[240px] object-contain" />
				</div>
				<div className="relative max-w-md">
					<h1 className="text-[34px] leading-tight font-bold tracking-[-0.02em]">Supplier Portal</h1>
					<p className="mt-3 text-[15px] leading-relaxed text-white/80">
						Quote on open requests before bidding closes, and follow your purchase orders and invoices in one place.
					</p>
					<ul className="mt-8 flex flex-col gap-4 text-sm">
						{[
							{ icon: <FileText className="h-4 w-4" />, text: 'Requests for quotation while bidding is open' },
							{ icon: <LockKeyhole className="h-4 w-4" />, text: 'Sealed bids: procurement sees quotations only after bid opening' },
							{ icon: <Package className="h-4 w-4" />, text: 'Purchase orders with receipt and billing progress' },
							{ icon: <Receipt className="h-4 w-4" />, text: 'Invoices with due dates and outstanding amounts' },
						].map((row) => (
							<li key={row.text} className="flex items-center gap-3">
								<span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15">{row.icon}</span>
								{row.text}
							</li>
						))}
					</ul>
				</div>
				<p className="relative text-xs text-white/60">For registered supplier contacts. Ask the procurement team for access.</p>
			</div>

			<div className="flex items-center justify-center px-5 py-12">
				<form onSubmit={submit} className="w-full max-w-[400px]" noValidate>
					<img src={logoUrl()} alt="" className="mb-8 h-9 w-auto max-w-[220px] object-contain lg:hidden" />
					<h2 className="text-2xl font-bold tracking-[-0.01em]">Sign in</h2>
					<p className="mt-1 text-sm text-muted">Use the email address the procurement team registered for you.</p>

					<div className="mt-7 flex flex-col gap-4">
						{error && <Notice tone="red">{error}</Notice>}
						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium">Email</span>
							<input
								className="input h-11"
								type="email"
								autoComplete="username"
								value={usr}
								onChange={(e) => setUsr(e.target.value)}
								required
								autoFocus
							/>
						</label>
						<label className="flex flex-col gap-1.5">
							<span className="flex items-center justify-between text-sm font-medium">
								Password
								<a href="/login#forgot" className="text-xs font-medium text-link hover:underline">
									Forgot password?
								</a>
							</span>
							<span className="relative">
								<input
									className="input h-11 pr-11"
									type={show ? 'text' : 'password'}
									autoComplete="current-password"
									value={pwd}
									onChange={(e) => setPwd(e.target.value)}
									required
								/>
								<button
									type="button"
									className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1.5 text-muted hover:bg-head"
									aria-label={show ? 'Hide password' : 'Show password'}
									onClick={() => setShow((v) => !v)}
								>
									{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
								</button>
							</span>
						</label>
						<button className="btn btn-primary mt-2 h-11 w-full text-[15px]" disabled={busy || !usr || !pwd}>
							{busy && <Spinner />} Sign in
						</button>
					</div>
				</form>
			</div>
		</div>
	)
}
