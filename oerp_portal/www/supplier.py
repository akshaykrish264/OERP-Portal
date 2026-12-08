# Supplier portal (React, built with Doppio from ../../supplier).
# This page serves the built index.html for /supplier and every
# /supplier/<path> (see website_route_rules in hooks.py); the React router
# picks the screen. Data comes from oerp_portal.portal_api, which scopes every
# call to the logged-in user's supplier. Access rules: oerp_portal.portal_access.

import frappe
from frappe.utils import get_system_timezone

no_cache = 1

THEME_APP = "oerp_theme"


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


def _brand():
	"""Logo and favicon of the site theme (oerp_theme when installed)."""
	logo = favicon = None
	if THEME_APP in frappe.get_installed_apps():
		logos = frappe.get_hooks("app_logo_url", app_name=THEME_APP)
		logo = logos[-1] if logos else None
	if not logo:
		from frappe.core.doctype.navbar_settings.navbar_settings import get_app_logo

		logo = get_app_logo()
	favicon = frappe.get_website_settings("favicon") or "/assets/oerp_theme/images/OERP_THEME-Square.png"
	return logo, favicon


def get_boot():
	from oerp_portal.portal_api import session_payload

	logo, favicon = _brand()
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
