import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Info, LockKeyhole, Save } from 'lucide-react'
import { errorMessage, isForbidden, isNotFound, useApi, useApiPost } from '@/lib/api'
import { currencySymbol, formatDate, formatDateTime, formatMoney, formatNumber, formatQty, syncClock, taxLabel, todayIso } from '@/lib/format'
import type { RfqDetail as RfqData, RfqSummary } from '@/lib/types'
import { Dialog, useToast } from '@/components/feedback'
import { Card, CardHeader, Countdown, ErrorState, Fact, ItemCell, LoadingCard, Notice, Pill, Spinner, useNow } from '@/components/ui'
import { NotAvailable, quoteState } from '@/pages/RfqDetail'

const toNumber = (value: string) => {
	const n = parseFloat((value || '').replace(/,/g, ''))
	return Number.isFinite(n) ? n : 0
}

/**
 * Quotation entry for one RFQ. Quantities are the buyer's and cannot be changed;
 * the supplier enters a unit rate per line (blank = not quoted). Rates start
 * empty, or with the supplier's own saved rates when changing a draft: the
 * buyer's price list is never used. Saved as a draft the supplier can change
 * until Bid End.
 *
 * Tax: an item with an Item Tax Template shows its tax, added on top of the
 * rate. When no item has one, nothing about tax is shown. The figures here are
 * a preview; the saved quotation carries the tax ERPNext calculates.
 */
