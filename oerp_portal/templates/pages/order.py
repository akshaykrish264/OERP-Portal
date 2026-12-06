# oerp_portal: the page template in this folder shadows ERPNext's
# templates/pages/order.html. Frappe then looks for the page's Python module
# in THIS app, so re-export ERPNext's context builder unchanged.
# All permission checks, pay button and print-format logic stay ERPNext's.

from erpnext.templates.pages.order import get_context  # noqa: F401
