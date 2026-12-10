import frappe


def execute():
	"""Supplier Quotation lines saved before the supplier's quoted rate was
	stored in Price List Rate ("Supplier Quoted Rate") had no discount and no
	margin, so their quoted rate is their Rate."""
	frappe.db.sql(
		"""
		update `tabSupplier Quotation Item`
		set price_list_rate = rate, base_price_list_rate = base_rate
		where ifnull(price_list_rate, 0) = 0 and rate > 0
			and ifnull(discount_percentage, 0) = 0 and ifnull(discount_amount, 0) = 0
			and ifnull(margin_rate_or_amount, 0) = 0
		"""
	)
