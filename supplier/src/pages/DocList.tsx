import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { errorMessage, useApi } from '@/lib/api'
import { formatDate, formatMoney } from '@/lib/format'
import type { ListResponse, ListRow } from '@/lib/types'
import { Card, EmptyState, ErrorState, LoadingCard, PageHeader, Progress, SearchBox, Spinner, StatusPill, Tabs } from '@/components/ui'

type Kind = 'quotations' | 'orders' | 'invoices'

interface Column {
	label: string
	right?: boolean
	className?: string
	render: (row: ListRow) => ReactNode
}

const itemsText = (row: ListRow) =>
	row.items.names.join(', ') + (row.items.count > row.items.names.length ? ` +${row.items.count - row.items.names.length} more` : '')

const amountCol: Column = { label: 'Grand Total', right: true, render: (row) => <span className="font-semibold">{formatMoney(row.amount, row.currency)}</span> }
const statusCol: Column = { label: 'Status', render: (row) => <StatusPill status={row.status} docstatus={row.docstatus} /> }
const itemsCol: Column = {
	label: 'Items',
	className: 'max-w-[260px]',
	render: (row) => (
		<span className="block truncate text-[#334155]" title={itemsText(row)}>
			{itemsText(row)}
		</span>
	),
}
const dateCol = (label: string, field: keyof ListRow): Column => ({
	label,
	render: (row) => <span className="whitespace-nowrap text-[#475569]">{formatDate(row[field] as string) || '-'}</span>,
})

const CONFIG: Record<Kind, { title: string; subtitle: string; path: string; empty: string; columns: Column[]; mobileDate: keyof ListRow }> = {
	quotations: {
		title: 'My Quotations',
		subtitle: 'All quotations from your company to the buyer, including drafts.',
		path: '/quotations',
		empty: 'You have not sent any quotations yet.',
		mobileDate: 'transaction_date',
		columns: [
			dateCol('Date', 'transaction_date'),
			{ label: 'Request', render: (row) => <span className="text-[#334155]">{row.rfq || '-'}</span> },
			statusCol,
			itemsCol,
			amountCol,
		],
	},
	orders: {
		title: 'Purchase Orders',
		subtitle: 'Orders placed with you, with receipt and billing progress.',
		path: '/orders',
		empty: 'No purchase orders yet.',
		mobileDate: 'transaction_date',
		columns: [
			dateCol('Date', 'transaction_date'),
			dateCol('Required by', 'schedule_date'),
			statusCol,
			{ label: 'Received', render: (row) => <Progress value={row.per_received || 0} tone="green" label="Received" /> },
			{ label: 'Billed', render: (row) => <Progress value={row.per_billed || 0} tone="purple" label="Billed" /> },
			amountCol,
		],
	},
	invoices: {
		title: 'Purchase Invoices',
		subtitle: 'Invoices booked against your orders, with due dates and what is still outstanding.',
		path: '/invoices',
		empty: 'No invoices yet.',
		mobileDate: 'posting_date',
		columns: [
			{ label: 'Your invoice no.', render: (row) => <span className="text-[#334155]">{row.bill_no || '-'}</span> },
			dateCol('Date', 'posting_date'),
			dateCol('Due', 'due_date'),
			statusCol,
			{
				label: 'Outstanding',
				right: true,
				render: (row) => <span className={row.outstanding_amount ? 'font-semibold text-[#92400E]' : 'text-muted'}>{formatMoney(row.outstanding_amount || 0, row.currency)}</span>,
			},
			amountCol,
		],
	},
}

const PAGE = 20

