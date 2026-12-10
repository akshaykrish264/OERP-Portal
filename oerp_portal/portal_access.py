"""Portal-only users.

A User with the custom "Portal User" check (custom_portal_user) and a linked
Supplier (custom_portal_supplier) is an external supplier who works only in
the website portal:

    * Only the Supplier role is added on save, and Purchase User is removed if
      anyone gives it (it would make them a Desk "System User" with access to
      every supplier's documents). With no Desk role they are Website Users;
      the portal API saves their quotations itself, after its own checks.
    * The user is added to the Supplier's Portal Users table (ERPNext v16
      portal access) and gets a User Permission on that Supplier, so any
      record carrying a supplier link is limited to their own.
    * Every request is checked (auth_hooks, i.e. after cookie *and* token
      auth): Desk routes redirect to the portal, website routes outside the
      portal are redirected, and the REST API is closed except for the
      methods the portal pages call. Extra methods can be allowed without a
      code change via site config key "portal_user_allowed_methods".

Unticking "Portal User" removes the Supplier role and the supplier links,
leaving a user with no roles: an administrator then assigns what the person
actually needs. That way an accidental untick never turns a supplier into an
unrestricted Purchase User.

Independently of the flag, any user with the Supplier role can only open an
RFQ on the portal (page, print, PDF) while its bid window is open - see
bidding.py.
"""

import json

import frappe
from frappe import _
from frappe.utils import flt, nowdate
from werkzeug.exceptions import HTTPException
from werkzeug.utils import redirect

from oerp_portal import bidding

# The React supplier portal (oerp_portal, built with Doppio). /rfq and
# /rfq/<name> (ERPNext's RFQ emails link there) redirect into it
# (hooks.py website_redirects); the other Jinja pages stay reachable.
PORTAL_HOME = "/supplier"
PORTAL_ROLES = ("Supplier",)
# never on a portal user: removed on save, with a message
BLOCKED_PORTAL_ROLES = ("Purchase User",)
PORTAL_DOCTYPES = {"Request for Quotation", "Supplier Quotation", "Purchase Order", "Purchase Invoice"}

# Website routes a portal user may open (the route itself or anything below it).
ALLOWED_ROUTES = (
	"/supplier",
	"/rfq",
	"/supplier-quotations",
	"/purchase-orders",
	"/purchase-invoices",
	"/printview",
	"/me",
	"/update-password",
	"/update-profile",  # "Edit Profile" on /me (own profile only)
	"/third_party_apps",  # "Apps" on /me: the user's own OAuth grants
	"/message",
	"/login",
	"/logout",  # Frappe's logout page; it posts to the "logout" method
	"/website_script.js",  # loaded by every website page
)
DESK_ROUTES = ("/app", "/desk")
PRIVATE_FILES = "/private/files/"

# Server methods the portal pages call. Everything else under /api is closed.
ALLOWED_METHODS = {
	"login",
	"logout",
	"web_logout",
	"frappe.auth.get_logged_user",
	"frappe.realtime.get_user_info",
	"frappe.translate.get_all_languages",
	"frappe.translate.load_all_translations",
	"frappe.website.doctype.web_page_view.web_page_view.make_view_log",
	"frappe.core.doctype.user.user.update_password",
	"frappe.core.doctype.user.user.test_password_strength",
	# Portal list paging, doctype checked below. Frappe 16.33's list.js still calls
	# the removed frappe.www.list.get; get_list_data is its current replacement.
	"frappe.www.list.get",
	"frappe.www.list.get_list_data",
	"frappe.utils.print_format.download_pdf",  # doctype + record checked below
	"erpnext.buying.doctype.request_for_quotation.request_for_quotation.create_supplier_quotation",
	"erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_invoice_from_portal",
}
# Every method of the React portal's API (each one scopes to the user's supplier itself).
ALLOWED_METHOD_PREFIXES = ("oerp_portal.portal_api.",)


class _PortalRedirect(HTTPException):
	"""Temporary (302) redirect raised from a hook; Frappe returns werkzeug
	HTTPExceptions as-is. Not 301/308: browsers would cache those."""

	code = 302

	def __init__(self, location):
		super().__init__()
		self.location = location

	def get_response(self, environ=None, scope=None):
		return redirect(self.location, 302)


