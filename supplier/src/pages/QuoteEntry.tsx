import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Info, LockKeyhole, Save } from 'lucide-react'
import { errorMessage, isForbidden, isNotFound, useApi, useApiPost } from '@/lib/api'
import { currencySymbol, formatDate, formatDateTime, formatMoney, formatNumber, formatQty, syncClock, taxLabel, todayIso } from '@/lib/format'
import type { DiscountType, RfqDetail as RfqData, RfqItem, RfqSummary } from '@/lib/types'
import { Dialog, useToast } from '@/components/feedback'
import { Card, CardHeader, Countdown, ErrorState, Fact, ItemCell, LoadingCard, Notice, Pill, Spinner, useNow } from '@/components/ui'
import { NotAvailable, quoteState } from '@/pages/RfqDetail'

const toNumber = (value: string) => {
	const n = parseFloat((value || '').replace(/,/g, ''))
	return Number.isFinite(n) ? n : 0
}
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const numeric = (value: string) => !value || /^[\d.,]*$/.test(value)

type MarginUnit = 'Percentage' | 'Amount'

/** What the supplier typed on one line (text, so a half-typed number stays as typed). */
interface LineInput {
	rate: string
	discountType: DiscountType
	discount: string
	marginType: MarginUnit
	margin: string
}

const EMPTY_LINE: LineInput = { rate: '', discountType: 'percent', discount: '', marginType: 'Percentage', margin: '' }

/**
 * One line's prices, the same rule as the server (oerp_portal/pricing.py):
 *   rate with margin = quoted rate + margin (% of the quoted rate, or an amount)
 *   net rate         = rate with margin - discount (% of the rate with margin, or an amount)
 */
function priceLine(item: RfqItem, input: LineInput) {
	const quoted = toNumber(input.rate)
	const margin = toNumber(input.margin)
	const discount = toNumber(input.discount)
	if (quoted <= 0) return { quoted: 0, net: 0, amount: 0, lineTax: 0, problem: '' }
	const withMargin = quoted + (input.marginType === 'Percentage' ? (quoted * margin) / 100 : margin)
	let net: number
	let problem = ''
	if (input.discountType === 'percent') {
		if (discount >= 100) problem = 'The discount must be less than 100%.'
		net = round2(withMargin * (1 - discount / 100))
	} else {
		if (discount >= withMargin) problem = `The discount must be less than the rate before discount (${formatNumber(withMargin)}).`
		net = round2(withMargin - discount)
	}
	const amount = round2(item.qty * net)
	const lineTax = item.tax ? (amount * item.tax.rate) / 100 : 0
	return { quoted, net, amount, lineTax, problem }
}

/** A number with a unit switch: "%" or the currency. */
function AdjustInput({
	label,
	value,
	unit,
	units,
	disabled,
	invalid,
	onValue,
	onUnit,
}: {
	label: string
	value: string
	unit: string
	units: [string, string][]
	disabled?: boolean
	invalid?: boolean
	onValue: (value: string) => void
	onUnit: (unit: string) => void
}) {
	return (
		<div className="flex">
			<input
				className={`input num h-10 min-w-0 flex-1 rounded-r-none text-right ${invalid ? 'border-[#F87171] bg-[#FEF2F2]' : ''}`}
				inputMode="decimal"
				placeholder="0"
				aria-label={label}
				aria-invalid={invalid}
				disabled={disabled}
				value={value}
				onChange={(e) => onValue(e.target.value)}
				onFocus={(e) => e.target.select()}
			/>
			<select
				className="input h-10 w-[60px] shrink-0 rounded-l-none border-l-0 px-2"
				aria-label={`${label}: percent or amount`}
				disabled={disabled}
				value={unit}
				onChange={(e) => onUnit(e.target.value)}
			>
				{units.map(([key, text]) => (
					<option key={key} value={key}>
						{text}
					</option>
				))}
			</select>
		</div>
	)
}

