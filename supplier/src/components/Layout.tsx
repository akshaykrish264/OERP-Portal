import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { ChevronDown, FileText, LayoutDashboard, LogOut, Menu, Package, Receipt, Send, UserRound, X } from 'lucide-react'
import { boot, logoUrl } from '@/lib/boot'
import { useApi, logout } from '@/lib/api'
import { initials } from '@/lib/format'
import type { RfqSummary } from '@/lib/types'

interface NavItem {
	to: string
	label: string
	icon: ReactNode
	end?: boolean
	badge?: number
}

function useOpenRfqCount() {
	const { data } = useApi<{ rfqs: RfqSummary[] }>('get_rfqs')
	return data ? data.rfqs.filter((rfq) => !rfq.quotation).length : undefined
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
	const awaiting = useOpenRfqCount()
	const main: NavItem[] = [
		{ to: '/', label: 'Dashboard', icon: <LayoutDashboard className="h-[18px] w-[18px]" />, end: true },
		{ to: '/rfq', label: 'Requests for Quotation', icon: <FileText className="h-[18px] w-[18px]" />, badge: awaiting },
		{ to: '/quotations', label: 'My Quotations', icon: <Send className="h-[18px] w-[18px]" /> },
		{ to: '/orders', label: 'Purchase Orders', icon: <Package className="h-[18px] w-[18px]" /> },
		{ to: '/invoices', label: 'Purchase Invoices', icon: <Receipt className="h-[18px] w-[18px]" /> },
	]
	const account: NavItem[] = [{ to: '/account', label: 'My Account', icon: <UserRound className="h-[18px] w-[18px]" /> }]

	const link = (item: NavItem) => (
		<li key={item.to}>
			<NavLink
				to={item.to}
				end={item.end}
				onClick={onNavigate}
				className={({ isActive }) =>
					`flex items-center gap-3 rounded-md px-3 py-[9px] text-sm transition-colors ${
						isActive ? 'bg-brand-soft font-semibold text-link' : 'text-ink hover:bg-[#E8EEF5]'
					}`
				}
			>
				{item.icon}
				<span className="flex-1 truncate">{item.label}</span>
				{!!item.badge && (
					<span className="rounded-full bg-[#DC2626] px-1.5 py-px text-[11px] leading-4 font-bold text-white" title={`${item.badge} awaiting your quote`}>
						{item.badge}
					</span>
				)}
			</NavLink>
		</li>
	)

	return (
		<nav aria-label="Portal" className="card p-2">
			<ul className="flex flex-col gap-0.5">{main.map(link)}</ul>
			<ul className="mt-1.5 flex flex-col gap-0.5 border-t border-line-soft pt-1.5">{account.map(link)}</ul>
		</nav>
	)
}

function UserMenu() {
	const [open, setOpen] = useState(false)
	const ref = useRef<HTMLDivElement>(null)
	const supplier = boot.suppliers?.[0]

	useEffect(() => {
		if (!open) return
		const close = (event: MouseEvent | KeyboardEvent) => {
			if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) setOpen(false)
		}
		document.addEventListener('mousedown', close)
		document.addEventListener('keydown', close)
		return () => {
			document.removeEventListener('mousedown', close)
			document.removeEventListener('keydown', close)
		}
	}, [open])

	return (
		<div className="relative" ref={ref}>
			<button
				className="flex items-center gap-2.5 rounded-lg py-1 pr-2 pl-1 hover:bg-head"
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen((v) => !v)}
			>
				<span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-brand text-xs font-bold text-white">
					{boot.user_image ? <img src={boot.user_image} alt="" className="h-full w-full object-cover" /> : initials(boot.full_name)}
				</span>
				<span className="hidden text-left leading-tight sm:block">
					<span className="block max-w-[180px] truncate text-sm font-semibold">{boot.full_name}</span>
					{supplier && <span className="block max-w-[180px] truncate text-xs text-muted">{supplier.supplier_name}</span>}
				</span>
				<ChevronDown className="h-4 w-4 text-muted" />
			</button>
			{open && (
				<div role="menu" className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-[10px] border border-line bg-white shadow-pop">
					<div className="border-b border-line-soft px-4 py-3">
						<p className="truncate text-sm font-semibold">{boot.full_name}</p>
						<p className="truncate text-xs text-muted">{boot.email}</p>
					</div>
					<NavLink role="menuitem" to="/account" onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-hover">
						<UserRound className="h-4 w-4 text-muted" /> My Account
					</NavLink>
					<button role="menuitem" onClick={() => logout()} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-[#B91C1C] hover:bg-[#FEF2F2]">
						<LogOut className="h-4 w-4" /> Log out
					</button>
				</div>
			)}
		</div>
	)
}

export default function Layout() {
	const [drawer, setDrawer] = useState(false)
	const location = useLocation()

	useEffect(() => {
		setDrawer(false)
		window.scrollTo({ top: 0 })
	}, [location.pathname])

	useEffect(() => {
		document.body.style.overflow = drawer ? 'hidden' : ''
	}, [drawer])

	return (
		<div className="min-h-screen">
			<header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
				<div className="mx-auto flex h-16 max-w-[1320px] items-center gap-3 px-4 sm:px-6">
					<button className="btn btn-ghost -ml-2 h-9 w-9 p-0 lg:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}>
						<Menu className="h-5 w-5" />
					</button>
					<NavLink to="/" className="flex items-center gap-3" aria-label="Supplier Portal home">
						<img src={logoUrl()} alt="" className="h-8 w-auto max-w-[180px] object-contain" />
						<span className="hidden border-l border-line pl-3 text-sm font-semibold text-[#334155] md:block">Supplier Portal</span>
					</NavLink>
					<div className="ml-auto">
						<UserMenu />
					</div>
				</div>
			</header>

			<div className="mx-auto flex max-w-[1320px] gap-6 px-4 py-6 sm:px-6">
				<aside className="hidden w-[268px] shrink-0 lg:block">
					<div className="sticky top-[88px]">
						<Sidebar />
					</div>
				</aside>
				<main className="min-w-0 flex-1">
					<Outlet />
				</main>
			</div>

			{drawer && (
				<div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
					<div className="absolute inset-0 bg-[#0F172A]/40" onClick={() => setDrawer(false)} />
					<div className="absolute inset-y-0 left-0 flex w-[290px] max-w-[85vw] flex-col gap-4 bg-page p-4 shadow-pop">
						<div className="flex items-center justify-between">
							<img src={logoUrl()} alt="" className="h-8 w-auto max-w-[180px] object-contain" />
							<button className="btn btn-ghost h-9 w-9 p-0" aria-label="Close menu" onClick={() => setDrawer(false)}>
								<X className="h-5 w-5" />
							</button>
						</div>
						<Sidebar onNavigate={() => setDrawer(false)} />
					</div>
				</div>
			)}
		</div>
	)
}
