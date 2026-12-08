import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { errorMessage, useApi } from '@/lib/api'
import { formatDate, formatDateTime, syncClock } from '@/lib/format'
import type { RfqSummary } from '@/lib/types'
import { Card, Countdown, EmptyState, ErrorState, LoadingCard, PageHeader, Pill, SearchBox, Tabs } from '@/components/ui'

const itemsText = (rfq: RfqSummary) =>
	rfq.items.names.join(', ') + (rfq.items.count > rfq.items.names.length ? ` +${rfq.items.count - rfq.items.names.length} more` : '')

export default function RfqList() {
	const { data, error, isLoading, mutate } = useApi<{ now: string; rfqs: RfqSummary[] }>('get_rfqs')
	const [search, setSearch] = useState('')
	const [tab, setTab] = useState('')
	const navigate = useNavigate()
	if (data) syncClock(data.now)

	const rows = useMemo(() => {
		const q = search.trim().toLowerCase()
		return (data?.rfqs || []).filter((rfq) => {
			if (tab === 'open' && rfq.quotation) return false
			if (tab === 'quoted' && !rfq.quotation) return false
			return !q || rfq.name.toLowerCase().includes(q) || itemsText(rfq).toLowerCase().includes(q)
		})
	}, [data, search, tab])

	const awaiting = data?.rfqs.filter((r) => !r.quotation).length || 0

	return (
		<div>
			<PageHeader
				title="Requests for Quotation"
				subtitle="Requests open for bidding right now. A request leaves this list when its bidding closes."
			/>

			<div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<Tabs
					value={tab}
					onChange={setTab}
					options={[
						{ value: '', label: `All${data ? ` (${data.rfqs.length})` : ''}` },
						{ value: 'open', label: `Awaiting quote${data ? ` (${awaiting})` : ''}` },
						{ value: 'quoted', label: `Quoted${data ? ` (${data.rfqs.length - awaiting})` : ''}` },
					]}
				/>
				<SearchBox value={search} onChange={setSearch} placeholder="Search request or item" />
			</div>

			{error ? (
				<ErrorState message={errorMessage(error)} onRetry={() => mutate()} />
			) : isLoading || !data ? (
				<LoadingCard />
			) : rows.length === 0 ? (
				<Card>
					<EmptyState
						icon={<FileText className="h-6 w-6" />}
						title={data.rfqs.length ? 'No requests match' : 'No requests open for bidding'}
						text={data.rfqs.length ? 'Try another search or filter.' : 'You will see a request here as soon as its bidding opens.'}
					/>
				</Card>
			) : (
				<>
					{/* table: tablet and up */}
					<Card className="hidden overflow-hidden md:block">
						<div className="overflow-x-auto">
							<table className="fc-table min-w-[820px]">
								<thead>
									<tr>
										<th>Request</th>
										<th>Items</th>
										<th>Required by</th>
										<th>Bidding closes</th>
										<th>Your quotation</th>
									</tr>
								</thead>
								<tbody>
									{rows.map((rfq) => (
										<tr key={rfq.name} className="is-link" onClick={() => navigate(`/rfq/${encodeURIComponent(rfq.name)}`)}>
											<td>
												<Link to={`/rfq/${encodeURIComponent(rfq.name)}`} className="font-semibold whitespace-nowrap text-link" onClick={(e) => e.stopPropagation()}>
													{rfq.name}
												</Link>
												<p className="text-xs text-muted">Issued {formatDate(rfq.transaction_date)}</p>
											</td>
											<td className="max-w-[280px]">
												<p className="truncate text-[#334155]" title={itemsText(rfq)}>
													{itemsText(rfq)}
												</p>
												<p className="text-xs text-muted">
													{rfq.items.count} item{rfq.items.count === 1 ? '' : 's'}
												</p>
											</td>
											<td className="whitespace-nowrap text-[#475569]">{formatDate(rfq.schedule_date) || '-'}</td>
											<td>
												<div className="flex flex-col items-start gap-1">
													<span className="whitespace-nowrap text-sm text-[#475569]">{formatDateTime(rfq.bid_end) || 'No deadline'}</span>
													{rfq.bid_end && <Countdown target={rfq.bid_end} />}
												</div>
											</td>
											<td>{rfq.quotation ? <Pill tone="green">Quoted: {rfq.quotation.name}</Pill> : <Pill tone="orange">Awaiting quote</Pill>}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</Card>

					{/* cards: phone */}
					<ul className="flex flex-col gap-3 md:hidden">
						{rows.map((rfq) => (
							<li key={rfq.name}>
								<Link to={`/rfq/${encodeURIComponent(rfq.name)}`} className="card flex flex-col gap-2 p-4">
									<div className="flex items-start justify-between gap-3">
										<span className="font-semibold text-link">{rfq.name}</span>
										{rfq.bid_end && <Countdown target={rfq.bid_end} />}
									</div>
									<p className="line-clamp-2 text-sm text-[#334155]">{itemsText(rfq)}</p>
									<div className="flex items-center justify-between gap-2 text-xs text-muted">
										<span>Closes {formatDateTime(rfq.bid_end) || '-'}</span>
										{rfq.quotation ? <Pill tone="green">Quoted</Pill> : <Pill tone="orange">Awaiting quote</Pill>}
									</div>
								</Link>
							</li>
						))}
					</ul>
				</>
			)}
		</div>
	)
}
