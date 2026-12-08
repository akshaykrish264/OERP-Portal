"""Sealed-bid schedule on Request for Quotation.

Three custom Datetime fields on Request for Quotation drive everything here:

    custom_bid_start    suppliers may bid from this moment
    custom_bid_end      ... up to this moment
    custom_bid_opening  procurement may see the Supplier Quotations from here

Rules enforced:

    * Schedule order: Bid Start < Bid End <= Bid Opening. All three are
      required to submit the RFQ and are read-only once it is submitted
      (the custom fields are not "Allow on Submit", and
      before_update_after_submit_rfq refuses a change with a clear message).
      To change the schedule, cancel and amend the RFQ.
    * Supplier portal: an RFQ is listed and openable only while
      Bid Start <= now <= Bid End (list query below; detail page, print and
      PDF are guarded in portal_access.py).
    * Bid window: a Supplier Quotation against such an RFQ can only be
      created inside the window (by anyone), and a supplier user cannot
      change one outside it. Server-side code may set
      doc.flags.ignore_bid_window (sample data, migrations); the client
      cannot.
    * Sealed bids: until Bid Opening, Supplier Quotations against the RFQ
      are hidden from internal users - list/report view, form, API, the
      ERPNext "Supplier Quotation Comparison" report - and no SQ Comparison
      can be made for the RFQ. Exempt: Administrator, portal users (who
      only ever see their own supplier's quotations), and the user who
      created that quotation (e.g. keyed in a paper bid). Linked-document
      counts on the RFQ / Supplier / Material Request "Connections" panel
      follow the same rule (get_open_count below).

RFQs with no schedule behave exactly as before.
"""

import importlib

import frappe
from frappe import _
from frappe.utils import format_datetime, get_datetime, now_datetime

BID_START = "custom_bid_start"
BID_END = "custom_bid_end"
BID_OPENING = "custom_bid_opening"

RFQ = "Request for Quotation"
SQ = "Supplier Quotation"


# ---------------------------------------------------------------- helpers


def _dt(value):
	return get_datetime(value) if value else None


def _bid_fields():
	return ((BID_START, _("Bid Start")), (BID_END, _("Bid End")), (BID_OPENING, _("Bid Opening")))


def get_schedule(rfq_name):
	values = frappe.db.get_value(RFQ, rfq_name, [BID_START, BID_END, BID_OPENING], as_dict=True) or {}
	return frappe._dict(
		start=_dt(values.get(BID_START)),
		end=_dt(values.get(BID_END)),
		opening=_dt(values.get(BID_OPENING)),
	)


def is_window_open(schedule, now=None):
	now = now or now_datetime()
	if schedule.start and now < schedule.start:
		return False
	if schedule.end and now > schedule.end:
		return False
	return True


def is_sealed(schedule, now=None):
	return bool(schedule.opening and (now or now_datetime()) < schedule.opening)


def is_portal_user(user=None):
	user = user or frappe.session.user
	if user in ("Guest", "Administrator"):
		return False
	return bool(frappe.get_cached_value("User", user, "custom_portal_user"))


def is_supplier_user(user=None):
	user = user or frappe.session.user
	return user not in ("Guest", "Administrator") and "Supplier" in frappe.get_roles(user)


def _sealed_exempt(user):
	return user == "Administrator" or is_portal_user(user)


def _fmt(value):
	return format_datetime(value) if value else _("not set")


# ---------------------------------------------------- Request for Quotation


def _check_order(doc):
	start, end, opening = _dt(doc.get(BID_START)), _dt(doc.get(BID_END)), _dt(doc.get(BID_OPENING))
	if start and end and end <= start:
		frappe.throw(_("Bid End must be after Bid Start."), title=_("Invalid Bid Schedule"))
	if end and opening and opening < end:
		frappe.throw(
			_("Bid Opening cannot be before Bid End: bids must stay sealed until bidding has closed."),
			title=_("Invalid Bid Schedule"),
		)
	if opening and not end:
		frappe.throw(_("Set Bid End before Bid Opening."), title=_("Invalid Bid Schedule"))


def validate_rfq(doc, method=None):
	_check_order(doc)


def before_submit_rfq(doc, method=None):
	missing = [label for fieldname, label in _bid_fields() if not doc.get(fieldname)]
	if missing:
		frappe.throw(
			_("Set the bid schedule before submitting: {0}.").format(", ".join(missing)),
			title=_("Bid Schedule Missing"),
		)
	_check_order(doc)


