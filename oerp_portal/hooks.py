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
