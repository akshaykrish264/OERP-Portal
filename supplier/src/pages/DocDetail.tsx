import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CircleCheck, FilePenLine, LockKeyhole, SearchX } from 'lucide-react'
import { errorMessage, isNotFound, useApi } from '@/lib/api'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatQty, syncClock } from '@/lib/format'
import type { InvoiceDetail, OrderDetail, QuotationDetail } from '@/lib/types'
import { DocHead, ItemsTable, PrintActions } from '@/components/doc'
import { Attachments, Card, CardHeader, EmptyState, ErrorState, Fact, LoadingCard, Notice, Progress, RichText } from '@/components/ui'

function Shell({ back, children }: { back: { to: string; label: string }; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-5">
			<Link to={back.to} className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-link">
				<span aria-hidden>&larr;</span> {back.label}
			</Link>
			{children}
		</div>
	)
}

function useDoc<T>(method: string, back: { to: string; label: string }) {
	const { name = '' } = useParams()
	const { data, error, isLoading, mutate } = useApi<T>(method, { name })
	let fallback: ReactNode = null
	if (error) {
		fallback = (
			<Shell back={back}>
				{isNotFound(error) ? (
					<Card>
						<EmptyState icon={<SearchX className="h-6 w-6" />} title="Not found" text={`${name} does not exist or is not addressed to your company.`} />
					</Card>
				) : (
					<ErrorState message={errorMessage(error)} onRetry={() => mutate()} />
				)}
			</Shell>
		)
	} else if (isLoading || !data) {
		fallback = (
			<Shell back={back}>
				<LoadingCard rows={6} />
			</Shell>
		)
	}
	return { data, fallback }
}

/* ------------------------------------------------------------ quotation */

export function QuotationPage() {
	const back = { to: '/quotations', label: 'My Quotations' }
	const { data, fallback } = useDoc<QuotationDetail>('get_quotation', back)
	if (fallback || !data) return fallback
	syncClock(data.now)
	const sealed = data.rfqs.find((rfq) => rfq.is_sealed)
	// a draft for one RFQ whose bid window is still open: the supplier can change its rates
	const amendable = data.docstatus === 0 && data.rfqs.length === 1 && data.rfqs[0].is_open ? data.rfqs[0] : null

	return (
		<Shell back={back}>
			<DocHead
				title={data.name}
				status={data.status}
				docstatus={data.docstatus}
				meta={<span className="text-muted">{formatDate(data.transaction_date)}</span>}
				actions={
					<div className="flex flex-wrap items-center gap-2">
						{amendable && (
							<Link to={`/rfq/${encodeURIComponent(amendable.name)}/quote`} className="btn btn-primary">
								<FilePenLine className="h-4 w-4" /> Change rates
							</Link>
						)}
						<PrintActions doctype={data.doctype} name={data.name} format={data.print_format} />
					</div>
				}
			>
				<Fact label="Supplier">{data.supplier_name || data.supplier}</Fact>
				<Fact label="Buyer">{data.company}</Fact>
				<Fact label="Request">{data.rfqs.map((rfq) => rfq.name).join(', ')}</Fact>
				<Fact label="Valid till">{formatDate(data.valid_till)}</Fact>
				<Fact label="Grand Total">{formatMoney(data.totals.amount, data.totals.currency)}</Fact>
			</DocHead>

			{sealed ? (
				<Notice tone="blue" icon={<LockKeyhole className="h-5 w-5" />} title="Sealed until bid opening">
					The buyer's procurement team can open this quotation from {formatDateTime(sealed.bid_opening)}.
					{amendable?.bid_end ? ` You can change your rates until bidding closes on ${formatDateTime(amendable.bid_end)}.` : ''}
				</Notice>
			) : data.rfqs.some((rfq) => rfq.bid_opening) ? (
				<Notice tone="neutral" icon={<CircleCheck className="h-5 w-5 text-[#16A34A]" />} title="Bids opened">
					Bid opening has passed, so the buyer's procurement team can now review this quotation.
				</Notice>
			) : null}

			<ItemsTable
				items={data.items}
				totals={data.totals}
				pricing
				extra={
					data.items.some((item) => item.lead_time_days)
						? [{ label: 'Lead time', numeric: true, render: (item) => (item.lead_time_days ? `${item.lead_time_days} days` : '-') }]
						: []
				}
			/>
			<RichText title="Your notes and terms" html={data.terms} />
			<Attachments files={data.attachments} />
		</Shell>
	)
}

