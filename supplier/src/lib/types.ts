export interface ItemsPreview {
	count: number
	names: string[]
}

export interface Attachment {
	file_name: string
	file_url: string
	file_size?: number
}

export interface QuoteRef {
	name: string
	supplier: string
	status: string
	docstatus: number
	amount: number
	currency: string
	transaction_date: string | null
}

export interface RfqSummary {
	name: string
	transaction_date: string | null
	schedule_date: string | null
	company: string
	supplier: string
	bid_start: string | null
	bid_end: string | null
	bid_opening: string | null
	items: ItemsPreview
	quotation: QuoteRef | null
}

export interface Schedule {
	bid_start: string | null
	bid_end: string | null
	bid_opening: string | null
	is_open: boolean
	is_sealed: boolean
}

/** The Item Tax Template on a line: its title and total rate (e.g. CGST 9 + SGST 9 = 18). */
export interface ItemTax {
	title: string
	rate: number
}

export interface RfqItem {
	name: string
	idx: number
	item_code: string
	item_name: string
	description: string | null
	qty: number
	uom: string
	schedule_date: string | null
	image: string | null
	/** the tax the quotation line will carry; null: the item has no tax */
	tax: ItemTax | null
}

export interface RfqDetail {
	now: string
	name: string
	company: string
	transaction_date: string | null
	schedule_date: string | null
	supplier: string
	supplier_name: string
	suppliers: string[]
	currency: string
	message_for_supplier: string | null
	terms: string | null
	incoterm: string | null
	named_place: string | null
	schedule: Schedule
	items: RfqItem[]
	attachments: Attachment[]
	quotation: QuoteRef | null
	/** the supplier's own draft quotation for this RFQ, to change its rates */
	draft: QuoteDraft | null
}

export type DiscountType = 'percent' | 'amount'
export type MarginType = 'Percentage' | 'Amount' | ''

/** What the supplier entered on one line. Net rate = quoted rate + margin - discount. */
export interface QuoteLine {
	/** the supplier's quoted rate (Supplier Quoted Rate = Price List Rate) */
	rate: number
	discount_type: DiscountType
	discount: number
	margin_type: MarginType
	margin: number
}

export interface QuoteDraft {
	name: string
	supplier: string
	/** RFQ line name -> what the supplier entered */
	lines: Record<string, QuoteLine>
	notes: string
	valid_till: string | null
}

export interface DocItem {
	idx: number
	item_code: string
	item_name: string
	description: string | null
	qty: number
	uom: string
	/** net rate: quoted rate + margin - discount */
	rate: number
	amount: number
	image: string | null
	tax?: ItemTax | null
	/** the supplier's quoted rate (Price List Rate) */
	price_list_rate?: number
	discount_percentage?: number
	discount_amount?: number
	margin_type?: 'Percentage' | 'Amount' | null
	margin_rate_or_amount?: number
	request_for_quotation?: string | null
	lead_time_days?: number | null
	schedule_date?: string | null
	received_qty?: number | null
	billed_amt?: number | null
	purchase_order?: string | null
}

export interface Totals {
	currency: string
	total: number
	net_total: number
	taxes: { description: string; rate: number; tax_amount: number }[]
	total_taxes_and_charges: number
	discount_amount: number
	grand_total: number
	rounded_total: number
	amount: number
	in_words: string | null
}

export interface DocHeader {
	doctype: string
	name: string
	status: string
	docstatus: number
	supplier: string
	supplier_name: string | null
	company: string
	contact_display: string | null
	terms: string | null
	print_format: string
	attachments: Attachment[]
	totals: Totals
	items: DocItem[]
}

export interface QuotationDetail extends DocHeader {
	transaction_date: string | null
	valid_till: string | null
	rfqs: ({ name: string } & Schedule)[]
	now: string
}

export interface OrderDetail extends DocHeader {
	transaction_date: string | null
	schedule_date: string | null
	per_received: number
	per_billed: number
	shipping_address: string | null
}

export interface InvoiceDetail extends DocHeader {
	posting_date: string | null
	due_date: string | null
	bill_no: string | null
	bill_date: string | null
	outstanding_amount: number
	is_return: number
}

export interface ListRow {
	name: string
	status: string
	docstatus: number
	currency: string
	amount: number
	items: ItemsPreview
	transaction_date?: string | null
	valid_till?: string | null
	schedule_date?: string | null
	per_received?: number
	per_billed?: number
	posting_date?: string | null
	due_date?: string | null
	outstanding_amount?: number
	bill_no?: string | null
	rfq?: string | null
}

export interface ListResponse {
	rows: ListRow[]
	has_more: boolean
	statuses: string[]
}

export interface ShortDoc {
	name: string
	status: string
	docstatus: number
	date: string | null
	amount: number
	currency: string
	per_received: number
	per_billed: number
	schedule_date: string | null
}

export interface Dashboard {
	now: string
	counts: {
		open_rfqs: number
		awaiting_quote: number
		quotations: number
		draft_quotations: number
		open_orders: number
		unpaid_invoices: number
	}
	open_order_value: { currency: string; amount: number }[]
	outstanding: { currency: string; amount: number }[]
	rfqs: RfqSummary[]
	recent_orders: ShortDoc[]
	recent_quotations: ShortDoc[]
}
