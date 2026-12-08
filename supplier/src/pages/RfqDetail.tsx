import { useEffect, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CircleCheck, FilePenLine, FileText, LockKeyhole, TriangleAlert } from 'lucide-react'
import { errorMessage, isForbidden, isNotFound, useApi } from '@/lib/api'
import { formatDate, formatDateTime, formatMoney, formatQty, remaining, syncClock, taxLabel } from '@/lib/format'
import type { RfqDetail as RfqData } from '@/lib/types'
import { BidTimeline } from '@/components/doc'
import { Attachments, Card, CardHeader, Countdown, EmptyState, ErrorState, Fact, ItemCell, LoadingCard, Notice, Pill, RichText, useNow } from '@/components/ui'

export function NotAvailable({ title = 'This request is not open for bidding', message, action }: { title?: string; message: ReactNode; action?: ReactNode }) {
	return (
		<Card>
			<EmptyState
				icon={<LockKeyhole className="h-6 w-6" />}
				title={title}
				text={message}
				action={
					action || (
						<Link to="/rfq" className="btn btn-default">
							Back to open requests
						</Link>
					)
				}
			/>
		</Card>
	)
}

/** What the supplier can do with this RFQ right now. */
export function quoteState(data: RfqData) {
	const closesIn = remaining(data.schedule.bid_end)
	const closed = !!closesIn && closesIn.ms <= 0
	const quote = data.quotation
	const final = !!quote && quote.docstatus !== 0
	return { closed, quote, final, editable: !closed && !final }
}

