"""JSON API for the React supplier portal (oerp_portal, route /supplier).

Same rules as the Jinja portal pages (/rfq, /supplier-quotations, ...):

    * Every call needs a user linked to a Supplier through that Supplier's
      Portal Users table (portal_access.py keeps that link). The supplier
      always comes from that link, never from the request.
    * RFQs: submitted, the supplier is invited, and only while the bid
      window is open (bidding.py). One quotation per RFQ and supplier
      (overrides/supplier_quotation.py), saved as a draft like ERPNext's
      portal "Make Quotation". Quantities are the RFQ's; the supplier enters
      only rates, and can change them on the draft until Bid End. No buyer
      price list or pricing rule is applied (portal_access.sq_supplier_pricing),
      so the buyer's price list rates never reach the supplier.
    * Lists use ERPNext's portal filters: quotations and invoices include
      drafts (docstatus < 2), orders are submitted only (docstatus 1).
    * Attachments follow what the supplier already gets: public files on
      quotations / orders / invoices (ERPNext's portal rule), and RFQ files
      only when the RFQ is set to send its attachments to suppliers.

Records are read with frappe.get_all / frappe.get_doc after the supplier
check in this module, so Desk permissions (Purchase User) are not what
decides visibility here: the supplier link is.
"""

import html
import re

import frappe
from frappe import _
from frappe.utils import cint, escape_html, flt, getdate, now_datetime, nowdate, strip_html_tags
from frappe.utils.html_utils import sanitize_html

from oerp_portal import bidding, portal_access, pricing

RFQ = bidding.RFQ
SQ = "Supplier Quotation"
PO = "Purchase Order"
PI = "Purchase Invoice"

# list key -> doctype, extra list fields, ERPNext portal docstatus filter
LISTS = {
	"quotations": (SQ, ["transaction_date", "valid_till"], ["<", 2]),
	"orders": (PO, ["transaction_date", "schedule_date", "per_received", "per_billed"], 1),
	"invoices": (PI, ["posting_date", "due_date", "outstanding_amount", "bill_no"], ["<", 2]),
}
OPEN_ORDER_STATUSES = ("To Receive and Bill", "To Bill", "To Receive")
MAX_PAGE = 100


# ---------------------------------------------------------------- helpers


def _my_suppliers():
	suppliers = portal_access._user_suppliers(frappe.session.user)
	if not suppliers:
		frappe.throw(
			_("Your account is not linked to a supplier. Please contact the procurement team."),
			frappe.PermissionError,
		)
	return suppliers


def _dt(value):
	return str(value) if value else None


def _is_rounded_total_disabled(row):
	return bool(
		row.get("disable_rounded_total")
		or cint(frappe.db.get_single_value("Global Defaults", "disable_rounded_total"))
	)


def _display_total(row):
	"""Same amount the Jinja list shows: grand total when rounding is off, else rounded total."""
	if _is_rounded_total_disabled(row):
		return flt(row.get("grand_total"))
	return flt(row.get("rounded_total")) or flt(row.get("grand_total"))


def _items_preview(child_doctype, names):
	preview = {}
	if not names:
		return preview
	for row in frappe.get_all(
		child_doctype,
		filters={"parent": ["in", names]},
		fields=["parent", "item_code", "item_name"],
		order_by="idx asc",
	):
		preview.setdefault(row.parent, []).append(row.item_name or row.item_code)
	return {name: {"count": len(items), "names": items[:3]} for name, items in preview.items()}


def _print_format(doctype):
	"""Same default the Jinja detail page uses for its Print link."""
	return (
		frappe.db.get_value(
			"Property Setter", {"property": "default_print_format", "doc_type": doctype}, "value"
		)
		or "Standard"
	)


def _public_attachments(doctype, name):
	return frappe.get_all(
		"File",
		filters={"attached_to_doctype": doctype, "attached_to_name": name, "is_private": 0, "is_folder": 0},
		fields=["file_name", "file_url", "file_size"],
		order_by="creation asc",
	)


def _rfq_attachments(rfq):
	if not frappe.db.get_value(RFQ, rfq, "send_attached_files"):
		return []
	return frappe.get_all(
		"File",
		filters={"attached_to_doctype": RFQ, "attached_to_name": rfq, "is_folder": 0},
		fields=["file_name", "file_url", "file_size"],
		order_by="creation asc",
	)