def before_update_after_submit_rfq(doc, method=None):
	"""The bid schedule is fixed once the RFQ is submitted: suppliers were given
	these dates, and moving them would close bidding early or open the sealed
	bids early (or late). Frappe's own allow_on_submit check is the backstop;
	this gives the user a clear message first."""
	before = doc.get_doc_before_save()
	if not before:
		return
	changed = [
		label
		for fieldname, label in _bid_fields()
		if _dt(doc.get(fieldname)) != _dt(before.get(fieldname))
	]
	if changed:
		frappe.throw(
			_("{0} cannot be changed after the Request for Quotation is submitted. To change the bid schedule, cancel and amend it.").format(
				", ".join(changed)
			),
			title=_("Bid Schedule Locked"),
		)


# ------------------------------------------------------- Supplier Quotation


def _rfqs_of(doc):
	return {row.request_for_quotation for row in doc.get("items") or [] if row.get("request_for_quotation")}


def validate_sq_bid_window(doc, method=None):
	if doc.flags.ignore_bid_window:
		return
	if not (doc.is_new() or is_supplier_user()):
		return

	now = now_datetime()
	for rfq in _rfqs_of(doc):
		schedule = get_schedule(rfq)
		if not is_window_open(schedule, now):
			state = _("has not opened yet") if schedule.start and now < schedule.start else _("is closed")
			frappe.throw(
				_("Bidding for {0} {1}. Quotations are accepted from {2} to {3}.").format(
					frappe.bold(rfq), state, _fmt(schedule.start), _fmt(schedule.end)
				),
				title=_("Outside Bid Window"),
			)


def lock_one_quotation_per_rfq(doc, method=None):
	"""One Supplier Quotation per RFQ and supplier, safe against two saves at once.

	oerp_custom (overrides/supplier_quotation.py) refuses a second quotation
	with a plain read, which two simultaneous saves can both pass. This repeats
	the check after locking the RFQ row (held until commit), so saves for one RFQ
	run one after the other and the second one sees the first."""
	if not doc.supplier:
		return
	for rfq in sorted(_rfqs_of(doc)):
		frappe.db.sql(f"SELECT name FROM `tab{RFQ}` WHERE name = %s FOR UPDATE", rfq)
		existing = frappe.db.sql(
			f"""
			SELECT sq.name
			FROM `tab{SQ}` sq
			INNER JOIN `tab{SQ} Item` sqi ON sqi.parent = sq.name
			WHERE sq.supplier = %(supplier)s
				AND sqi.request_for_quotation = %(rfq)s
				AND sq.name != %(name)s
				AND sq.docstatus != 2
			LIMIT 1
			FOR UPDATE
			""",
			{"supplier": doc.supplier, "rfq": rfq, "name": doc.name or ""},
		)
		if existing:
			frappe.throw(
				_("{0} already has a Supplier Quotation ({1}) against {2}. Amend or cancel that one instead of creating another.").format(
					frappe.bold(doc.supplier), frappe.bold(existing[0][0]), frappe.bold(rfq)
				),
				title=_("Duplicate Supplier Quotation"),
			)


def sealed_quotations(user=None):
	"""Names of Supplier Quotations the user may not see yet."""
	user = user or frappe.session.user
	if _sealed_exempt(user):
		return set()
	return set(
		frappe.db.sql_list(
			f"""
			select distinct sqi.parent
			from `tabSupplier Quotation Item` sqi
			join `tab{RFQ}` rfq on rfq.name = sqi.request_for_quotation
			join `tabSupplier Quotation` sq on sq.name = sqi.parent
			where rfq.{BID_OPENING} > %(now)s and sq.owner != %(user)s
			""",
			{"now": now_datetime(), "user": user},
		)
	)


def sq_permission_query(user=None, doctype=None):
	user = user or frappe.session.user
	if _sealed_exempt(user):
		return ""
	return f"""(`tabSupplier Quotation`.owner = {frappe.db.escape(user)} or not exists (
		select 1 from `tabSupplier Quotation Item` sqi
		join `tab{RFQ}` rfq on rfq.name = sqi.request_for_quotation
		where sqi.parent = `tabSupplier Quotation`.name
		and rfq.{BID_OPENING} > {frappe.db.escape(str(now_datetime()))}))"""


def sq_has_permission(doc, ptype=None, user=None, **kwargs):
	# Frappe treats any falsy return (None included) as a deny, so "no opinion"
	# must be True. A controller hook can only take access away, never grant it.
	user = user or frappe.session.user
	if _sealed_exempt(user) or doc.get("owner") == user or doc.is_new():
		return True
	now = now_datetime()
	for rfq in _rfqs_of(doc):
		if is_sealed(get_schedule(rfq), now):
			return False
	return True


