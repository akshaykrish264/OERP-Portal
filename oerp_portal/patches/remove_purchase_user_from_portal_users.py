import frappe

from oerp_portal.portal_access import BLOCKED_PORTAL_ROLES


def execute():
	"""Portal users no longer have Purchase User: re-saving them removes it
	(portal_access.user_before_validate), which also makes them Website Users."""
	for user in frappe.get_all("User", filters={"custom_portal_user": 1}, pluck="name"):
		doc = frappe.get_doc("User", user)
		if any(row.role in BLOCKED_PORTAL_ROLES for row in doc.roles):
			doc.flags.ignore_permissions = True
			doc.save()
