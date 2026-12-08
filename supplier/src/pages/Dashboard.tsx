import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Clock, FileText, Package, Receipt, Send } from 'lucide-react'
import { errorMessage, useApi } from '@/lib/api'
import { boot } from '@/lib/boot'
import { formatCompactMoney, formatDate, formatDateTime, formatLongDate, formatMoney, syncClock } from '@/lib/format'
import type { Dashboard as DashboardData } from '@/lib/types'
import { Card, CardHeader, Countdown, EmptyState, ErrorState, LoadingCard, Pill, Progress, Skeleton, StatusPill } from '@/components/ui'

function Kpi({ to, icon, label, value, note, accent }: { to: string; icon: ReactNode; label: string; value: ReactNode; note?: ReactNode; accent: string }) {
	return (
		<Link to={to} className="card group flex flex-col gap-3 p-5 transition-shadow hover:shadow-pop">
			<div className="flex items-center justify-between">
				<span className="label">{label}</span>
				<span className={`flex h-9 w-9 items-center justify-center rounded-lg ${accent}`}>{icon}</span>
			</div>
			<div className="num text-[28px] leading-none font-bold tracking-[-0.02em]">{value}</div>
			<div className="flex items-center justify-between text-xs text-muted">
				<span className="truncate">{note}</span>
				<ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
			</div>
		</Link>
	)
}

const sumText = (rows: { currency: string; amount: number }[]) =>
	rows.length ? rows.map((row) => formatCompactMoney(row.amount, row.currency)).join(' + ') : formatCompactMoney(0)