def _schedule_payload(schedule):
	now = now_datetime()
	return {
		"bid_start": _dt(schedule.start),
		"bid_end": _dt(schedule.end),
		"bid_opening": _dt(schedule.opening),
		"is_open": bidding.is_window_open(schedule, now),
		"is_sealed": bidding.is_sealed(schedule, now),
	}


def _currency_of(supplier, company):
	from erpnext.accounts.party import get_party_account_currency

	return (
		frappe.get_cached_value("Supplier", supplier, "default_currency")
		or get_party_account_currency("Supplier", supplier, company)
		or frappe.get_cached_value("Company", company, "default_currency")
	)


def _quotations_for_rfqs(rfqs, suppliers):
	"""{rfq: {name, status, docstatus, grand_total, currency}} - the supplier's
	live quotation per RFQ (at most one, see overrides/supplier_quotation.py)."""
	if not rfqs:
		return {}
	rows = frappe.db.sql(
		"""
		select distinct sqi.request_for_quotation as rfq, sq.name, sq.supplier, sq.status, sq.docstatus,
			sq.grand_total, sq.rounded_total, sq.disable_rounded_total, sq.currency, sq.transaction_date
		from `tabSupplier Quotation Item` sqi
		join `tabSupplier Quotation` sq on sq.name = sqi.parent
		where sqi.request_for_quotation in %(rfqs)s and sq.supplier in %(suppliers)s and sq.docstatus < 2
		order by sq.creation desc
		""",
		{"rfqs": tuple(rfqs), "suppliers": tuple(suppliers)},
		as_dict=True,
	)
	result = {}
	for row in rows:
		result.setdefault(
			row.rfq,
			{
				"name": row.name,
				"supplier": row.supplier,
				"status": row.status,
				"docstatus": row.docstatus,
				"amount": _display_total(row),
				"currency": row.currency,
				"transaction_date": _dt(row.transaction_date),
			},
		)
	return result


def _notes_text(terms):
	"""The supplier's notes back as plain text (saved as escaped HTML with <br>)."""
	if not terms:
		return ""
	return html.unescape(strip_html_tags(re.sub(r"<br\s*/?>", "\n", terms))).strip()


def _notes_html(notes):
	notes = (notes or "").strip()
	return escape_html(notes).replace("\n", "<br>") if notes else None


def _draft_payload(quotation, rfq):
	"""Quoted rates, discounts, margins, notes and validity of the supplier's
	draft, to edit it."""
	if not quotation or quotation["docstatus"] != 0:
		return None
	doc = frappe.get_doc(SQ, quotation["name"])
	return {
		"name": doc.name,
		"supplier": doc.supplier,
		"lines": {
			row.request_for_quotation_item: pricing.line_input(row)
			for row in doc.items
			if row.request_for_quotation == rfq and row.request_for_quotation_item
		},
		"notes": _notes_text(doc.terms),
		"valid_till": _dt(doc.valid_till),
	}


def _open_rfqs(suppliers):
	"""RFQs the supplier may see right now: same query as the Jinja /rfq list."""
	now = now_datetime()
	rows = frappe.db.sql(
		f"""
		select rfq.name, rfq.transaction_date, rfq.schedule_date, rfq.company,
			rfq.{bidding.BID_START} as bid_start, rfq.{bidding.BID_END} as bid_end,
			rfq.{bidding.BID_OPENING} as bid_opening, min(rs.supplier) as supplier
		from `tabRequest for Quotation Supplier` rs
		join `tab{RFQ}` rfq on rfq.name = rs.parent
		where rs.supplier in %(suppliers)s and rfq.docstatus = 1
			and (rfq.{bidding.BID_START} is null or rfq.{bidding.BID_START} <= %(now)s)
			and (rfq.{bidding.BID_END} is null or rfq.{bidding.BID_END} >= %(now)s)
		group by rfq.name, rfq.transaction_date, rfq.schedule_date, rfq.company, rfq.creation,
			rfq.{bidding.BID_START}, rfq.{bidding.BID_END}, rfq.{bidding.BID_OPENING}
		order by (rfq.{bidding.BID_END} is null), rfq.{bidding.BID_END} asc, rfq.creation desc
		""",
		{"suppliers": tuple(suppliers), "now": now},
		as_dict=True,
	)
	names = [row.name for row in rows]
	preview = _items_preview("Request for Quotation Item", names)
	quoted = _quotations_for_rfqs(names, suppliers)
	return [
		{
			"name": row.name,
			"transaction_date": _dt(row.transaction_date),
			"schedule_date": _dt(row.schedule_date),
			"company": row.company,
			"supplier": row.supplier,
			"bid_start": _dt(row.bid_start),
			"bid_end": _dt(row.bid_end),
			"bid_opening": _dt(row.bid_opening),
			"items": preview.get(row.name, {"count": 0, "names": []}),
			"quotation": quoted.get(row.name),
		}
		for row in rows
	]


