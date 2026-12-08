import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CircleAlert, Inbox, LoaderCircle, Paperclip, Search, X } from 'lucide-react'
import { formatBytes, formatRemaining, initials, remaining } from '@/lib/format'
import type { Attachment } from '@/lib/types'

/* ------------------------------------------------------------ status pill */

export type Tone = 'blue' | 'green' | 'orange' | 'purple' | 'red' | 'neutral'

const TONE_CLASS: Record<Tone, string> = {
	blue: 'border-[#93C5FD] bg-[#EFF6FF] text-[#1D4ED8] before:bg-[#2563EB]',
	green: 'border-[#86EFAC] bg-[#F0FDF4] text-[#166534] before:bg-[#16A34A]',
	orange: 'border-[#FCD34D] bg-[#FFFBEB] text-[#92400E] before:bg-[#D97706]',
	purple: 'border-[#C4B5FD] bg-[#F5F3FF] text-[#5B21B6] before:bg-[#7C3AED]',
	red: 'border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C] before:bg-[#DC2626]',
	neutral: 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] before:bg-[#94A3B8]',
}

const STATUS_TONE: Record<string, Tone> = {
	Draft: 'neutral',
	Submitted: 'blue',
	Ordered: 'green',
	Expired: 'red',
	Stopped: 'red',
	Cancelled: 'red',
	'To Receive and Bill': 'orange',
	'To Receive': 'orange',
	'To Bill': 'purple',
	Completed: 'green',
	Delivered: 'green',
	Closed: 'neutral',
	'On Hold': 'red',
	Unpaid: 'orange',
	'Partly Paid': 'blue',
	Overdue: 'red',
	'Overdue and Discounted': 'red',
	'Unpaid and Discounted': 'orange',
	'Partly Paid and Discounted': 'blue',
	Paid: 'green',
	Return: 'purple',
	'Debit Note Issued': 'purple',
}

export function statusTone(status?: string | null, docstatus?: number): Tone {
	if (status && STATUS_TONE[status]) return STATUS_TONE[status]
	return docstatus === 1 ? 'blue' : 'neutral'
}

