# Supplier portal (React, built with Doppio from ../../supplier).
# This page serves the built index.html for /supplier and every
# /supplier/<path> (see website_route_rules in hooks.py); the React router
# picks the screen. Data comes from oerp_portal.portal_api, which scopes every
# call to the logged-in user's supplier. Access rules: oerp_portal.portal_access.

import frappe
from frappe.utils import get_system_timezone

no_cache = 1

def get_context(context):
	context.no_cache = 1
	context.boot = get_boot()
	context.boot["csrf_token"] = frappe.sessions.get_csrf_token()
	context.title = context.boot["app_title"]
	return context


@frappe.whitelist(methods=["POST"], allow_guest=True)
def get_context_for_dev():
	if not frappe.conf.developer_mode:
		frappe.throw("This method is only meant for developer mode")
	return get_boot()


def get_boot():
	from oerp_portal.portal_access import brand_favicon, brand_logo
	from oerp_portal.portal_api import session_payload

	logo, favicon = brand_logo(), brand_favicon()
	boot = session_payload()
	boot.update(
		{
			"app_title": "Supplier Portal",
			"site_name": frappe.local.site,
			"system_timezone": get_system_timezone(),
			"read_only_mode": bool(frappe.flags.read_only),
			"logo": logo,
			"favicon": favicon,
		}
	)
	return boot