/**
 * Quotation entry for one RFQ. Quantities are the buyer's and cannot be changed.
 * Per line the supplier enters a quoted rate (blank = not quoted) and, if they
 * want, a discount and a margin, each as a % or an amount; the net rate is
 * quoted rate + margin - discount. Prices start empty, or with the supplier's
 * own saved prices when changing a draft: the buyer's price list (Item Price)
 * is never used. Saved as a draft the supplier can change until Bid End.
 *
 * Tax: an item with an Item Tax Template shows its tax, added on top of the net
 * amount. When no item has one, nothing about tax is shown. The figures here
 * are a preview; the saved quotation carries what ERPNext calculates.
 */
export default function QuoteEntry() {
	const { name = '' } = useParams()
	const navigate = useNavigate()
	const toast = useToast()
	const { data, error, isLoading, mutate } = useApi<RfqData>('get_rfq', { name })
	const rfqList = useApi<{ rfqs: RfqSummary[] }>('get_rfqs')
	const { call, loading: saving } = useApiPost<{ name: string; created: boolean }>('save_quotation')

	const [lines, setLines] = useState<Record<string, LineInput>>({})
	const [notes, setNotes] = useState('')
	const [validTill, setValidTill] = useState('')
	const [supplier, setSupplier] = useState('')
	const [touched, setTouched] = useState(false)
	const [review, setReview] = useState(false)
	const [saveError, setSaveError] = useState('')
	useNow(1000)

	useEffect(() => {
		if (!data) return
		syncClock(data.now)
		const draft = data.draft
		setSupplier(draft?.supplier || data.supplier)
		setLines(
			Object.fromEntries(
				data.items.map((item) => {
					const saved = draft?.lines[item.name]
					if (!saved || !saved.rate) return [item.name, { ...EMPTY_LINE }]
					return [
						item.name,
						{
							rate: String(saved.rate),
							discountType: saved.discount_type,
							discount: saved.discount ? String(saved.discount) : '',
							marginType: saved.margin_type || 'Percentage',
							margin: saved.margin ? String(saved.margin) : '',
						},
					]
				}),
			),
		)
		setNotes(draft?.notes || '')
		setValidTill(draft?.valid_till && draft.valid_till >= todayIso() ? draft.valid_till : '')
	}, [data])

	const computed = useMemo(() => {
		if (!data) return { rows: [], total: 0, tax: 0, grand: 0, priced: 0, problems: 0, hasTax: false }
		let total = 0
		let tax = 0
		let priced = 0
		let problems = 0
		const rows = data.items.map((item) => {
			const input = lines[item.name] || EMPTY_LINE
			const price = priceLine(item, input)
			if (price.problem) problems++
			if (price.quoted > 0) {
				priced++
				total += price.amount
				tax += price.lineTax
			}
			return { item, input, ...price }
		})
		return { rows, total: round2(total), tax: round2(tax), grand: round2(total + tax), priced, problems, hasTax: data.items.some((item) => item.tax) }
	}, [data, lines])

	const back = (
		<Link to={`/rfq/${encodeURIComponent(name)}`} className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-link">
			<span aria-hidden>&larr;</span> {name}
		</Link>
	)

	if (error) {
		if (isNotFound(error)) return <NotAvailable message="It does not exist, or your company is not invited to it." />
		if (isForbidden(error)) return <NotAvailable message={errorMessage(error)} />
		return <ErrorState message={errorMessage(error)} onRetry={() => mutate()} />
	}
	if (isLoading || !data) return <LoadingCard rows={6} />

	const { closed, quote, final } = quoteState(data)
	if (final && quote) {
		return (
			<div className="flex flex-col gap-5">
				{back}
				<NotAvailable
					title={`Quotation ${quote.name} is final`}
					message="The buyer has submitted your quotation, so its rates can no longer be changed."
					action={
						<Link to={`/quotations/${encodeURIComponent(quote.name)}`} className="btn btn-default">
							View quotation
						</Link>
					}
				/>
			</div>
		)
	}
	if (closed) {
		return (
			<div className="flex flex-col gap-5">
				{back}
				<NotAvailable title="Bidding has closed" message={`Quotations were accepted until ${formatDateTime(data.schedule.bid_end)}.`} />
			</div>
		)
	}

	const currency = data.currency
	const symbol = currencySymbol(currency)
	const draft = data.draft
	const opening = data.schedule.bid_opening ? ` on ${formatDateTime(data.schedule.bid_opening)}` : ''
	const until = data.schedule.bid_end ? ` until ${formatDateTime(data.schedule.bid_end)}` : ' while bidding is open'
	const { hasTax } = computed
	const money = (value: number) => formatMoney(value, currency)
	/** with tax: before / tax / including; without: one plain total */
	const totalRows: [string, number][] = hasTax
		? [
				['Total before tax', computed.total],
				['Tax', computed.tax],
				['Total incl. tax', computed.grand],
			]
		: [['Total', computed.total]]

	const setLine = (key: string, patch: Partial<LineInput>) => {
		for (const field of ['rate', 'discount', 'margin'] as const) {
			if (field in patch && !numeric(patch[field] as string)) return
		}
		setLines((current) => ({ ...current, [key]: { ...(current[key] || EMPTY_LINE), ...patch } }))
	}

	const openReview = () => {
		setTouched(true)
		setSaveError('')
		if (computed.problems || !computed.priced) return
		setReview(true)
	}

	const save = async () => {
		setSaveError('')
		try {
			const result = await call({
				rfq: data.name,
				supplier,
				valid_till: validTill || null,
				notes,
				items: computed.rows.map((row) => ({
					rfq_item: row.item.name,
					rate: row.quoted,
					discount_type: row.input.discountType,
					discount: toNumber(row.input.discount),
					margin_type: toNumber(row.input.margin) ? row.input.marginType : '',
					margin: toNumber(row.input.margin),
				})),
			})
			const sq = result.message.name
			toast('success', result.message.created ? `Quotation ${sq} saved for ${data.name}.` : `Prices on ${sq} updated.`)
			setReview(false)
			rfqList.mutate()
			mutate()
			navigate(`/quotations/${encodeURIComponent(sq)}`)
		} catch (err) {
			setSaveError(errorMessage(err))
		}
	}

	const unitOptions: [string, string][] = [
		['percent', '%'],
		['amount', symbol],
	]
	const marginOptions: [string, string][] = [
		['Percentage', '%'],
		['Amount', symbol],
	]

	return (
		<div className="flex flex-col gap-5">
			{back}

			{/* header */}
			<Card className="flex flex-col gap-5 p-6">
				<div className="flex min-w-0 flex-col gap-2.5">
					<h1 className="text-[26px] leading-tight font-bold tracking-[-0.01em]">{draft ? 'Change your rates' : 'Enter your quotation'}</h1>
					<div className="flex flex-wrap items-center gap-2 text-sm">
						<Pill tone="green">Bidding open</Pill>
						{data.schedule.bid_end && <Countdown target={data.schedule.bid_end} prefix="Closes:" />}
						{draft && <Pill tone="blue">Draft {draft.name}</Pill>}
					</div>
				</div>
				<div className="grid grid-cols-2 gap-4 border-t border-line-soft pt-5 sm:grid-cols-3 xl:grid-cols-5">
					<Fact label="Request">{data.name}</Fact>
					<Fact label="Buyer">{data.company}</Fact>
					<Fact label="Quoting as">{draft ? draft.supplier : supplier || data.supplier_name}</Fact>
					<Fact label="Currency">{currency}</Fact>
					<Fact label="Bidding closes">{formatDateTime(data.schedule.bid_end)}</Fact>
				</div>
			</Card>

			<Notice tone="blue" icon={<LockKeyhole className="h-5 w-5" />} title="Quantities are set by the buyer">
				Enter your quoted rate for each item you supply, and leave it blank for an item you do not quote. You can add a discount or a margin
				per item, as a % or an amount: net rate = quoted rate + margin - discount.
				{hasTax && ' Tax shown for an item is added on top of its net amount.'} You can save now and change your prices
				{until}. The buyer's procurement team sees your prices only after bid opening{opening}.
			</Notice>

			{/* prices, one block per item */}
			<Card className="overflow-hidden">
				<CardHeader
					title="Your prices"
					extra={
						<span className="text-xs text-muted">
							{computed.priced} of {data.items.length} priced
						</span>
					}
				/>
				<ul className="divide-y divide-line-soft">
					{computed.rows.map(({ item, input, quoted, net, amount, lineTax, problem }) => {
						const label = item.item_name || item.item_code
						const off = quoted <= 0
						const invalid = touched && !!problem
						return (
							<li key={item.name} className="flex flex-col gap-4 px-5 py-5">
								<div className="flex flex-wrap items-start justify-between gap-3">
									<div className="min-w-0">
										<ItemCell code={item.item_code} name={item.item_name} description={item.description} image={item.image} />
										<div className="mt-1 pl-[52px] text-xs text-muted">
											Required by {formatDate(item.schedule_date) || '-'}
											{item.tax && <> &middot; Tax: {taxLabel(item.tax)}</>}
										</div>
									</div>
									<div className="text-right">
										<div className="label">Amount</div>
										<div className="num text-base font-semibold">{formatNumber(amount)}</div>
										{item.tax && lineTax > 0 && <div className="num text-xs text-muted">+ {formatNumber(lineTax)} tax</div>}
									</div>
								</div>
								<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
									<label className="flex flex-col gap-1">
										<span className="text-xs font-medium text-muted">Qty ({item.uom})</span>
										<input
											className="input num h-10 text-right"
											value={formatQty(item.qty)}
											disabled
											aria-label={`Quantity for ${label}, set by the buyer`}
										/>
									</label>
									<label className="flex flex-col gap-1">
										<span className="text-xs font-medium text-muted">Quoted rate ({symbol})</span>
										<input
											className="input num h-10 text-right"
											inputMode="decimal"
											placeholder="Not quoted"
											aria-label={`Quoted rate for ${label}`}
											value={input.rate}
											onChange={(e) => setLine(item.name, { rate: e.target.value })}
											onFocus={(e) => e.target.select()}
										/>
									</label>
									<div className="flex flex-col gap-1">
										<span className="text-xs font-medium text-muted">Discount</span>
										<AdjustInput
											label={`Discount for ${label}`}
											value={input.discount}
											unit={input.discountType}
											units={unitOptions}
											disabled={off}
											invalid={invalid}
											onValue={(discount) => setLine(item.name, { discount })}
											onUnit={(unit) => setLine(item.name, { discountType: unit as DiscountType })}
										/>
									</div>
									<div className="flex flex-col gap-1">
										<span className="text-xs font-medium text-muted">Margin</span>
										<AdjustInput
											label={`Margin for ${label}`}
											value={input.margin}
											unit={input.marginType}
											units={marginOptions}
											disabled={off}
											onValue={(margin) => setLine(item.name, { margin })}
											onUnit={(unit) => setLine(item.name, { marginType: unit as MarginUnit })}
										/>
									</div>
									<div className="flex flex-col gap-1">
										<span className="text-xs font-medium text-muted">Net rate ({symbol})</span>
										<output
											className="input num flex h-10 items-center justify-end bg-hover font-semibold"
											aria-label={`Net rate for ${label}`}
										>
											{off ? '-' : formatNumber(net)}
										</output>
									</div>
								</div>
								{invalid && <p className="text-xs font-medium text-[#B91C1C]">{problem}</p>}
							</li>
						)
					})}
				</ul>
				<div className="border-t border-line-soft bg-hover px-5 py-4">
					<dl className="ml-auto flex max-w-[380px] flex-col gap-2">
						{totalRows.map(([label, value], i) => {
							const last = i === totalRows.length - 1
							return (
								<div key={label} className={`flex items-center justify-between gap-6 ${last ? 'border-t border-line pt-2 font-bold' : 'text-sm text-[#334155]'}`}>
									<dt>{label}</dt>
									<dd className={`num ${last ? 'text-base' : ''}`}>{money(value)}</dd>
								</div>
							)
						})}
					</dl>
				</div>
			</Card>

			<Card className="p-5">
				<div className="grid gap-5 md:grid-cols-[1fr_260px]">
					<label className="flex flex-col gap-1.5">
						<span className="text-sm font-medium">Notes to the buyer</span>
						<textarea
							className="input min-h-[110px]"
							maxLength={2000}
							placeholder="Delivery lead time, payment terms, validity, exclusions..."
							value={notes}
							onChange={(e) => setNotes(e.target.value)}
						/>
						<span className="text-right text-xs text-muted">{notes.length} / 2000</span>
					</label>
					<div className="flex flex-col gap-4">
						<label className="flex flex-col gap-1.5">
							<span className="text-sm font-medium">Quotation valid till (optional)</span>
							<input className="input" type="date" min={todayIso()} value={validTill} onChange={(e) => setValidTill(e.target.value)} />
						</label>
						{!draft && data.suppliers.length > 1 && (
							<label className="flex flex-col gap-1.5">
								<span className="text-sm font-medium">Quote as</span>
								<select className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
									{data.suppliers.map((s) => (
										<option key={s} value={s}>
											{s}
										</option>
									))}
								</select>
							</label>
						)}
					</div>
				</div>

				<div className="mt-5 flex flex-col gap-3 border-t border-line-soft pt-5 sm:flex-row sm:items-center sm:justify-between">
					<div className="text-sm">
						{touched && computed.problems > 0 ? (
							<span className="font-medium text-[#B91C1C]">Fix the highlighted discounts before saving.</span>
						) : touched && !computed.priced ? (
							<span className="font-medium text-[#B91C1C]">Enter your quoted rate for at least one item.</span>
						) : (
							<span className="text-muted">
								{computed.priced} of {data.items.length} item{data.items.length === 1 ? '' : 's'} priced, total{' '}
								<strong className="text-ink">{money(hasTax ? computed.grand : computed.total)}</strong>
								{hasTax && ' incl. tax'}
							</span>
						)}
					</div>
					<div className="flex gap-2">
						<Link to={`/rfq/${encodeURIComponent(data.name)}`} className="btn btn-default h-10 px-4">
							Cancel
						</Link>
						<button className="btn btn-primary h-10 px-5" onClick={openReview}>
							<Save className="h-4 w-4" /> Review and save
						</button>
					</div>
				</div>
			</Card>

			<Dialog
				open={review}
				title={draft ? 'Save your new prices?' : 'Save quotation?'}
				onClose={() => !saving && setReview(false)}
				footer={
					<>
						<button className="btn btn-default" disabled={saving} onClick={() => setReview(false)}>
							Keep editing
						</button>
						<button className="btn btn-primary" disabled={saving} onClick={save}>
							{saving ? <Spinner /> : <Save className="h-4 w-4" />} Save quotation
						</button>
					</>
				}
			>
				<div className="flex flex-col gap-4 text-sm">
					<dl className="grid grid-cols-2 gap-3 rounded-[10px] border border-line-soft bg-hover p-4">
						<dt className="text-muted">Request</dt>
						<dd className="text-right font-semibold">{data.name}</dd>
						<dt className="text-muted">Quoting as</dt>
						<dd className="text-right font-semibold">{supplier}</dd>
						<dt className="text-muted">Items priced</dt>
						<dd className="text-right font-semibold">
							{computed.priced} of {data.items.length}
						</dd>
						<dt className="text-muted">Valid till</dt>
						<dd className="text-right font-semibold">{validTill ? formatDate(validTill) : 'Not set'}</dd>
						{totalRows.map(([label, value], i) => {
							const last = i === totalRows.length - 1
							return (
								<Fragment key={label}>
									<dt className={last ? 'font-semibold' : 'text-muted'}>{label}</dt>
									<dd className={`num text-right font-semibold ${last ? 'text-base font-bold' : ''}`}>{money(value)}</dd>
								</Fragment>
							)
						})}
					</dl>
					<Notice tone="neutral" icon={<Info className="h-4 w-4" />}>
						You can change your prices again{until}. The buyer's procurement team sees them only after bid opening{opening}.
					</Notice>
					{saveError && <Notice tone="red">{saveError}</Notice>}
				</div>
			</Dialog>
		</div>
	)
}