export function Pill({ tone = 'neutral', children, dot = true, title }: { tone?: Tone; children: ReactNode; dot?: boolean; title?: string }) {
	return (
		<span
			title={title}
			className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-xs leading-[1.4] font-semibold whitespace-nowrap ${
				dot ? 'before:h-[7px] before:w-[7px] before:shrink-0 before:rounded-full before:content-[""]' : ''
			} ${TONE_CLASS[tone]}`}
		>
			<span className="truncate">{children}</span>
		</span>
	)
}

export function StatusPill({ status, docstatus }: { status: string; docstatus?: number }) {
	return <Pill tone={statusTone(status, docstatus)}>{status || (docstatus === 1 ? 'Submitted' : 'Draft')}</Pill>
}

/* ---------------------------------------------------------- live countdown */

export function useNow(intervalMs = 1000) {
	const [tick, setTick] = useState(0)
	useEffect(() => {
		const id = window.setInterval(() => setTick((t) => t + 1), intervalMs)
		return () => window.clearInterval(id)
	}, [intervalMs])
	return tick
}

export function Countdown({ target, prefix }: { target?: string | null; prefix?: string }) {
	useNow(1000)
	const r = remaining(target)
	if (!r) return null
	const tone: Tone = r.ms <= 0 ? 'red' : r.ms < 86400000 ? 'red' : r.ms < 3 * 86400000 ? 'orange' : 'green'
	return (
		<Pill tone={tone}>
			{prefix && r.ms > 0 ? `${prefix} ` : ''}
			{formatRemaining(r)}
		</Pill>
	)
}

/* ------------------------------------------------------------- page bits */

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
	return (
		<div className="mb-5 flex flex-wrap items-end justify-between gap-4">
			<div className="min-w-0">
				{back && (
					<Link to={back.to} className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-link">
						<span aria-hidden>&larr;</span> {back.label}
					</Link>
				)}
				<h1 className="truncate text-[26px] leading-tight font-bold tracking-[-0.01em]">{title}</h1>
				{subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
			</div>
			{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
		</div>
	)
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
	return <section className={`card ${className}`}>{children}</section>
}

export function CardHeader({ title, extra, icon }: { title: ReactNode; extra?: ReactNode; icon?: ReactNode }) {
	return (
		<div className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5">
			<h2 className="flex items-center gap-2 text-[15px] font-semibold">
				{icon}
				{title}
			</h2>
			{extra}
		</div>
	)
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col gap-1">
			<span className="label">{label}</span>
			<span className="text-sm font-semibold break-words">{children || <span className="font-normal text-muted">-</span>}</span>
		</div>
	)
}

export function ItemThumb({ name, image }: { name: string; image?: string | null }) {
	const [broken, setBroken] = useState(false)
	return (
		<div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand-soft text-[13px] font-bold text-link">
			{image && !broken ? (
				<img src={image} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />
			) : (
				<span aria-hidden>{initials(name)}</span>
			)}
		</div>
	)
}

export function ItemCell({ code, name, description, image }: { code: string; name: string; description?: string | null; image?: string | null }) {
	const text = (description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
	const showDesc = text && text !== name && text !== code
	return (
		<div className="flex items-center gap-3">
			<ItemThumb name={name || code} image={image} />
			<div className="flex min-w-0 flex-col gap-0.5">
				<span className="font-semibold">{name || code}</span>
				{name && code !== name && <span className="text-xs text-muted">{code}</span>}
				{showDesc && <span className="line-clamp-2 text-xs text-muted">{text.length > 160 ? `${text.slice(0, 160)}...` : text}</span>}
			</div>
		</div>
	)
}

export function Progress({ value, tone = 'brand', label }: { value: number; tone?: 'brand' | 'green' | 'purple'; label?: string }) {
	const pct = Math.max(0, Math.min(100, value || 0))
	const color = tone === 'green' ? 'bg-[#16A34A]' : tone === 'purple' ? 'bg-[#7C3AED]' : 'bg-brand'
	return (
		<div className="flex min-w-[96px] items-center gap-2" title={label ? `${label}: ${pct.toFixed(0)}%` : undefined}>
			<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]">
				<div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
			</div>
			<span className="num w-9 text-right text-xs font-semibold text-[#475569]">{pct.toFixed(0)}%</span>
		</div>
	)
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
	return <LoaderCircle className={`${className} animate-spin`} aria-hidden />
}

export function Skeleton({ className = '' }: { className?: string }) {
	return <div className={`skeleton ${className}`} />
}

export function LoadingCard({ rows = 4 }: { rows?: number }) {
	return (
		<Card className="p-5">
			<div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
				<Skeleton className="h-6 w-1/3" />
				{Array.from({ length: rows }).map((_, i) => (
					<Skeleton key={i} className="h-10 w-full" />
				))}
			</div>
		</Card>
	)
}

export function EmptyState({ title, text, action, icon }: { title: string; text?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
	return (
		<div className="flex flex-col items-center justify-center px-6 py-14 text-center">
			<div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-link">{icon || <Inbox className="h-6 w-6" />}</div>
			<p className="text-[15px] font-semibold">{title}</p>
			{text && <p className="mt-1 max-w-md text-sm text-muted">{text}</p>}
			{action && <div className="mt-4">{action}</div>}
		</div>
	)
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
	return (
		<Card>
			<EmptyState
				icon={<CircleAlert className="h-6 w-6 text-[#B91C1C]" />}
				title="Could not load this page"
				text={message}
				action={
					onRetry && (
						<button className="btn btn-default" onClick={onRetry}>
							Try again
						</button>
					)
				}
			/>
		</Card>
	)
}

export function Notice({ tone = 'blue', icon, title, children }: { tone?: Tone; icon?: ReactNode; title?: ReactNode; children?: ReactNode }) {
	const cls: Record<Tone, string> = {
		blue: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]',
		green: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#14532D]',
		orange: 'border-[#FDE68A] bg-[#FFFBEB] text-[#78350F]',
		purple: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#4C1D95]',
		red: 'border-[#FECACA] bg-[#FEF2F2] text-[#7F1D1D]',
		neutral: 'border-line bg-hover text-[#334155]',
	}
	return (
		<div className={`flex gap-3 rounded-[10px] border px-4 py-3 text-sm ${cls[tone]}`} role="status">
			{icon && <div className="mt-0.5 shrink-0">{icon}</div>}
			<div className="min-w-0">
				{title && <p className="font-semibold">{title}</p>}
				{children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}
			</div>
		</div>
	)
}

export function SearchBox({ value, onChange, placeholder = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
	return (
		<label className="relative block w-full sm:w-80">
			<span className="sr-only">{placeholder}</span>
			<Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
			<input className="input pr-9 pl-9" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
			{value && (
				<button
					type="button"
					aria-label="Clear search"
					className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted hover:bg-head"
					onClick={() => onChange('')}
				>
					<X className="h-3.5 w-3.5" />
				</button>
			)}
		</label>
	)
}

export function Tabs({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
	return (
		<div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist">
			{options.map((option) => {
				const active = option.value === value
				return (
					<button
						key={option.value || 'all'}
						role="tab"
						aria-selected={active}
						onClick={() => onChange(option.value)}
						className={`h-8 shrink-0 rounded-full border px-3.5 text-[13px] font-medium transition-colors ${
							active ? 'border-brand bg-brand text-white' : 'border-line bg-white text-[#334155] hover:bg-hover'
						}`}
					>
						{option.label}
					</button>
				)
			})}
		</div>
	)
}

export function Attachments({ files }: { files: Attachment[] }) {
	if (!files?.length) return null
	return (
		<Card>
			<CardHeader title="Attachments" icon={<Paperclip className="h-4 w-4 text-muted" />} />
			<ul className="divide-y divide-line-soft">
				{files.map((file) => (
					<li key={file.file_url}>
						<a
							href={file.file_url}
							target="_blank"
							rel="noopener noreferrer"
							className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-hover"
						>
							<span className="truncate font-medium text-link">{file.file_name}</span>
							<span className="shrink-0 text-xs text-muted">{formatBytes(file.file_size)}</span>
						</a>
					</li>
				))}
			</ul>
		</Card>
	)
}

export function RichText({ title, html }: { title: string; html?: string | null }) {
	if (!html) return null
	return (
		<Card>
			<CardHeader title={title} />
			{/* sanitised on the server (frappe sanitize_html) */}
			<div className="prose-erp px-5 py-4" dangerouslySetInnerHTML={{ __html: html }} />
		</Card>
	)
}