# ---------------------------------------------------------------- User hooks


def user_before_validate(doc, method=None):
	was_portal = bool(doc.get_db_value("custom_portal_user")) if not doc.is_new() else False

	if doc.get("custom_portal_user"):
		if not doc.get("custom_portal_supplier"):
			frappe.throw(_("Select the Supplier this portal user belongs to."), title=_("Portal Supplier Missing"))
		blocked = [row.role for row in doc.get("roles") or [] if row.role in BLOCKED_PORTAL_ROLES]
		if blocked:
			doc.set("roles", [row for row in doc.get("roles") or [] if row.role not in BLOCKED_PORTAL_ROLES])
			frappe.msgprint(
				_("{0} removed: a Portal User cannot have it.").format(", ".join(sorted(set(blocked)))),
				title=_("Role Not Allowed"),
				indicator="orange",
			)
		current = {row.role for row in doc.get("roles") or []}
		for role in PORTAL_ROLES:
			if role not in current:
				doc.append("roles", {"role": role})
	elif was_portal:
		doc.set("roles", [row for row in doc.get("roles") or [] if row.role not in PORTAL_ROLES])


def user_on_update(doc, method=None):
	before = doc.get_doc_before_save()
	old = before.get("custom_portal_supplier") if before and before.get("custom_portal_user") else None
	new = doc.get("custom_portal_supplier") if doc.get("custom_portal_user") else None

	if old and old != new:
		_unlink_supplier(doc.name, old)
	if new:
		_link_supplier(doc.name, new)


def _link_supplier(user, supplier):
	supplier_doc = frappe.get_doc("Supplier", supplier)
	if not any(row.user == user for row in supplier_doc.get("portal_users") or []):
		supplier_doc.append("portal_users", {"user": user})
		supplier_doc.save(ignore_permissions=True)

	if not frappe.db.exists("User Permission", {"user": user, "allow": "Supplier", "for_value": supplier}):
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": user,
				"allow": "Supplier",
				"for_value": supplier,
				"apply_to_all_doctypes": 1,
				"is_default": 1,
			}
		).insert(ignore_permissions=True)


def _unlink_supplier(user, supplier):
	if frappe.db.exists("Supplier", supplier):
		supplier_doc = frappe.get_doc("Supplier", supplier)
		rows = [row for row in supplier_doc.get("portal_users") or [] if row.user != user]
		if len(rows) != len(supplier_doc.get("portal_users") or []):
			supplier_doc.set("portal_users", rows)
			supplier_doc.save(ignore_permissions=True)

	for name in frappe.get_all(
		"User Permission", {"user": user, "allow": "Supplier", "for_value": supplier}, pluck="name"
	):
		frappe.delete_doc("User Permission", name, ignore_permissions=True)


# ------------------------------------------------------------ request guard


def _user_suppliers(user):
	return frappe.get_all("Portal User", {"user": user, "parenttype": "Supplier"}, pluck="parent")


def _route_matches(path, routes):
	return any(path == route or path.startswith(route + "/") for route in routes)


def _forbid(message=None):
	raise frappe.PermissionError(message or _("This is not available on the supplier portal."))


def can_view_portal_record(doctype, name, user):
	"""Own-supplier check for a single portal record (plus the bid window for RFQs)."""
	if doctype not in PORTAL_DOCTYPES or not name or not frappe.db.exists(doctype, name):
		return False

	suppliers = set(_user_suppliers(user))
	if doctype == bidding.RFQ:
		invited = set(
			frappe.get_all("Request for Quotation Supplier", {"parent": name}, pluck="supplier")
		)
		return bool(suppliers & invited) and bidding.is_window_open(bidding.get_schedule(name))

	return frappe.db.get_value(doctype, name, "supplier") in suppliers


def _guard_rfq_window(path, form_dict):
	"""Supplier users (portal flag or not): RFQ page / print / PDF only inside the bid window."""
	name = None
	if path.startswith("/rfq/"):
		name = path[len("/rfq/") :].strip("/")
	elif form_dict.get("doctype") == bidding.RFQ:
		name = form_dict.get("name")
	if name and not bidding.is_window_open(bidding.get_schedule(name)):
		_forbid(_("Bidding for this Request for Quotation is not open."))