/* ---------------------------------------------------------------- order */

export function OrderPage() {
	const back = { to: '/orders', label: 'Purchase Orders' }
	const { data, fallback } = useDoc<OrderDetail>('get_order', back)
	if (fallback || !data) return fallback

	return (
		<Shell back={back}>
			<DocHead
				title={data.name}
				status={data.status}
				docstatus={data.docstatus}
				meta={<span className="text-muted">Ordered {formatDate(data.transaction_date)}</span>}
				actions={<PrintActions doctype={data.doctype} name={data.name} format={data.print_format} />}
			>
				<Fact label="Supplier">{data.supplier_name || data.supplier}</Fact>
				<Fact label="Buyer">{data.company}</Fact>
				<Fact label="Required by">{formatDate(data.schedule_date)}</Fact>
				<Fact label="Currency">{data.totals.currency}</Fact>
				<Fact label="Grand Total">{formatMoney(data.totals.amount, data.totals.currency)}</Fact>
			</DocHead>

			<div className="grid gap-4 sm:grid-cols-2">
				<Card className="p-5">
					<p className="label">Received by buyer</p>
					<p className="num mt-1 text-2xl font-bold">{formatNumber(data.per_received, 0)}%</p>
					<div className="mt-3">
						<Progress value={data.per_received} tone="green" />
					</div>
				</Card>
				<Card className="p-5">
					<p className="label">Billed</p>
					<p className="num mt-1 text-2xl font-bold">{formatNumber(data.per_billed, 0)}%</p>
					<div className="mt-3">
						<Progress value={data.per_billed} tone="purple" />
					</div>
				</Card>
			</div>

			<ItemsTable
				items={data.items}
				totals={data.totals}
				extra={[
					{ label: 'Required by', render: (item) => <span className="whitespace-nowrap text-[#475569]">{formatDate(item.schedule_date) || '-'}</span> },
					{ label: 'Received', numeric: true, render: (item) => `${formatQty(item.received_qty)} / ${formatQty(item.qty)}` },
				]}
			/>

			{data.shipping_address && (
				<Card>
					<CardHeader title="Deliver to" />
					<div className="prose-erp px-5 py-4" dangerouslySetInnerHTML={{ __html: data.shipping_address }} />
				</Card>
			)}
			<RichText title="Terms and conditions" html={data.terms} />
			<Attachments files={data.attachments} />
		</Shell>
	)
}

/* -------------------------------------------------------------- invoice */

export function InvoicePage() {
	const back = { to: '/invoices', label: 'Purchase Invoices' }
	const { data, fallback } = useDoc<InvoiceDetail>('get_invoice', back)
	if (fallback || !data) return fallback
	const orders = [...new Set(data.items.map((item) => item.purchase_order).filter(Boolean))] as string[]

	return (
		<Shell back={back}>
			<DocHead
				title={data.name}
				status={data.status}
				docstatus={data.docstatus}
				meta={<span className="text-muted">Posted {formatDate(data.posting_date)}</span>}
				actions={<PrintActions doctype={data.doctype} name={data.name} format={data.print_format} />}
			>
				<Fact label="Your invoice no.">{data.bill_no ? `${data.bill_no}${data.bill_date ? ` (${formatDate(data.bill_date)})` : ''}` : ''}</Fact>
				<Fact label="Buyer">{data.company}</Fact>
				<Fact label="Due date">{formatDate(data.due_date)}</Fact>
				<Fact label="Purchase order">
					{orders.length
						? orders.map((po, i) => (
								<span key={po}>
									{i > 0 && ', '}
									<Link className="text-link hover:underline" to={`/orders/${encodeURIComponent(po)}`}>
										{po}
									</Link>
								</span>
							))
						: ''}
				</Fact>
				<Fact label="Outstanding">
					<span className={data.outstanding_amount > 0 ? 'text-[#92400E]' : 'text-[#166534]'}>{formatMoney(data.outstanding_amount, data.totals.currency)}</span>
				</Fact>
			</DocHead>

			{data.is_return ? <Notice tone="purple" title="Return / debit note">This document reverses an earlier invoice.</Notice> : null}

			<ItemsTable items={data.items} totals={data.totals} />
			<RichText title="Terms and conditions" html={data.terms} />
			<Attachments files={data.attachments} />
		</Shell>
	)
}
