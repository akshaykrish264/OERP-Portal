import type { ReactNode } from 'react'
import { Printer } from 'lucide-react'
import { printUrl } from '@/lib/api'
import { formatDateTime, formatMoney, formatNumber, formatPercent, formatQty, nowWall, parseWall, taxLabel } from '@/lib/format'
import type { DocItem, Schedule, Totals } from '@/lib/types'
import { Card, ItemCell, StatusPill, useNow } from './ui'

/* ------------------------------------------------------ header (detail) */

export function DocHead({
	title,
	status,
	docstatus,
	meta,
	actions,
	children,
}: {
	title: string
	status?: string
	docstatus?: number
	meta?: ReactNode
	actions?: ReactNode
	children?: ReactNode
}) {
	return (
		<Card className="flex flex-col gap-5 p-6">
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div className="flex min-w-0 flex-col gap-2.5">
					<h1 className="text-[26px] leading-tight font-bold tracking-[-0.01em] break-all">{title}</h1>
					<div className="flex flex-wrap items-center gap-3 text-sm">
						{status !== undefined && <StatusPill status={status} docstatus={docstatus} />}
						{meta}
					</div>
				</div>
				{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
			</div>
			{children && <div className="grid grid-cols-2 gap-4 border-t border-line-soft pt-5 sm:grid-cols-3 xl:grid-cols-5">{children}</div>}
		</Card>
	)
}

export function PrintActions({ doctype, name, format }: { doctype: string; name: string; format: string }) {
	return (
		<>
			<a className="btn btn-default" href={printUrl(doctype, name, format)} target="_blank" rel="noopener noreferrer">
				<Printer className="h-4 w-4" /> Print
			</a>
		</>
	)
}

/* -------------------------------------------------- items + totals table */

export interface ExtraColumn {
	label: string
	numeric?: boolean
	render: (item: DocItem) => ReactNode
}

/** Discount on a line: its % when given as a %, else the amount per unit. */
function discountText(item: DocItem) {
	if ((item.discount_percentage || 0) > 0) return formatPercent(item.discount_percentage)
	if ((item.discount_amount || 0) > 0) return formatNumber(item.discount_amount)
	return '-'
}

function marginText(item: DocItem) {
	const value = item.margin_rate_or_amount || 0
	if (!value || !item.margin_type) return '-'
	return item.margin_type === 'Percentage' ? formatPercent(value) : formatNumber(value)
}

/**
 * pricing: a supplier quotation, whose lines carry the supplier's quoted rate
 * (Price List Rate), discount and margin. When any line has a discount or a
 * margin, Rate becomes Quoted rate / Discount / Margin / Net rate.
 */
export function ItemsTable({ items, totals, extra = [], pricing = false }: { items: DocItem[]; totals: Totals; extra?: ExtraColumn[]; pricing?: boolean }) {
	// a Tax column only when at least one line has an Item Tax Template
	const hasTax = items.some((item) => item.tax)
	const showPricing =
		pricing && items.some((item) => (item.discount_percentage || 0) > 0 || (item.discount_amount || 0) > 0 || (item.margin_rate_or_amount || 0) > 0)
	const cols = 4 + extra.length + (hasTax ? 1 : 0) + (showPricing ? 3 : 0)
	const money = (value: number) => formatMoney(value, totals.currency)
	return (
		<Card className="overflow-hidden">
			<div className="overflow-x-auto">
				<table className={`fc-table ${showPricing ? 'min-w-[980px]' : 'min-w-[760px]'}`}>
					<thead>
						<tr>
							<th className="w-12">#</th>
							<th>Item</th>
							{extra.map((col) => (
								<th key={col.label} className={col.numeric ? 'r' : ''}>
									{col.label}
								</th>
							))}
							<th className="r">Quantity</th>
							{showPricing ? (
								<>
									<th className="r">Quoted rate</th>
									<th className="r">Discount</th>
									<th className="r">Margin</th>
									<th className="r">Net rate</th>
								</>
							) : (
								<th className="r">Rate</th>
							)}
							{hasTax && <th>Tax</th>}
							<th className="r">Amount</th>
						</tr>
					</thead>
					<tbody>
						{items.map((item) => (
							<tr key={item.idx}>
								<td className="text-muted">{item.idx}</td>
								<td>
									<ItemCell code={item.item_code} name={item.item_name} description={item.description} image={item.image} />
								</td>
								{extra.map((col) => (
									<td key={col.label} className={col.numeric ? 'r num' : ''}>
										{col.render(item)}
									</td>
								))}
								<td className="r num">
									{formatQty(item.qty)} <span className="text-xs text-muted">{item.uom}</span>
								</td>
								{showPricing ? (
									<>
										<td className="r num">{formatNumber(item.price_list_rate || item.rate)}</td>
										<td className="r num">{discountText(item)}</td>
										<td className="r num">{marginText(item)}</td>
										<td className="r num font-medium">{formatNumber(item.rate)}</td>
									</>
								) : (
									<td className="r num">{formatNumber(item.rate)}</td>
								)}
								{hasTax && <td className="whitespace-nowrap">{item.tax ? taxLabel(item.tax) : <span className="text-muted">-</span>}</td>}
								<td className="r num font-semibold">{formatNumber(item.amount)}</td>
							</tr>
						))}
					</tbody>
					<tfoot>
						{(totals.taxes.length > 0 || totals.discount_amount > 0) && (
							<tr>
								<td colSpan={cols} className="r border-l-0 py-2.5 text-[#334155]">
									Net Total
								</td>
								<td className="r num py-2.5">{money(totals.net_total)}</td>
							</tr>
						)}
						{totals.taxes.map((tax, i) => (
							<tr key={i}>
								<td colSpan={cols} className="r border-l-0 py-2.5 text-[#334155]">
									{tax.description}
								</td>
								<td className="r num py-2.5">{money(tax.tax_amount)}</td>
							</tr>
						))}
						<tr className="bg-hover font-bold">
							<td colSpan={cols} className="r border-b-0 border-l-0">
								Grand Total
							</td>
							<td className="r num border-b-0 border-l border-line-soft text-base">{money(totals.amount)}</td>
						</tr>
					</tfoot>
				</table>
			</div>
			{totals.in_words && <p className="border-t border-line-soft px-5 py-3 text-xs text-muted">In words: {totals.in_words}</p>}
		</Card>
	)
}

/* ------------------------------------------------------- bid timeline */

export function BidTimeline({ schedule }: { schedule: Schedule }) {
	useNow(30000)
	const start = parseWall(schedule.bid_start)
	const end = parseWall(schedule.bid_end)
	const opening = parseWall(schedule.bid_opening)
	const now = nowWall()

	const steps = [
		{ label: 'Bidding opens', at: schedule.bid_start, t: start },
		{ label: 'Bidding closes', at: schedule.bid_end, t: end },
		{ label: 'Bids opened by buyer', at: schedule.bid_opening, t: opening },
	]

	let progress = 0
	if (start != null && end != null && end > start) {
		progress = Math.max(0, Math.min(1, (now - start) / (end - start)))
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="relative h-2 overflow-hidden rounded-full bg-[#E2E8F0]" aria-hidden>
				<div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-brand to-[#0B8FD6]" style={{ width: `${progress * 100}%` }} />
			</div>
			<ol className="grid grid-cols-1 gap-3 sm:grid-cols-3">
				{steps.map((step) => {
					const done = step.t != null && now >= step.t
					return (
						<li key={step.label} className="flex items-start gap-2.5">
							<span
								className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full border-2 ${done ? 'border-brand bg-brand' : 'border-[#94A3B8] bg-white'}`}
								aria-hidden
							/>
							<div className="min-w-0">
								<p className="label">{step.label}</p>
								<p className="whitespace-nowrap text-sm font-semibold">{step.at ? formatDateTime(step.at) : 'Not set'}</p>
							</div>
						</li>
					)
				})}
			</ol>
		</div>
	)
}