class _PortalResponse(HTTPException):
	"""Hand a ready response back from the auth hook (returned as-is by Frappe)."""

	def __init__(self, response):
		super().__init__()
		self.response = response

	def get_response(self, environ=None, scope=None):
		return self.response


def _portal_private_file(path, user):
	"""Attachment links on portal detail pages. Only files attached to a record
	the user can see on the portal (own supplier; RFQ: invited and window open).

	PO / SQ / PI attachments then go through Frappe's normal download, whose
	File permission check works for them. RFQ attachments are served here:
	Frappe's check refuses them, because the User Permission on Supplier is also
	applied to the RFQ's supplier rows and the other invited suppliers fail it.
	Same steps as frappe.utils.response.download_private_file, access log included."""
	from urllib.parse import unquote

	from frappe.core.doctype.access_log.access_log import make_access_log
	from frappe.utils.response import send_private_file

	path = unquote(path)
	attached = frappe.get_all(
		"File",
		filters={"file_url": path},
		fields=["name", "attached_to_doctype", "attached_to_name"],
	)
	visible = [
		row
		for row in attached
		if can_view_portal_record(row.attached_to_doctype, row.attached_to_name, user)
		# RFQ files only when the RFQ shares its attachments with suppliers (as its email does)
		and (
			row.attached_to_doctype != bidding.RFQ
			or frappe.db.get_value(bidding.RFQ, row.attached_to_name, "send_attached_files")
		)
	]
	if not visible:
		_forbid()

	rfq_file = next((row for row in visible if row.attached_to_doctype == bidding.RFQ), None)
	if rfq_file:
		make_access_log(doctype="File", document=rfq_file.name, file_type=path.rsplit(".", 1)[-1])
		raise _PortalResponse(send_private_file(path.split("/private", 1)[1]))


def _hide_desk_switch(request):
	"""Frappe's website JS shows "Switch To Desk" when cookie system_user=yes.
	Frappe re-queues "yes" on every request of a desk-role user (Purchase User
	is one), so override it on every portal-user request: drop the queued value
	when the browser already has "no", otherwise send "no"."""
	cookie_manager = getattr(frappe.local, "cookie_manager", None)
	if not cookie_manager:
		return
	if request.cookies.get("system_user") == "no":
		cookie_manager.cookies.pop("system_user", None)
	else:
		cookie_manager.set_cookie("system_user", "no")


THEME_APP = "oerp_theme"
THEME_FAVICON = "/assets/oerp_theme/images/OERP_THEME-Square.png"


def brand_logo():
	"""The company logo: the site theme's (oerp_theme) when installed. Frappe's
	get_app_logo() picks the first app_logo_url hook when more than two apps
	declare one, i.e. the Frappe Framework logo on this bench."""
	if THEME_APP in frappe.get_installed_apps():
		logos = frappe.get_hooks("app_logo_url", app_name=THEME_APP)
		if logos:
			return logos[-1]
	from frappe.core.doctype.navbar_settings.navbar_settings import get_app_logo

	return get_app_logo()


def brand_favicon():
	return frappe.get_website_settings("favicon") or THEME_FAVICON


def update_website_context(context):
	"""Runs after the page's get_context.

	* /login (the ERP sign-in page) shows the company logo; portal.css gives it
	  the simple centred card.
	* /me shows "Desktop" (Desk) to system users and "Portal" to portal users;
	  Frappe's own test only knows Website Users."""
	out = {}
	if context.get("path") == "login":
		out["logo"] = brand_logo()
	if bidding.is_portal_user():
		out["is_portal_user"] = True
	return out or None


def _prefix_allowed(method):
	"""A function directly in an allowed module (no deeper dotted path)."""
	return any(
		method.startswith(prefix) and method[len(prefix) :].isidentifier() for prefix in ALLOWED_METHOD_PREFIXES
	)