export default function QuoteEntry() {
	const { name = '' } = useParams()
	const navigate = useNavigate()
	const toast = useToast()
	const { data, error, isLoading, mutate } = useApi<RfqData>('get_rfq', { name })
	const rfqList = useApi<{ rfqs: RfqSummary[] }>('get_rfqs')
	const { call, loading: saving } = useApiPost<{ name: string; created: boolean }>('save_quotation')

	const [rates, setRates] = useState<Record<string, string>>({})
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
		setRates(Object.fromEntries(data.items.map((item) => [item.name, draft?.rates[item.name] ? String(draft.rates[item.name]) : ''])))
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
			const text = rates[item.name] ?? ''
			const rate = toNumber(text)
			const amount = item.qty * rate
			const lineTax = item.tax && rate > 0 ? (amount * item.tax.rate) / 100 : 0
			const problem = rate < 0 ? 'Cannot be negative' : ''
			if (problem) problems++
			if (rate > 0) {
				priced++
				total += amount
				tax += lineTax
			}
			return { item, text, rate, amount, lineTax, problem }
		})
		const round = (n: number) => Math.round(n * 100) / 100
		return { rows, total: round(total), tax: round(tax), grand: round(total + tax), priced, problems, hasTax: data.items.some((item) => item.tax) }
	}, [data, rates])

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

	const setRate = (key: string, value: string) => {
		if (value && !/^[\d.,]*$/.test(value)) return
		setRates((current) => ({ ...current, [key]: value }))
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
				items: computed.rows.map((row) => ({ rfq_item: row.item.name, rate: row.rate })),
			})
			const sq = result.message.name
			toast('success', result.message.created ? `Quotation ${sq} saved for ${data.name}.` : `Rates on ${sq} updated.`)
			setReview(false)
			rfqList.mutate()
			mutate()
			navigate(`/quotations/${encodeURIComponent(sq)}`)
		} catch (err) {
			setSaveError(errorMessage(err))
		}
	}

	const rateInput = (key: string, label: string, problem: string, extra = '') => (
		<input
			className={`input num text-right ${extra} ${touched && problem ? 'border-[#F87171] bg-[#FEF2F2]' : ''}`}
			inputMode="decimal"
			placeholder="Not quoted"
			aria-label={label}
			aria-invalid={touched && !!problem}
			value={rates[key] ?? ''}
			onChange={(e) => setRate(key, e.target.value)}
			onFocus={(e) => e.target.select()}
		/>
	)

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
				Enter your unit rate for each item you supply, and leave it blank for an item you do not quote.
				{hasTax && ' Rates are before tax: the tax shown for an item is added on top.'} You can save now and change your rates
				{until}. The buyer's procurement team sees your prices only after bid opening{opening}.
			</Notice>

			{/* rates */}
			<Card className="overflow-hidden">
				<CardHeader
					title="Your rates"
					extra={
						<span className="text-xs text-muted">
							{computed.priced} of {data.items.length} priced
						</span>
					}
				/>
				{/* phone: one card per item */}
				<ul className="divide-y divide-line-soft md:hidden">
					{computed.rows.map(({ item, amount, lineTax, problem }) => (
						<li key={item.name} className="flex flex-col gap-3 px-4 py-4">
							<ItemCell code={item.item_code} name={item.item_name} description={item.description} image={item.image} />
							<div className="text-xs text-muted">Required by {formatDate(item.schedule_date) || '-'}</div>
							<div className="grid grid-cols-2 gap-3">
								<label className="flex flex-col gap-1">
									<span className="text-xs font-medium text-muted">Qty ({item.uom})</span>
									<input className="input num text-right" value={formatQty(item.qty)} disabled aria-label={`Quantity for ${item.item_name}, set by the buyer`} />
								</label>
								<label className="flex flex-col gap-1">
									<span className="text-xs font-medium text-muted">Rate ({symbol})</span>
									{rateInput(item.name, `Rate for ${item.item_name}`, problem)}
								</label>
							</div>
							<div className="flex items-center justify-between text-sm">
								{touched && problem ? <span className="text-xs text-[#B91C1C]">{problem}</span> : <span className="text-muted">Amount</span>}
								<span className="num font-semibold">{formatNumber(amount)}</span>
							</div>
							{item.tax && (
								<div className="flex items-center justify-between text-sm">
									<span className="text-muted">Tax: {taxLabel(item.tax)}</span>
									<span className="num">{formatNumber(lineTax)}</span>
								</div>
							)}
						</li>
					))}
					{totalRows.map(([label, value], i) => {
						const last = i === totalRows.length - 1
						return (
							<li
								key={label}
								className={`flex items-center justify-between px-4 ${last ? 'bg-hover py-3 font-bold' : 'py-2.5 text-sm text-[#334155]'}`}
							>
								<span>{label}</span>
								<span className={`num ${last ? 'text-base' : ''}`}>{money(value)}</span>
							</li>
						)
					})}
				</ul>

				{/* tablet / desktop */}
				<div className="hidden overflow-x-auto md:block">
					<table className={`fc-table ${hasTax ? 'min-w-[880px]' : 'min-w-[760px]'}`}>
						<thead>
							<tr>
								<th className="w-12">#</th>
								<th>Item</th>
								<th className="r w-[150px]">Qty</th>
								<th className="r w-[180px]">Rate ({symbol})</th>
								{hasTax && <th>Tax</th>}
								<th className="r">Amount</th>
							</tr>
						</thead>
						<tbody>
							{computed.rows.map(({ item, amount, lineTax, problem }) => (
								<tr key={item.name}>
									<td className="text-muted">{item.idx}</td>
									<td>
										<ItemCell code={item.item_code} name={item.item_name} description={item.description} image={item.image} />
										{/* under the item, not a column: leaves room for Tax */}
										<div className="mt-1 pl-[52px] text-xs text-muted">Required by {formatDate(item.schedule_date) || '-'}</div>
									</td>
									<td className="r">
										<div className="flex items-center justify-end gap-1.5">
											<input
												className="input num h-9 w-[96px] text-right"
												value={formatQty(item.qty)}
												disabled
												aria-label={`Quantity for ${item.item_name}, set by the buyer`}
											/>
											<span className="w-9 text-left text-xs text-muted">{item.uom}</span>
										</div>
									</td>
									<td className="r">
										{rateInput(item.name, `Rate for ${item.item_name}`, problem, 'h-9')}
										{touched && problem && <p className="mt-1 text-right text-xs text-[#B91C1C]">{problem}</p>}
									</td>
									{hasTax && (
										<td className="whitespace-nowrap">
											{item.tax ? (
												<>
													<div>{taxLabel(item.tax)}</div>
													{lineTax > 0 && <div className="num text-xs text-muted">+ {formatNumber(lineTax)}</div>}
												</>
											) : (
												<span className="text-muted">-</span>
											)}
										</td>
									)}
									<td className="r num font-semibold">{formatNumber(amount)}</td>
								</tr>
							))}
						</tbody>
						<tfoot>
							{totalRows.map(([label, value], i) =>
								i === totalRows.length - 1 ? (
									<tr key={label} className="bg-hover font-bold">
										<td colSpan={hasTax ? 5 : 4} className="r border-b-0 border-l-0">
											{label}
										</td>
										<td className="r num border-b-0 border-l border-line-soft text-base">{money(value)}</td>
									</tr>
								) : (
									<tr key={label}>
										<td colSpan={hasTax ? 5 : 4} className="r border-l-0 py-2.5 text-[#334155]">
											{label}
										</td>
										<td className="r num py-2.5">{money(value)}</td>
									</tr>
								),
							)}
						</tfoot>
					</table>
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
							<span className="font-medium text-[#B91C1C]">Fix the highlighted rates before saving.</span>
						) : touched && !computed.priced ? (
							<span className="font-medium text-[#B91C1C]">Enter your rate for at least one item.</span>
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
				title={draft ? 'Save your new rates?' : 'Save quotation?'}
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
						You can change your rates again{until}. The buyer's procurement team sees them only after bid opening{opening}.
					</Notice>
					{saveError && <Notice tone="red">{saveError}</Notice>}
				</div>
			</Dialog>
		</div>
	)
}