export default function DocList({ kind }: { kind: Kind }) {
	const config = CONFIG[kind]
	const navigate = useNavigate()
	const [search, setSearch] = useState('')
	const [query, setQuery] = useState('')
	const [status, setStatus] = useState('')
	const [pages, setPages] = useState(1)
	const [rows, setRows] = useState<ListRow[]>([])

	// debounce the server search
	useEffect(() => {
		const id = window.setTimeout(() => setQuery(search.trim()), 300)
		return () => window.clearTimeout(id)
	}, [search])

	useEffect(() => {
		setPages(1)
		setRows([])
	}, [kind, query, status])

	const page = pages - 1
	const { data, error, isLoading, mutate } = useApi<ListResponse>('get_list', { kind, search: query, status, start: page * PAGE, page_length: PAGE })
	const [statuses, setStatuses] = useState<string[]>([])

	useEffect(() => {
		if (!data) return
		setRows((current) => {
			const seen = new Set(current.map((r) => r.name))
			return page === 0 ? data.rows : [...current, ...data.rows.filter((r) => !seen.has(r.name))]
		})
		if (!query && data.statuses.length) setStatuses(data.statuses)
	}, [data, page, query])

	const open = (row: ListRow) => navigate(`${config.path}/${encodeURIComponent(row.name)}`)

	return (
		<div>
			<PageHeader title={config.title} subtitle={config.subtitle} />

			<div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<Tabs value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, ...statuses.map((s) => ({ value: s, label: s }))]} />
				<SearchBox value={search} onChange={setSearch} placeholder="Search number or item" />
			</div>

			{error ? (
				<ErrorState message={errorMessage(error)} onRetry={() => mutate()} />
			) : (isLoading && rows.length === 0) || (!data && rows.length === 0) ? (
				<LoadingCard />
			) : rows.length === 0 ? (
				<Card>
					<EmptyState title={query || status ? 'Nothing matches' : config.empty} text={query || status ? 'Try another search or filter.' : undefined} />
				</Card>
			) : (
				<>
					<Card className="hidden overflow-hidden md:block">
						<div className="overflow-x-auto">
							<table className="fc-table min-w-[860px]">
								<thead>
									<tr>
										<th>Number</th>
										{config.columns.map((col) => (
											<th key={col.label} className={col.right ? 'r' : ''}>
												{col.label}
											</th>
										))}
									</tr>
								</thead>
								<tbody>
									{rows.map((row) => (
										<tr key={row.name} className="is-link" onClick={() => open(row)}>
											<td>
												<Link to={`${config.path}/${encodeURIComponent(row.name)}`} className="font-semibold whitespace-nowrap text-link" onClick={(e) => e.stopPropagation()}>
													{row.name}
												</Link>
											</td>
											{config.columns.map((col) => (
												<td key={col.label} className={`${col.right ? 'r num' : ''} ${col.className || ''}`}>
													{col.render(row)}
												</td>
											))}
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</Card>

					<ul className="flex flex-col gap-3 md:hidden">
						{rows.map((row) => (
							<li key={row.name}>
								<Link to={`${config.path}/${encodeURIComponent(row.name)}`} className="card flex flex-col gap-2 p-4">
									<div className="flex items-start justify-between gap-3">
										<span className="font-semibold break-all text-link">{row.name}</span>
										<span className="num shrink-0 text-sm font-semibold">{formatMoney(row.amount, row.currency)}</span>
									</div>
									<p className="truncate text-sm text-[#334155]">{itemsText(row)}</p>
									<div className="flex items-center justify-between gap-2">
										<span className="text-xs text-muted">{formatDate(row[config.mobileDate] as string)}</span>
										<StatusPill status={row.status} docstatus={row.docstatus} />
									</div>
									{kind === 'orders' && (
										<div className="grid grid-cols-2 gap-3 pt-1">
											<Progress value={row.per_received || 0} tone="green" label="Received" />
											<Progress value={row.per_billed || 0} tone="purple" label="Billed" />
										</div>
									)}
								</Link>
							</li>
						))}
					</ul>

					{data?.has_more && (
						<div className="mt-4 flex justify-center">
							<button className="btn btn-default" disabled={isLoading} onClick={() => setPages((p) => p + 1)}>
								{isLoading && <Spinner />} Load more
							</button>
						</div>
					)}
				</>
			)}
		</div>
	)
}