def _get_visible(doctype, name, suppliers):
	"""The record if it belongs to one of the supplier(s) and passes ERPNext's portal docstatus filter."""
	docstatus = LISTS[{SQ: "quotations", PO: "orders", PI: "invoices"}[doctype]][2]
	values = frappe.db.get_value(doctype, name, ["supplier", "docstatus"], as_dict=True) if name else None
	if not values or values.supplier not in suppliers:
		raise frappe.DoesNotExistError(_("{0} {1} was not found.").format(_(doctype), name))
	if (docstatus == 1 and values.docstatus != 1) or (docstatus != 1 and values.docstatus >= 2):
		raise frappe.DoesNotExistError(_("{0} {1} was not found.").format(_(doctype), name))
	return frappe.get_doc(doctype, name)


def _tax_payload(tax):
	"""What the supplier sees of an item's tax: the template title and its total rate."""
	return {"title": tax["title"], "rate": tax["rate"]} if tax else None


def _template_tax(template, company):
	"""Tax payload for an Item Tax Template already set on a document line."""
	if not template:
		return None
	accounts = [
		row
		for row in frappe.get_cached_doc("Item Tax Template", template).taxes
		if frappe.get_cached_value("Account", row.tax_type, "company") == company
	]
	if not accounts:
		return None
	return {
		"title": frappe.get_cached_value("Item Tax Template", template, "title") or template,
		"rate": flt(sum(flt(row.tax_rate) for row in accounts)),
	}


def _items_payload(doc, extra=()):
	rows = []
	for row in doc.get("items") or []:
		item = {
			"idx": row.idx,
			"item_code": row.item_code,
			"item_name": row.item_name,
			"description": row.description,
			"qty": flt(row.qty),
			"uom": row.uom,
			"rate": flt(row.get("rate")),
			"amount": flt(row.get("amount")),
			"price_list_rate": flt(row.get("price_list_rate")),
			"discount_percentage": flt(row.get("discount_percentage")),
			"discount_amount": flt(row.get("discount_amount")),
			"margin_type": row.get("margin_type") or None,
			"margin_rate_or_amount": flt(row.get("margin_rate_or_amount")),
			"image": row.get("image"),
			"tax": _template_tax(row.get("item_tax_template"), doc.company),
		}
		for field in extra:
			item[field] = _dt(row.get(field)) if field.endswith("date") else row.get(field)
		rows.append(item)
	return rows


def _totals_payload(doc):
	return {
		"currency": doc.currency,
		"total": flt(doc.get("total")),
		"net_total": flt(doc.get("net_total")),
		"taxes": [
			{"description": tax.description, "rate": flt(tax.rate), "tax_amount": flt(tax.tax_amount)}
			for tax in doc.get("taxes") or []
			if tax.tax_amount
		],
		"total_taxes_and_charges": flt(doc.get("total_taxes_and_charges")),
		"discount_amount": flt(doc.get("discount_amount")),
		"grand_total": flt(doc.get("grand_total")),
		"rounded_total": flt(doc.get("rounded_total")),
		"amount": _display_total(doc),
		"in_words": doc.get("in_words"),
	}


def _header_payload(doc):
	return {
		"doctype": doc.doctype,
		"name": doc.name,
		"status": doc.status,
		"docstatus": doc.docstatus,
		"supplier": doc.supplier,
		"supplier_name": doc.get("supplier_name"),
		"company": doc.company,
		"contact_display": doc.get("contact_display"),
		"terms": sanitize_html(doc.terms) if doc.get("terms") else None,
		"print_format": _print_format(doc.doctype),
		"attachments": _public_attachments(doc.doctype, doc.name),
		"totals": _totals_payload(doc),
	}


