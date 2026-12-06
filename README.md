# oerp_portal

Restyles the ERPNext v16 **website portal** (list + detail pages for Supplier Quotation,
Purchase Order, Purchase Invoice, Quotation, Sales Order, Sales Invoice, Delivery Note, RFQ).
Desk (`/app`) is not touched.

## Why Desk is safe
- CSS is added with `web_include_css` only. Desk loads `app_include_css`, which this app does not set.
- Templates override portal-only files (`templates/includes/...`, `templates/pages/order.html`). Desk never renders them.
- No doctype, field, custom script or database change. Uninstall = stock portal back.

## Install
```bash
cd ~/frappe-bench
# copy this folder to apps/oerp_portal (or bench get-app <git-url>)
bench pip install -e apps/oerp_portal   # only if not using get-app
echo "oerp_portal" >> sites/apps.txt    # only if not using get-app
bench --site <your-site> install-app oerp_portal
bench build --app oerp_portal
bench --site <your-site> clear-cache
bench --site <your-site> clear-website-cache
bench restart
```

## Files
| File | Overrides | Affects |
|---|---|---|
| `public/css/portal.css` | - | portal pages only |
| `templates/includes/transaction_row.html` | erpnext same path | rows of all transaction lists |
| `templates/includes/list/list.html` | frappe same path | adds header row only when the list uses `transaction_row.html` |
| `templates/pages/order.html` + `order.py` | erpnext same path | every transaction detail page |

## Upgrade note
These are copies of ERPNext/Frappe templates (version-16 branch, Dec 2026). After a major
ERPNext upgrade, diff them against the originals:
```bash
diff apps/erpnext/erpnext/templates/pages/order.html apps/oerp_portal/oerp_portal/templates/pages/order.html
diff apps/erpnext/erpnext/templates/includes/transaction_row.html apps/oerp_portal/oerp_portal/templates/includes/transaction_row.html
diff apps/frappe/frappe/templates/includes/list/list.html apps/oerp_portal/oerp_portal/templates/includes/list/list.html
```

## Rollback
```bash
bench --site <your-site> uninstall-app oerp_portal
```