def validate_sq_supplier(doc, method=None):
	"""Supplier users quote only as their own supplier, only against submitted
	RFQs that supplier is invited to, and every line must be one of that RFQ's
	lines, unchanged except for the rate (the quantity is the RFQ's).

	ERPNext's portal endpoint create_supplier_quotation takes the supplier,
	company and every item field from the request and saves with
	ignore_permissions, so without this a supplier could quote in another
	supplier's name, swap or add items, or quote with no RFQ at all (which would
	skip the bid window and one-quotation-per-RFQ rules)."""
	user = frappe.session.user
	if not bidding.is_supplier_user(user):
		return

	def refuse(message):
		frappe.throw(message, frappe.PermissionError, title=_("Quotation Not Allowed"))

	if doc.supplier not in _user_suppliers(user):
		refuse(_("You can only quote as your own supplier."))

	rows = doc.get("items") or []
	if not rows:
		refuse(_("A quotation needs at least one line from the Request for Quotation."))

	seen = set()
	for row in rows:
		rfq, rfq_item = row.get("request_for_quotation"), row.get("request_for_quotation_item")
		if not rfq or not rfq_item:
			refuse(_("Row {0}: suppliers can only quote against a Request for Quotation.").format(row.idx))
		if rfq_item in seen:
			refuse(_("Row {0}: this request line is quoted twice.").format(row.idx))
		seen.add(rfq_item)

		rfq_values = frappe.db.get_value(bidding.RFQ, rfq, ["docstatus", "company"], as_dict=True)
		if not rfq_values or rfq_values.docstatus != 1 or not frappe.db.exists(
			"Request for Quotation Supplier", {"parent": rfq, "supplier": doc.supplier}
		):
			refuse(_("{0} is not invited to {1}.").format(doc.supplier, rfq))
		if doc.company != rfq_values.company:
			refuse(_("The quotation must be for {0}, the company that sent {1}.").format(rfq_values.company, rfq))

		line = frappe.db.get_value(
			"Request for Quotation Item",
			{"name": rfq_item, "parent": rfq},
			["item_code", "qty", "uom", "conversion_factor", "warehouse", "material_request", "material_request_item"],
			as_dict=True,
		)
		if not line:
			refuse(_("Row {0} does not belong to {1}.").format(row.idx, rfq))
		for field in ("item_code", "uom", "warehouse", "material_request", "material_request_item"):
			if (row.get(field) or None) != (line.get(field) or None):
				refuse(_("Row {0}: {1} must match the request.").format(row.idx, row.meta.get_label(field)))
		if abs((row.get("conversion_factor") or 1) - (line.conversion_factor or 1)) > 1e-9:
			refuse(_("Row {0}: the UOM conversion must match the request.").format(row.idx))
		if abs(flt(row.get("qty")) - flt(line.qty)) > 1e-9:
			refuse(
				_("Row {0}: the quantity is set by the request ({1} {2}) and cannot be changed.").format(
					row.idx, frappe.format(line.qty, {"fieldtype": "Float"}), line.uom
				)
			)


# Item fields that carry the buyer's price list or a pricing rule into a quotation.
def item_tax(item_code, company, tax_category=None, date=None):
	"""The Item Tax Template ERPNext applies to this item for the company (the
	Item's own Taxes table first, then its Item Groups, by ERPNext's rules), as
	{"template", "title", "rate", "accounts": {account: rate}}; None if the item
	has no tax. "rate" is the total of the template's rates (e.g. CGST 9 + SGST 9)."""
	from erpnext.stock.get_item_details import get_item_tax_map, get_item_tax_template

	ctx = frappe._dict(
		item_code=item_code, company=company, tax_category=tax_category or None, transaction_date=date or nowdate()
	)
	template = get_item_tax_template(ctx)
	if not template:
		return None
	accounts = get_item_tax_map(doc={"company": company}, tax_template=template, as_json=False)
	if not accounts:
		return None
	return {
		"template": template,
		"title": frappe.get_cached_value("Item Tax Template", template, "title") or template,
		"rate": flt(sum(flt(rate) for rate in accounts.values())),
		"accounts": accounts,
	}