# ------------------------------------------------------------- session


def session_payload():
	"""Boot data for /supplier (also the response of get_session)."""
	user = frappe.session.user
	settings = frappe.db.get_value(
		"System Settings", "System Settings", ["date_format", "time_format", "number_format"], as_dict=True
	)
	company = frappe.defaults.get_global_default("company")
	currency = frappe.get_cached_value("Company", company, "default_currency") if company else None

	payload = {
		"user": user,
		"now": _dt(now_datetime()),
		"date_format": settings.date_format or "dd-mm-yyyy",
		"time_format": settings.time_format or "HH:mm:ss",
		"number_format": settings.number_format or "#,###.##",
		"currency": currency,
		"currency_symbols": {
			row.name: row.symbol or row.name
			for row in frappe.get_all("Currency", filters={"enabled": 1}, fields=["name", "symbol"])
		},
		"company": company,
	}
	if user == "Guest":
		return payload

	info = frappe.db.get_value("User", user, ["full_name", "email", "user_image"], as_dict=True) or {}
	suppliers = portal_access._user_suppliers(user)
	payload.update(
		{
			"full_name": info.get("full_name") or user,
			"email": info.get("email") or user,
			"user_image": info.get("user_image"),
			"is_portal_user": bidding.is_portal_user(user),
			"suppliers": [
				{"name": name, "supplier_name": frappe.get_cached_value("Supplier", name, "supplier_name") or name}
				for name in suppliers
			],
		}
	)
	return payload


@frappe.whitelist()
def get_session():
	return session_payload()


# ------------------------------------------------------------- dashboard


@frappe.whitelist()
def get_dashboard():
	suppliers = _my_suppliers()
	rfqs = _open_rfqs(suppliers)

	quotations = frappe.get_all(
		SQ,
		filters={"supplier": ["in", suppliers], "docstatus": ["<", 2]},
		fields=["name", "status", "docstatus", "transaction_date", "grand_total", "rounded_total", "disable_rounded_total", "currency"],
		order_by="creation desc",
	)
	orders = frappe.get_all(
		PO,
		filters={"supplier": ["in", suppliers], "docstatus": 1},
		fields=["name", "status", "transaction_date", "schedule_date", "grand_total", "rounded_total", "disable_rounded_total", "currency", "per_received", "per_billed"],
		order_by="creation desc",
	)
	unpaid = frappe.get_all(
		PI,
		filters={"supplier": ["in", suppliers], "docstatus": 1, "outstanding_amount": [">", 0]},
		fields=["currency", "outstanding_amount"],
	)

	def by_currency(rows, field):
		totals = {}
		for row in rows:
			totals[row.currency] = totals.get(row.currency, 0) + flt(row.get(field) if field else _display_total(row))
		return [{"currency": currency, "amount": amount} for currency, amount in totals.items()]

	open_orders = [row for row in orders if row.status in OPEN_ORDER_STATUSES]

	def short(row, date_field="transaction_date"):
		return {
			"name": row.name,
			"status": row.status,
			"docstatus": row.get("docstatus", 1),
			"date": _dt(row.get(date_field)),
			"amount": _display_total(row),
			"currency": row.currency,
			"per_received": flt(row.get("per_received")),
			"per_billed": flt(row.get("per_billed")),
			"schedule_date": _dt(row.get("schedule_date")),
		}

	return {
		"now": _dt(now_datetime()),
		"counts": {
			"open_rfqs": len(rfqs),
			"awaiting_quote": len([row for row in rfqs if not row["quotation"]]),
			"quotations": len(quotations),
			"draft_quotations": len([row for row in quotations if row.docstatus == 0]),
			"open_orders": len(open_orders),
			"unpaid_invoices": len(unpaid),
		},
		"open_order_value": by_currency(open_orders, None),
		"outstanding": by_currency(unpaid, "outstanding_amount"),
		"rfqs": rfqs[:6],
		"recent_orders": [short(row) for row in orders[:5]],
		"recent_quotations": [short(row) for row in quotations[:5]],
	}


# ----------------------------------------------------------------- RFQs


