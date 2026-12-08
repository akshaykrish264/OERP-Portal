import { useEffect, useState, type FormEvent } from 'react'
import { Building2, KeyRound, LogOut, Mail } from 'lucide-react'
import { errorMessage, logout, testPasswordStrength, updatePassword } from '@/lib/api'
import { boot } from '@/lib/boot'
import { initials } from '@/lib/format'
import { useToast } from '@/components/feedback'
import { Card, CardHeader, Notice, PageHeader, Spinner } from '@/components/ui'

interface Strength {
	score: number
	feedback?: { password_policy_validation_passed?: boolean; warning?: string; suggestions?: string[] }
}

const LABELS = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong']
const COLORS = ['bg-[#DC2626]', 'bg-[#DC2626]', 'bg-[#D97706]', 'bg-[#2563EB]', 'bg-[#16A34A]']

export default function Account() {
	const toast = useToast()
	const [current, setCurrent] = useState('')
	const [next, setNext] = useState('')
	const [confirm, setConfirm] = useState('')
	const [strength, setStrength] = useState<Strength | null>(null)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState('')

	useEffect(() => {
		if (!next) {
			setStrength(null)
			return
		}
		const id = window.setTimeout(() => {
			testPasswordStrength(next)
				.then((r) => setStrength(r.message as Strength))
				.catch(() => setStrength(null))
		}, 350)
		return () => window.clearTimeout(id)
	}, [next])

	const policyFailed = strength?.feedback?.password_policy_validation_passed === false
	const mismatch = !!confirm && confirm !== next

	const submit = async (event: FormEvent) => {
		event.preventDefault()
		setError('')
		if (mismatch || !current || !next) return
		setBusy(true)
		try {
			await updatePassword(current, next)
			setCurrent('')
			setNext('')
			setConfirm('')
			toast('success', 'Your password has been changed.')
		} catch (err) {
			setError(errorMessage(err))
		} finally {
			setBusy(false)
		}
	}

	return (
		<div>
			<PageHeader title="My Account" subtitle="Your sign-in details and the supplier you represent." />

			<div className="grid gap-6 xl:grid-cols-[1fr_1.1fr]">
				<Card>
					<div className="flex items-center gap-4 p-6">
						<span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-lg font-bold text-white">
							{boot.user_image ? <img src={boot.user_image} alt="" className="h-full w-full object-cover" /> : initials(boot.full_name)}
						</span>
						<div className="min-w-0">
							<p className="truncate text-lg font-semibold">{boot.full_name}</p>
							<p className="flex items-center gap-1.5 truncate text-sm text-muted">
								<Mail className="h-3.5 w-3.5" /> {boot.email}
							</p>
						</div>
					</div>
					<div className="border-t border-line-soft px-6 py-5">
						<p className="label mb-3">Supplier</p>
						<ul className="flex flex-col gap-2">
							{(boot.suppliers || []).map((s) => (
								<li key={s.name} className="flex items-center gap-2 text-sm font-semibold">
									<Building2 className="h-4 w-4 text-muted" /> {s.supplier_name}
								</li>
							))}
						</ul>
						<p className="mt-4 text-xs text-muted">To change your name, email or company details, contact the procurement team.</p>
					</div>
					<div className="border-t border-line-soft px-6 py-4">
						<button className="btn btn-default text-[#B91C1C]" onClick={() => logout()}>
							<LogOut className="h-4 w-4" /> Log out
						</button>
					</div>
				</Card>

				<Card>
					<CardHeader title="Change password" icon={<KeyRound className="h-4 w-4 text-muted" />} />
					<form className="flex flex-col gap-4 p-6" onSubmit={submit}>
						{error && <Notice tone="red">{error}</Notice>}
						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium">Current password</span>
							<input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
						</label>
						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium">New password</span>
							<input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
							{strength && (
								<span className="flex flex-col gap-1.5">
									<span className="flex gap-1" aria-hidden>
										{[0, 1, 2, 3].map((i) => (
											<span key={i} className={`h-1.5 flex-1 rounded-full ${i < Math.max(1, strength.score) ? COLORS[strength.score] : 'bg-[#E2E8F0]'}`} />
										))}
									</span>
									<span className="text-xs text-muted">
										{LABELS[strength.score] || ''}
										{strength.feedback?.warning ? `: ${strength.feedback.warning}` : ''}
										{policyFailed ? ' (does not meet the password policy)' : ''}
									</span>
								</span>
							)}
						</label>
						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium">Confirm new password</span>
							<input
								className={`input ${mismatch ? 'border-[#F87171]' : ''}`}
								type="password"
								autoComplete="new-password"
								value={confirm}
								onChange={(e) => setConfirm(e.target.value)}
							/>
							{mismatch && <span className="text-xs text-[#B91C1C]">The passwords do not match.</span>}
						</label>
						<div>
							<button className="btn btn-primary" disabled={busy || !current || !next || !confirm || mismatch || policyFailed}>
								{busy && <Spinner />} Update password
							</button>
						</div>
					</form>
				</Card>
			</div>
		</div>
	)
}