def sq_supplier_taxes(doc, method=None):
	"""before_validate: a supplier user's quotation carries exactly the taxes of
	its items' Item Tax Templates (as ERPNext resolves them from the Item / Item
	Group, never from the request), one "On Net Total" row per tax account, and
	nothing else. An item without a template carries no tax, and a quotation with
	no such item has no tax rows at all."""
	if not bidding.is_supplier_user(frappe.session.user):
		return
	tax_category = doc.get("tax_category") or frappe.get_cached_value("Supplier", doc.supplier, "tax_category")
	accounts = {}
	for row in doc.get("items") or []:
		tax = item_tax(row.item_code, doc.company, tax_category, doc.get("transaction_date")) if row.item_code else None
		row.item_tax_template = tax["template"] if tax else None
		row.item_tax_rate = json.dumps(tax["accounts"] if tax else {})
		for account in (tax["accounts"] if tax else {}):
			accounts.setdefault(account, True)

	doc.taxes_and_charges = None
	doc.set("taxes", [])
	for account in accounts:
		doc.append(
			"taxes",
			{
				"category": "Total",
				"add_deduct_tax": "Add",
				"charge_type": "On Net Total",
				"account_head": account,
				# the rate per item comes from item_tax_rate; items without a template get 0
				"rate": 0,
				"description": account.rsplit(" - ", 1)[0],
				"set_by_item_tax_template": 1,
			},
		)


def sq_supplier_pricing(doc, method=None):
	"""before_validate: a supplier user's quotation holds only the supplier's own
	prices: the quoted rate (Price List Rate, "Supplier Quoted Rate"), margin and
	discount the supplier entered (see pricing.py). No buyer price list, so no
	Item Price is ever fetched into it, and no pricing rules (a rule's discount
	or margin would rewrite what the supplier entered)."""
	if not bidding.is_supplier_user(frappe.session.user):
		return
	doc.buying_price_list = None
	doc.ignore_pricing_rule = 1
	for row in doc.get("items") or []:
		if row.meta.has_field("pricing_rules"):
			row.pricing_rules = None


def _api_method(path, form_dict):
	if form_dict.get("cmd"):
		return form_dict.get("cmd")
	for prefix in ("/api/method/", "/api/v1/method/", "/api/v2/method/"):
		if path.startswith(prefix):
			return path[len(prefix) :].strip("/")
	return None


def enforce_portal_access():
	request = getattr(frappe.local, "request", None)
	user = frappe.session.user if getattr(frappe.local, "session", None) else "Guest"
	if not request or user in ("Guest", "Administrator"):
		return

	bidding.apply_patches()

	path = request.path.rstrip("/") or "/"
	form_dict = frappe.local.form_dict

	portal_user = bidding.is_portal_user(user)
	if portal_user:
		_hide_desk_switch(request)  # first: later checks may raise

	if bidding.is_supplier_user(user):
		_guard_rfq_window(path, form_dict)

	if not portal_user:
		return

	method = _api_method(path, form_dict)
	if method is not None:
		allowed = ALLOWED_METHODS | set(frappe.conf.get("portal_user_allowed_methods") or [])
		if method not in allowed and not _prefix_allowed(method):
			frappe.logger("oerp_portal.portal_access").info(f"blocked {user}: {method}")
			_forbid()
		if method in ("frappe.www.list.get", "frappe.www.list.get_list_data", "frappe.utils.print_format.download_pdf"):
			doctype = form_dict.get("doctype")
			if doctype not in PORTAL_DOCTYPES:
				_forbid()
			if method.endswith("download_pdf") and not can_view_portal_record(doctype, form_dict.get("name"), user):
				_forbid()
		return

	if path.startswith("/api/"):
		frappe.logger("oerp_portal.portal_access").info(f"blocked {user}: {path}")
		_forbid()

	if path == "/" or _route_matches(path, DESK_ROUTES):
		raise _PortalRedirect(PORTAL_HOME)

	if path.startswith("/printview"):
		if not can_view_portal_record(form_dict.get("doctype"), form_dict.get("name"), user):
			_forbid()
		return

	if request.path.startswith(PRIVATE_FILES):
		_portal_private_file(request.path, user)
		return

	if not _route_matches(path, ALLOWED_ROUTES):
		if request.method in ("GET", "HEAD"):
			raise _PortalRedirect(PORTAL_HOME)
		_forbid()