@frappe.whitelist()
def get_rfqs():
	return {"now": _dt(now_datetime()), "rfqs": _open_rfqs(_my_suppliers())}


def _open_rfq_for(name, suppliers):
	"""(rfq doc, my invited suppliers) - only while the bid window is open, else not found."""
	if not name or not frappe.db.exists(RFQ, {"name": name, "docstatus": 1}):
		raise frappe.DoesNotExistError(_("Request for Quotation {0} was not found.").format(name))
	invited = frappe.get_all(
		"Request for Quotation Supplier", filters={"parent": name}, pluck="supplier", order_by="idx asc"
	)
	mine = [supplier for supplier in invited if supplier in suppliers]
	if not mine:
		raise frappe.DoesNotExistError(_("Request for Quotation {0} was not found.").format(name))
	schedule = bidding.get_schedule(name)
	if not bidding.is_window_open(schedule):
		frappe.throw(
			_("Bidding for {0} is not open. Quotations are accepted from {1} to {2}.").format(
				name, bidding._fmt(schedule.start), bidding._fmt(schedule.end)
			),
			frappe.PermissionError,
			title=_("Bidding Not Open"),
		)
	return frappe.get_doc(RFQ, name), mine, schedule


@frappe.whitelist()
def get_rfq(name):
	suppliers = _my_suppliers()
	doc, mine, schedule = _open_rfq_for(name, suppliers)
	supplier = mine[0]
	currency = _currency_of(supplier, doc.company)
	quotation = _quotations_for_rfqs([doc.name], mine).get(doc.name)
	# header date is optional on an RFQ; then the earliest line date is what the buyer needs first
	item_dates = [row.schedule_date for row in doc.items if row.schedule_date]
	tax_category = frappe.get_cached_value("Supplier", supplier, "tax_category")

	return {
		"now": _dt(now_datetime()),
		"name": doc.name,
		"company": doc.company,
		"transaction_date": _dt(doc.transaction_date),
		"schedule_date": _dt(doc.schedule_date or (min(item_dates) if item_dates else None)),
		"supplier": supplier,
		"supplier_name": frappe.get_cached_value("Supplier", supplier, "supplier_name") or supplier,
		"suppliers": mine,
		"currency": currency,
		"message_for_supplier": sanitize_html(doc.message_for_supplier) if doc.get("message_for_supplier") else None,
		"terms": sanitize_html(doc.terms) if doc.get("terms") else None,
		"incoterm": doc.get("incoterm"),
		"named_place": doc.get("named_place"),
		"schedule": _schedule_payload(schedule),
		"items": [
			{
				"name": row.name,
				"idx": row.idx,
				"item_code": row.item_code,
				"item_name": row.item_name,
				"description": row.description,
				"qty": flt(row.qty),
				"uom": row.uom,
				"schedule_date": _dt(row.schedule_date),
				"image": row.get("image"),
				# the Item Tax Template the quotation will carry (none: no tax)
				"tax": _tax_payload(portal_access.item_tax(row.item_code, doc.company, tax_category)),
			}
			for row in doc.items
		],
		"attachments": _rfq_attachments(doc.name),
		"quotation": quotation,
		"draft": _draft_payload(quotation, doc.name),
	}