# ------------------------------------------- Connections panel counts (desk)


@frappe.whitelist()
def get_open_count(doctype: str, name: str | int, items=None):
	"""frappe.desk.notifications.get_open_count, with the Supplier Quotation count
	taken under the user's permissions (hooks.py override_whitelisted_methods).

	Frappe counts linked documents with frappe.get_all, which skips the sealed-bid
	permission query, so the "Connections" panel of an RFQ, Supplier or Material
	Request would show how many sealed quotations exist before Bid Opening."""
	from frappe.desk import notifications

	out = notifications.get_open_count(doctype, name, items)
	if _sealed_exempt(frappe.session.user) or not isinstance(out.get("count"), dict):
		return out
	rows = [row for row in out["count"].get("external_links_found") or [] if row.get("doctype") == SQ]
	if not rows:
		return out

	links = frappe.get_meta(doctype).get_dashboard_data()
	fieldname = links.get("non_standard_fieldnames", {}).get(SQ, links.get("fieldname"))
	filters = {fieldname: name}
	if dynamic := notifications.get_dynamic_link_filters(SQ, links, fieldname):
		filters.update(dynamic)
	open_filters = notifications.get_filters_for(SQ)
	for row in rows:
		row["count"] = _permitted_count(filters)
		row["open_count"] = _permitted_count({**filters, **open_filters}) if open_filters else 0
	return out


def _permitted_count(filters):
	"""Same count as frappe.desk.notifications.get_doc_count, but with permissions."""
	try:
		return len(
			frappe.get_list(SQ, filters=filters, limit=100, distinct=True, ignore_ifnull=True, order_by=None)
		)
	except Exception as e:
		if frappe.db.is_statement_timeout(e):
			return "?"
		raise


# ---------------------------------------------------------- SQ Comparison


def validate_sq_comparison_opening(doc, method=None):
	rfq = doc.get("request_for_quotation")
	if not rfq:
		return
	schedule = get_schedule(rfq)
	if is_sealed(schedule):
		frappe.throw(
			_("Bids for {0} are sealed until {1}. The comparison can be made after bid opening.").format(
				frappe.bold(rfq), _fmt(schedule.opening)
			),
			title=_("Bids Sealed"),
		)


# --------------------------------------- portal RFQ list + report filtering
# ERPNext gives neither of these a hook, so the module functions are wrapped.
# apply_patches() is idempotent and runs from auth_hooks (every web request)
# and before_job (background jobs), before any of the wrapped code is used.


def rfq_transaction_list(parties_doctype, doctype, parties, limit_start, limit_page_length):
	"""Replacement for erpnext.controllers.website_list_for_contact.rfq_transaction_list:
	same result shape, but only RFQs whose bid window is open right now, all of
	the user's suppliers instead of only the first, and bound parameters."""
	from erpnext.controllers.website_list_for_contact import post_process

	if not parties:
		return []

	data = frappe.db.sql(
		f"""
		select rfq.name, min(rs.supplier) as supplier, rfq.creation
		from `tabRequest for Quotation Supplier` rs
		join `tab{RFQ}` rfq on rfq.name = rs.parent
		where rs.supplier in %(parties)s and rfq.docstatus = 1
			and (rfq.{BID_START} is null or rfq.{BID_START} <= %(now)s)
			and (rfq.{BID_END} is null or rfq.{BID_END} >= %(now)s)
		group by rfq.name, rfq.creation
		order by rfq.creation desc
		limit %(start)s, %(length)s
		""",
		{
			"parties": tuple(parties),
			"now": now_datetime(),
			"start": int(limit_start or 0),
			"length": int(limit_page_length or 20),
		},
		as_dict=True,
	)
	return post_process(doctype, data)


def _filtered_report_get_data(original):
	def get_data(filters):
		rows = original(filters)
		hidden = sealed_quotations()
		return [row for row in rows if row.get("parent") not in hidden] if hidden else rows

	get_data._oerp_sealed = True
	return get_data


def apply_patches(*args, **kwargs):
	try:
		wlc = importlib.import_module("erpnext.controllers.website_list_for_contact")
		if wlc.rfq_transaction_list is not rfq_transaction_list:
			wlc.rfq_transaction_list = rfq_transaction_list

		report = importlib.import_module(
			"erpnext.buying.report.supplier_quotation_comparison.supplier_quotation_comparison"
		)
		if not getattr(report.get_data, "_oerp_sealed", False):
			report.get_data = _filtered_report_get_data(report.get_data)
	except ImportError:
		pass