/** The RFQ as the buyer sent it: read only. Rates are entered on the quotation screen (QuoteEntry). */
export default function RfqDetail() {
	const { name = '' } = useParams()
	const { data, error, isLoading, mutate } = useApi<RfqData>('get_rfq', { name })
	useNow(1000)

	useEffect(() => {
		if (data) syncClock(data.now)
	}, [data])

	if (error) {
		if (isNotFound(error)) return <NotAvailable message="It does not exist, or your company is not invited to it." />
		if (isForbidden(error)) return <NotAvailable message={errorMessage(error)} />
		return <ErrorState message={errorMessage(error)} onRetry={() => mutate()} />
	}
	if (isLoading || !data) return <LoadingCard rows={6} />

	const { closed, quote, final, editable } = quoteState(data)
	const quoteUrl = `/rfq/${encodeURIComponent(data.name)}/quote`
	const quoteAction = editable ? (
		<Link to={quoteUrl} className="btn btn-primary h-10 px-5">
			<FilePenLine className="h-4 w-4" /> {quote ? 'Change my rates' : 'Enter quotation'}
		</Link>
	) : quote ? (
		<Link to={`/quotations/${encodeURIComponent(quote.name)}`} className="btn btn-default h-10 px-5">
			<FileText className="h-4 w-4" /> View quotation
		</Link>
	) : null
	const opening = data.schedule.bid_opening ? ` on ${formatDateTime(data.schedule.bid_opening)}` : ''
	// the Tax column appears only when at least one item has an Item Tax Template
	const hasTax = data.items.some((item) => item.tax)

	return (
		<div className="flex flex-col gap-5">
			<Link to="/rfq" className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-link">
				<span aria-hidden>&larr;</span> Requests for Quotation
			</Link>

			{/* header */}
			<Card className="flex flex-col gap-5 p-6">
				<div className="flex flex-wrap items-start justify-between gap-4">
					<div className="flex min-w-0 flex-col gap-2.5">
						<h1 className="text-[26px] leading-tight font-bold tracking-[-0.01em] break-all">{data.name}</h1>
						<div className="flex flex-wrap items-center gap-2 text-sm">
							{closed ? <Pill tone="red">Bidding closed</Pill> : <Pill tone="green">Bidding open</Pill>}
							{data.schedule.bid_end && <Countdown target={data.schedule.bid_end} prefix="Closes:" />}
							{quote && <Pill tone={final ? 'green' : 'blue'}>{final ? 'Quoted' : 'Draft saved'}</Pill>}
							<span className="text-muted">Issued {formatDate(data.transaction_date)}</span>
						</div>
					</div>
					{quoteAction}
				</div>
				<div className="grid grid-cols-2 gap-4 border-t border-line-soft pt-5 sm:grid-cols-3 xl:grid-cols-5">
					<Fact label="Buyer">{data.company}</Fact>
					<Fact label="Quoting as">{data.supplier_name}</Fact>
					<Fact label="Required by">{formatDate(data.schedule_date)}</Fact>
					<Fact label="Currency">{data.currency}</Fact>
					<Fact label="Incoterm">{data.incoterm ? `${data.incoterm}${data.named_place ? `, ${data.named_place}` : ''}` : ''}</Fact>
				</div>
				<div className="border-t border-line-soft pt-5">
					<BidTimeline schedule={data.schedule} />
				</div>
			</Card>

			{quote && final ? (
				<Notice tone="green" icon={<CircleCheck className="h-5 w-5" />} title={`Quotation ${quote.name} is final`}>
					The buyer has submitted your quotation of {formatMoney(quote.amount, quote.currency)}, so it can no longer be changed.
				</Notice>
			) : closed ? (
				<Notice tone="red" icon={<TriangleAlert className="h-5 w-5" />} title="Bidding has closed">
					Quotations were accepted until {formatDateTime(data.schedule.bid_end)}.
				</Notice>
			) : quote ? (
				<Notice tone="green" icon={<CircleCheck className="h-5 w-5" />} title={`Your quotation ${quote.name} is saved: ${formatMoney(quote.amount, quote.currency)}`}>
					You can change your rates until bidding closes on {formatDateTime(data.schedule.bid_end)}. The buyer's procurement team sees your
					prices only after bid opening{opening}.
				</Notice>
			) : (
				<Notice tone="blue" icon={<LockKeyhole className="h-5 w-5" />} title="Sealed bid">
					Enter your rates on the quotation screen. Quantities are set by the buyer. You can change your rates until bidding closes
					{data.schedule.bid_end ? ` on ${formatDateTime(data.schedule.bid_end)}` : ''}; the buyer's procurement team sees them only after
					bid opening{opening}.
				</Notice>
			)}

			<RichText title="Message from the buyer" html={data.message_for_supplier} />

			{/* requested items: read only */}
			<Card className="overflow-hidden">
				<CardHeader
					title="Requested items"
					extra={
						<span className="text-xs text-muted">
							{data.items.length} item{data.items.length === 1 ? '' : 's'}
						</span>
					}
				/>
				{/* phone */}
				<ul className="divide-y divide-line-soft md:hidden">
					{data.items.map((item) => (
						<li key={item.name} className="flex flex-col gap-2 px-4 py-4">
							<ItemCell code={item.item_code} name={item.item_name} description={item.description} image={item.image} />
							<div className="flex justify-between text-xs text-muted">
								<span>
									Qty <strong className="num text-ink">{formatQty(item.qty)}</strong> {item.uom}
								</span>
								<span>Required by {formatDate(item.schedule_date) || '-'}</span>
							</div>
							{item.tax && <div className="text-xs text-muted">Tax: {taxLabel(item.tax)}</div>}
						</li>
					))}
				</ul>
				{/* tablet / desktop */}
				<div className="hidden overflow-x-auto md:block">
					<table className="fc-table min-w-[640px]">
						<thead>
							<tr>
								<th className="w-12">#</th>
								<th>Item</th>
								<th>Required by</th>
								<th className="r">Qty</th>
								{hasTax && <th>Tax</th>}
							</tr>
						</thead>
						<tbody>
							{data.items.map((item) => (
								<tr key={item.name}>
									<td className="text-muted">{item.idx}</td>
									<td>
										<ItemCell code={item.item_code} name={item.item_name} description={item.description} image={item.image} />
									</td>
									<td className="whitespace-nowrap text-[#475569]">{formatDate(item.schedule_date) || '-'}</td>
									<td className="r num whitespace-nowrap">
										{formatQty(item.qty)} <span className="text-xs text-muted">{item.uom}</span>
									</td>
									{hasTax && <td className="whitespace-nowrap">{item.tax ? taxLabel(item.tax) : <span className="text-muted">-</span>}</td>}
								</tr>
							))}
						</tbody>
					</table>
				</div>
				{editable && (
					<div className="flex flex-col gap-3 border-t border-line-soft bg-hover px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
						<span className="text-sm text-muted">
							{quote ? 'Need to revise a price? Change your rates on the quotation screen.' : 'Ready to quote? Enter your rate for each item you supply.'}
						</span>
						{quoteAction}
					</div>
				)}
			</Card>

			<Attachments files={data.attachments} />
			<RichText title="Terms and conditions" html={data.terms} />
		</div>
	)
}