@frappe.whitelist(methods=["POST"])
def save_quotation(rfq, items, notes=None, valid_till=None, supplier=None):
	"""Create the supplier's quotation for an open RFQ, or change it, as a draft.

	items: [{rfq_item, rate, discount_type, discount, margin_type, margin}]:
	rate is the supplier's quoted rate (stored in Price List Rate, "Supplier
	Quoted Rate"), discount is "percent" or "amount", margin_type is
	"Percentage", "Amount" or empty; Rate (net) = quoted + margin - discount, see
	pricing.py. Item, quantity, UOM and the rest come from the RFQ line on the
	server, and a line with no quoted rate is not quoted. A draft can be changed
	until Bid End; once the buyer has submitted it, it is final."""
	from erpnext.buying.doctype.request_for_quotation.request_for_quotation import create_rfq_items

	suppliers = _my_suppliers()
	rfq_doc, mine, _schedule = _open_rfq_for(rfq, suppliers)
	if supplier and supplier not in mine:
		frappe.throw(_("You can only quote as a supplier invited to this request."), frappe.PermissionError)
	if not supplier:
		current = _quotations_for_rfqs([rfq_doc.name], mine).get(rfq_doc.name)
		supplier = current["supplier"] if current else mine[0]

	existing = _quotations_for_rfqs([rfq_doc.name], [supplier]).get(rfq_doc.name)
	if existing and existing["docstatus"] != 0:
		frappe.throw(
			_("Quotation {0} has been submitted by the buyer and can no longer be changed.").format(existing["name"]),
			title=_("Quotation Final"),
		)

	if valid_till and getdate(valid_till) < getdate(nowdate()):
		frappe.throw(_("Valid Till cannot be in the past."), title=_("Invalid Date"))

	rfq_rows = {row.name: row for row in rfq_doc.items}
	entries = frappe.parse_json(items) or []
	if not isinstance(entries, list):
		frappe.throw(_("Invalid items."))
	precision = frappe.get_precision("Supplier Quotation Item", "rate", currency=_currency_of(supplier, rfq_doc.company))
	prices = {}
	seen = set()
	for entry in entries:
		entry = frappe._dict(entry or {})
		row = rfq_rows.get(entry.get("rfq_item"))
		if not row or row.name in seen:
			frappe.throw(_("This quotation does not match the request. Reload the page and try again."))
		seen.add(row.name)
		label = _("Row {0} ({1})").format(row.idx, row.item_name or row.item_code)
		if flt(entry.get("rate")) < 0:
			frappe.throw(_("{0}: the quoted rate cannot be negative.").format(label), title=_("Check Your Rates"))
		if flt(entry.get("rate")) == 0:
			continue  # not quoted
		prices[row.name] = pricing.quoted_line(
			entry.get("rate"),
			entry.get("discount_type"),
			entry.get("discount"),
			entry.get("margin_type"),
			entry.get("margin"),
			precision=precision,
			label=label,
		)
	priced = [row for row in rfq_doc.items if row.name in prices]
	if not priced:
		frappe.throw(_("Enter your rate for at least one item."), title=_("Nothing to Quote"))

	def line_values(row):
		qty = flt(row.qty)
		return {"qty": qty, "stock_qty": qty * flt(row.conversion_factor or 1), **prices[row.name]}

	def append_line(sq, line):
		# ERPNext's create_rfq_items copies only item, qty, rate and the like: the
		# quoted rate, margin and discount are set here, before set_missing_values,
		# or ERPNext would fill Price List Rate from the buyer's Item Price.
		create_rfq_items(sq, sq.supplier, frappe._dict({**line.as_dict(), **line_values(line)}))
		sq.items[-1].update(line_values(line))

	if existing:
		sq = frappe.get_doc(SQ, existing["name"], for_update=True)
		current_rows = {
			row.request_for_quotation_item: row for row in sq.items if row.request_for_quotation == rfq_doc.name
		}
		# lines of other RFQs (a buyer-keyed quotation can cover several) stay as they are
		kept = [row for row in sq.items if row.request_for_quotation != rfq_doc.name]
		missing = []
		for line in priced:
			row = current_rows.get(line.name)
			if row:
				row.update(line_values(line))
				kept.append(row)
			else:
				missing.append(line)
		sq.set("items", kept)
		for line in missing:
			append_line(sq, line)
		order = {row.name: row.idx for row in rfq_doc.items}
		sq.items.sort(key=lambda row: (row.request_for_quotation != rfq_doc.name, order.get(row.request_for_quotation_item, 0)))
		for idx, row in enumerate(sq.items, 1):
			row.idx = idx
	else:
		sq = frappe.new_doc(SQ)
		sq.update(
			{
				"supplier": supplier,
				"company": rfq_doc.company,
				"currency": _currency_of(supplier, rfq_doc.company),
				"ignore_pricing_rule": 1,
			}
		)
		for line in priced:
			append_line(sq, line)

	sq.valid_till = valid_till or None
	sq.terms = _notes_html(notes)
	sq.flags.ignore_permissions = True
	if not existing:
		sq.run_method("set_missing_values")
	sq.save()
	return {"name": sq.name, "created": not existing}


# ------------------------------------------------- quotations / orders / invoices