export default function Dashboard() {
	const { data, error, isLoading, mutate } = useApi<DashboardData>('get_dashboard')
	const navigate = useNavigate()
	if (data) syncClock(data.now)

	const firstName = (boot.full_name || '').split(' ')[0]
	const supplier = boot.suppliers?.map((s) => s.supplier_name).join(', ')

	return (
		<div className="flex flex-col gap-6">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<p className="text-sm text-muted">{formatLongDate(boot.now)}</p>
					<h1 className="text-[26px] leading-tight font-bold tracking-[-0.01em]">Welcome back{firstName ? `, ${firstName}` : ''}</h1>
					{supplier && <p className="mt-0.5 text-sm text-muted">{supplier}</p>}
				</div>
				<Link to="/rfq" className="btn btn-primary">
					<FileText className="h-4 w-4" /> Open requests
				</Link>
			</div>

			{error && <ErrorState message={errorMessage(error)} onRetry={() => mutate()} />}

			<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
				{isLoading || !data ? (
					Array.from({ length: 4 }).map((_, i) => (
						<div key={i} className="card flex flex-col gap-4 p-5">
							<Skeleton className="h-4 w-1/2" />
							<Skeleton className="h-8 w-1/3" />
							<Skeleton className="h-3 w-2/3" />
						</div>
					))
				) : (
					<>
						<Kpi
							to="/rfq"
							label="Open requests"
							value={data.counts.open_rfqs}
							note={data.counts.awaiting_quote ? `${data.counts.awaiting_quote} awaiting your quote` : 'All quoted'}
							icon={<FileText className="h-[18px] w-[18px] text-[#1D4ED8]" />}
							accent="bg-[#EFF6FF]"
						/>
						<Kpi
							to="/quotations"
							label="My quotations"
							value={data.counts.quotations}
							note={`${data.counts.draft_quotations} in draft`}
							icon={<Send className="h-[18px] w-[18px] text-[#5B21B6]" />}
							accent="bg-[#F5F3FF]"
						/>
						<Kpi
							to="/orders"
							label="Open orders"
							value={data.counts.open_orders}
							note={`Value ${sumText(data.open_order_value)}`}
							icon={<Package className="h-[18px] w-[18px] text-[#92400E]" />}
							accent="bg-[#FFFBEB]"
						/>
						<Kpi
							to="/invoices"
							label="Unpaid invoices"
							value={data.counts.unpaid_invoices}
							note={`Outstanding ${sumText(data.outstanding)}`}
							icon={<Receipt className="h-[18px] w-[18px] text-[#166534]" />}
							accent="bg-[#F0FDF4]"
						/>
					</>
				)}
			</div>

			<div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] [&>*]:min-w-0">
				{!data ? (
					<LoadingCard rows={3} />
				) : (
					<Card>
						<CardHeader
							title="Bids closing soon"
							icon={<Clock className="h-4 w-4 text-muted" />}
							extra={
								<Link to="/rfq" className="text-sm font-medium text-link hover:underline">
									View all
								</Link>
							}
						/>
						{data.rfqs.length === 0 ? (
							<EmptyState title="No open requests right now" text="New requests appear here as soon as bidding opens." />
						) : (
							<ul className="divide-y divide-line-soft">
								{data.rfqs.map((rfq) => (
									<li key={rfq.name}>
										<button onClick={() => navigate(`/rfq/${encodeURIComponent(rfq.name)}`)} className="flex w-full flex-wrap items-center gap-3 px-5 py-4 text-left hover:bg-hover">
											<div className="min-w-0 flex-1">
												<p className="font-semibold text-link">{rfq.name}</p>
												<p className="truncate text-sm text-muted">
													{rfq.items.names.join(', ')}
													{rfq.items.count > rfq.items.names.length ? ` +${rfq.items.count - rfq.items.names.length} more` : ''}
												</p>
												<p className="mt-1 text-xs text-muted">Closes {formatDateTime(rfq.bid_end)}</p>
											</div>
											<div className="flex flex-col items-end gap-1.5">
												<Countdown target={rfq.bid_end} />
												{rfq.quotation ? <Pill tone="green">Quoted</Pill> : <Pill tone="orange">Awaiting quote</Pill>}
											</div>
										</button>
									</li>
								))}
							</ul>
						)}
					</Card>
				)}

				{!data ? (
					<LoadingCard rows={3} />
				) : (
					<Card>
						<CardHeader
							title="Recent purchase orders"
							icon={<Package className="h-4 w-4 text-muted" />}
							extra={
								<Link to="/orders" className="text-sm font-medium text-link hover:underline">
									View all
								</Link>
							}
						/>
						{data.recent_orders.length === 0 ? (
							<EmptyState title="No purchase orders yet" />
						) : (
							<ul className="divide-y divide-line-soft">
								{data.recent_orders.map((order) => (
									<li key={order.name}>
										<Link to={`/orders/${encodeURIComponent(order.name)}`} className="flex flex-col gap-2 px-5 py-4 hover:bg-hover">
											<div className="flex items-center justify-between gap-3">
												<span className="truncate font-semibold text-link">{order.name}</span>
												<span className="num text-sm font-semibold">{formatMoney(order.amount, order.currency)}</span>
											</div>
											<div className="flex flex-wrap items-center justify-between gap-2">
												<StatusPill status={order.status} docstatus={1} />
												<span className="text-xs text-muted">Ordered {formatDate(order.date)}</span>
											</div>
											<div className="grid grid-cols-2 gap-4">
												<div>
													<p className="mb-1 text-[11px] text-muted">Received</p>
													<Progress value={order.per_received} tone="green" label="Received" />
												</div>
												<div>
													<p className="mb-1 text-[11px] text-muted">Billed</p>
													<Progress value={order.per_billed} tone="purple" label="Billed" />
												</div>
											</div>
										</Link>
									</li>
								))}
							</ul>
						)}
					</Card>
				)}
			</div>

			{data && data.recent_quotations.length > 0 && (
				<Card className="overflow-hidden">
					<CardHeader
						title="Recent quotations"
						icon={<Send className="h-4 w-4 text-muted" />}
						extra={
							<Link to="/quotations" className="text-sm font-medium text-link hover:underline">
								View all
							</Link>
						}
					/>
					<div className="overflow-x-auto">
						<table className="fc-table sm:min-w-[560px]">
							<thead>
								<tr>
									<th>Quotation</th>
									<th className="hidden sm:table-cell">Date</th>
									<th>Status</th>
									<th className="r">Grand Total</th>
								</tr>
							</thead>
							<tbody>
								{data.recent_quotations.map((q) => (
									<tr key={q.name} className="is-link" onClick={() => navigate(`/quotations/${encodeURIComponent(q.name)}`)}>
										<td className="font-semibold whitespace-nowrap text-link">{q.name}</td>
										<td className="hidden whitespace-nowrap text-[#475569] sm:table-cell">{formatDate(q.date)}</td>
										<td>
											<StatusPill status={q.status} docstatus={q.docstatus} />
										</td>
										<td className="r num font-semibold">{formatMoney(q.amount, q.currency)}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</Card>
			)}
		</div>
	)
}
