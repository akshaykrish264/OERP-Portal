app_name = "oerp_portal"
app_title = "OERP Portal"
app_publisher = "Faircode Next"
app_description = "Website portal styling for ERPNext (portal pages only, Desk untouched)"
app_email = "dev@example.com"
app_license = "mit"

required_apps = ["erpnext"]

# ---------------------------------------------------------------------------
# PORTAL ONLY
# web_include_css is injected only into website / portal pages
# (frappe/templates/includes/head.html). Desk (/app) loads app_include_css,
# which this app does NOT set, so the ERP UI is never touched.
# ---------------------------------------------------------------------------
web_include_css = "/assets/oerp_portal/css/portal.css"

# Template overrides (no hook needed):
# Frappe resolves templates and /templates/pages from the most recently
# installed app first, so these files shadow the ERPNext / Frappe ones:
#   templates/includes/transaction_row.html   -> portal list rows
#   templates/includes/list/list.html         -> list wrapper + header row
#   templates/pages/order.html (+ order.py)   -> portal detail page
# Uninstalling this app restores the stock portal instantly.

website_route_rules = [{'from_route': '/supplier/<path:app_path>', 'to_route': 'supplier'},]

# RFQs are quoted in the React portal only. ERPNext's own /rfq pages (with
# quantity and rate inputs) and the /rfq/<name> links in its RFQ emails lead
# there. 302, not 301, so browsers do not cache it if this is ever removed.
website_redirects = [
	{"source": r"/rfq/(.+)", "target": r"/supplier/rfq/\1", "redirect_http_status": 302},
	{"source": "/rfq", "target": "/supplier/rfq", "redirect_http_status": 302},
]

# ---------------------------------------------------------------------------
# SUPPLIER PORTAL RULES AND SEALED BIDS
# ---------------------------------------------------------------------------
#   bidding.py        RFQ bid schedule (Bid Start / Bid End / Bid Opening),
#                     bid window, sealed Supplier Quotations
#   portal_access.py  portal-only users, supplier quotation rules
#   portal_api.py     JSON API for the React portal (/supplier)
#   pricing.py        quoted rate + margin - discount on Supplier Quotation lines

doc_events = {
	"Supplier Quotation": {
		"before_validate": [
			# supplier users: no buyer price list / pricing rules
			"oerp_portal.portal_access.sq_supplier_pricing",
			# supplier users: taxes only from the items' Item Tax Templates
			"oerp_portal.portal_access.sq_supplier_taxes",
			# everyone: Rate = Supplier Quoted Rate + margin - discount
			"oerp_portal.pricing.sq_apply_margin",
		],
		"validate": [
			# supplier users quote only as their own, invited supplier, RFQ qty
			"oerp_portal.portal_access.validate_sq_supplier",
			# one quotation per RFQ and supplier, safe against simultaneous saves
			"oerp_portal.bidding.lock_one_quotation_per_rfq",
			# quotations only inside the RFQ's bid window
			"oerp_portal.bidding.validate_sq_bid_window",
			# after ERPNext's totals: no negative Discount Amount on margin lines
			"oerp_portal.pricing.sq_fix_discount_amount",
		],
	},
	# bid schedule: required to submit, read only after submit
	"Request for Quotation": {
		"validate": "oerp_portal.bidding.validate_rfq",
		"before_submit": "oerp_portal.bidding.before_submit_rfq",
		"before_update_after_submit": "oerp_portal.bidding.before_update_after_submit_rfq",
	},
	"SQ Comparison": {
		"validate": "oerp_portal.bidding.validate_sq_comparison_opening",
	},
	# portal-only users
	"User": {
		"before_validate": "oerp_portal.portal_access.user_before_validate",
		"on_update": "oerp_portal.portal_access.user_on_update",
	},
}

# Sealed bids: Supplier Quotations stay hidden from internal users until the
# RFQ's Bid Opening (list, report view, form, API).
permission_query_conditions = {
	"Supplier Quotation": "oerp_portal.bidding.sq_permission_query",
}
has_permission = {
	"Supplier Quotation": "oerp_portal.bidding.sq_has_permission",
}

# Supplier Quotation counts on the Desk "Connections" panel, under the user's
# permissions, so sealed quotations are not counted.
override_whitelisted_methods = {
	"frappe.desk.notifications.get_open_count": "oerp_portal.bidding.get_open_count",
}

# Runs after cookie and token auth on every request: portal-only users are
# kept out of Desk and the general API; RFQ portal pages honour the bid
# window. Also installs the RFQ portal list / comparison report filters.
auth_hooks = ["oerp_portal.portal_access.enforce_portal_access"]
before_job = ["oerp_portal.bidding.apply_patches"]
# /me shows "Portal" instead of "Desktop" for portal users.
update_website_context = ["oerp_portal.portal_access.update_website_context"]

# Bid schedule banner on the RFQ form.
doctype_js = {
	"Request for Quotation": "public/js/rfq_bidding.js",
	# Desk: same quoted rate + margin - discount rule as pricing.py
	"Supplier Quotation": "public/js/supplier_quotation.js",
}

# Custom fields this app adds, exported with
#   bench --site <site> export-fixtures --app oerp_portal
# and recreated by `bench migrate` (fixtures/custom_field.json).
fixtures = [
	{
		"dt": "Custom Field",
		"filters": [
			[
				"name",
				"in",
				[
					# Request for Quotation: bid schedule (bidding.py)
					"Request for Quotation-custom_bidding_section",
					"Request for Quotation-custom_bid_start",
					"Request for Quotation-custom_bid_column_1",
					"Request for Quotation-custom_bid_end",
					"Request for Quotation-custom_bid_column_2",
					"Request for Quotation-custom_bid_opening",
					# User: portal-only users (portal_access.py)
					"User-custom_portal_user",
					"User-custom_portal_supplier",
				],
			]
		],
	},
	{
		"dt": "Property Setter",
		"filters": [
			[
				"name",
				"in",
				[
					# Supplier Quotation Item: Price List Rate holds the supplier's
					# quoted rate, shown in the items grid (pricing.py)
					"Supplier Quotation Item-price_list_rate-label",
					"Supplier Quotation Item-price_list_rate-in_list_view",
					"Supplier Quotation Item-price_list_rate-columns",
					"Supplier Quotation Item-base_price_list_rate-label",
					"Supplier Quotation Item-discount_percentage-label",
					"Supplier Quotation Item-rate-description",
				],
			]
		],
	},
]