@frappe.whitelist()
def get_list(kind, search=None, status=None, start=0, page_length=20):
	if kind not in LISTS:
		frappe.throw(_("Unknown list."))
	suppliers = _my_suppliers()
	doctype, extra, docstatus = LISTS[kind]
	child = f"{doctype} Item"

	base = {"supplier": ["in", suppliers], "docstatus": docstatus}
	statuses = frappe.get_all(doctype, filters=base, pluck="status", distinct=True, order_by="status asc")
	filters = dict(base)
	if status:
		filters["status"] = status

	search = (search or "").strip()
	if search:
		like = f"%{search}%"
		mine = frappe.get_all(doctype, filters=base, pluck="name")
		names = {name for name in mine if search.lower() in name.lower()}
		if mine:
			for field in ("item_name", "item_code"):
				names |= set(
					frappe.get_all(
						child,
						filters={field: ["like", like], "parenttype": doctype, "parent": ["in", mine]},
						pluck="parent",
						distinct=True,
					)
				)
		if not names:
			return {"rows": [], "has_more": False, "statuses": statuses}
		filters["name"] = ["in", list(names)]

	start, page_length = max(cint(start), 0), min(max(cint(page_length), 1), MAX_PAGE)
	rows = frappe.get_all(
		doctype,
		filters=filters,
		fields=["name", "status", "docstatus", "currency", "grand_total", "rounded_total", "disable_rounded_total", *extra],
		order_by="creation desc",
		start=start,
		page_length=page_length + 1,
	)
	has_more = len(rows) > page_length
	rows = rows[:page_length]
	preview = _items_preview(child, [row.name for row in rows])

	rfq_of = {}
	if doctype == SQ and rows:
		for row in frappe.get_all(
			"Supplier Quotation Item",
			filters={"parent": ["in", [row.name for row in rows]], "request_for_quotation": ["is", "set"]},
			fields=["parent", "request_for_quotation"],
			distinct=True,
		):
			rfq_of.setdefault(row.parent, row.request_for_quotation)

	result = []
	for row in rows:
		item = {
			"name": row.name,
			"status": row.status,
			"docstatus": row.docstatus,
			"currency": row.currency,
			"amount": _display_total(row),
			"items": preview.get(row.name, {"count": 0, "names": []}),
		}
		for field in extra:
			item[field] = _dt(row.get(field)) if field.endswith("date") or field == "valid_till" else row.get(field)
		if doctype == SQ:
			item["rfq"] = rfq_of.get(row.name)
		result.append(item)

	return {"rows": result, "has_more": has_more, "statuses": statuses}


@frappe.whitelist()
def get_quotation(name):
	doc = _get_visible(SQ, name, _my_suppliers())
	payload = _header_payload(doc)
	rfqs = sorted({row.request_for_quotation for row in doc.items if row.request_for_quotation})
	payload.update(
		{
			"transaction_date": _dt(doc.transaction_date),
			"valid_till": _dt(doc.valid_till),
			"items": _items_payload(doc, ("request_for_quotation", "lead_time_days")),
			"rfqs": [{"name": rfq, **_schedule_payload(bidding.get_schedule(rfq))} for rfq in rfqs],
			"now": _dt(now_datetime()),
		}
	)
	return payload


@frappe.whitelist()
def get_order(name):
	doc = _get_visible(PO, name, _my_suppliers())
	payload = _header_payload(doc)
	payload.update(
		{
			"transaction_date": _dt(doc.transaction_date),
			"schedule_date": _dt(doc.schedule_date),
			"per_received": flt(doc.per_received),
			"per_billed": flt(doc.per_billed),
			"items": _items_payload(doc, ("schedule_date", "received_qty", "billed_amt")),
			"shipping_address": sanitize_html(doc.shipping_address_display) if doc.get("shipping_address_display") else None,
		}
	)
	return payload


@frappe.whitelist()
def get_invoice(name):
	doc = _get_visible(PI, name, _my_suppliers())
	payload = _header_payload(doc)
	payload.update(
		{
			"posting_date": _dt(doc.posting_date),
			"due_date": _dt(doc.due_date),
			"bill_no": doc.get("bill_no"),
			"bill_date": _dt(doc.get("bill_date")),
			"outstanding_amount": flt(doc.outstanding_amount),
			"is_return": cint(doc.get("is_return")),
			"items": _items_payload(doc, ("purchase_order",)),
		}
	)
	return payload
