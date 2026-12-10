import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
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

	// one centred card: logo, sign-in form, access note
	return (
		<div className="flex min-h-screen flex-col items-center justify-center bg-page px-4 py-10">
			<div className="w-full max-w-[420px]">
				<form onSubmit={submit} className="card px-6 pt-9 pb-8 shadow-pop sm:px-8" noValidate>
					<div className="flex flex-col items-center text-center">
						<img src={logoUrl()} alt="" className="h-14 w-auto max-w-[260px] object-contain" />
						<p className="mt-5 text-xs font-semibold tracking-[0.08em] text-muted uppercase">Supplier Portal</p>
						<h1 className="mt-1.5 text-[22px] font-bold tracking-[-0.01em]">Sign in</h1>
						<p className="mt-1 text-sm text-muted">Use the email address the procurement team registered for you.</p>
					</div>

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
				<p className="mt-5 text-center text-xs text-muted">For registered supplier contacts. Ask the procurement team for access.</p>
			</div>
		</div>
	)
}
