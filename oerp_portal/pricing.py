"""Supplier Quotation pricing: the supplier's quoted rate, margin and discount.

The supplier's quoted unit price is stored in Price List Rate, labelled
"Supplier Quoted Rate" on Supplier Quotation Item (Property Setter fixture).
It is never taken from an Item Price: supplier quotations carry no buying
price list (portal_access.sq_supplier_pricing). Margin and discount apply on
the quoted rate the way ERPNext applies them on a Purchase Order line:

    rate with margin = quoted rate + margin   (a % of the quoted rate, or an amount)
    net rate (Rate)  = rate with margin - discount   (a % of the rate with margin, or an amount)

ERPNext runs the margin step only for order / invoice / receipt / quotation
lines (taxes_and_totals.calculate_item_values), not for Supplier Quotation
Item: there Rate ignored the margin, and Discount Amount came out as minus the
margin. sq_apply_margin and sq_fix_discount_amount apply the same rule to
Supplier Quotation, for portal and Desk edits alike.
"""

import frappe
from frappe import _
from frappe.utils import flt, fmt_money

MARGIN_TYPES = ("Percentage", "Amount")
DISCOUNT_TYPES = ("percent", "amount")


def _margin_value(quoted, margin_type, margin):
	if margin_type == "Percentage":
		return quoted * margin / 100
	if margin_type == "Amount":
		return margin
	return 0.0


def _has_margin(row):
	return row.get("margin_type") in MARGIN_TYPES and flt(row.get("margin_rate_or_amount")) != 0


def quoted_line(quoted, discount_type="percent", discount=0, margin_type=None, margin=0, precision=2, label=""):
	"""ERPNext field values for one line the supplier quoted, after validating
	the input. discount_type: "percent" (Discount %) or "amount" (per unit);
	margin_type: "Percentage", "Amount" or empty. Throws on invalid input."""
	quoted, discount, margin = flt(quoted), flt(discount), flt(margin)
	if margin_type not in MARGIN_TYPES or not margin:
		margin_type, margin = None, 0.0
	if discount_type not in DISCOUNT_TYPES:
		discount_type = "percent"

	def fail(message):
		frappe.throw(f"{label}: {message}" if label else message, title=_("Check Your Rates"))

	if quoted <= 0:
		fail(_("enter a quoted rate above zero."))
	if margin < 0:
		fail(_("the margin cannot be negative."))
	if discount < 0:
		fail(_("the discount cannot be negative."))

	with_margin = quoted + _margin_value(quoted, margin_type, margin)
	if discount_type == "percent":
		if discount >= 100:
			fail(_("the discount must be less than 100%."))
		rate = flt(with_margin * (1 - discount / 100), precision)
		percent, amount = discount, flt(with_margin - rate, precision)
	else:
		if discount >= with_margin:
			fail(_("the discount must be less than the rate before discount ({0}).").format(fmt_money(with_margin, precision)))
		rate = flt(with_margin - discount, precision)
		percent, amount = 0.0, discount

	return {
		"price_list_rate": quoted,
		"margin_type": margin_type,
		"margin_rate_or_amount": margin,
		"rate_with_margin": flt(with_margin, precision) if margin_type else 0.0,
		"discount_percentage": percent,
		"discount_amount": amount,
		"rate": rate,
	}


def line_input(row):
	"""The supplier's input back from a saved line, to edit it in the portal.
	A line saved before quoted rates were stored (Price List Rate 0) shows its
	Rate as the quoted rate."""
	quoted = flt(row.get("price_list_rate")) or flt(row.get("rate"))
	percent, amount = flt(row.get("discount_percentage")), flt(row.get("discount_amount"))
	margin = _has_margin(row)
	return {
		"rate": quoted,
		"discount_type": "amount" if amount > 0 and not percent else "percent",
		"discount": amount if amount > 0 and not percent else percent,
		"margin_type": row.get("margin_type") if margin else "",
		"margin": flt(row.get("margin_rate_or_amount")) if margin else 0.0,
	}


def sq_apply_margin(doc, method=None):
	"""before_validate: Rate = quoted rate + margin - discount on every
	Supplier Quotation line with a margin (ERPNext's own calculation then keeps
	that Rate). Lines without a margin follow ERPNext unchanged."""
	conversion = flt(doc.get("conversion_rate")) or 1
	for row in doc.get("items") or []:
		quoted = flt(row.get("price_list_rate"))
		if quoted <= 0 or not _has_margin(row):
			if row.get("rate_with_margin"):
				row.rate_with_margin = 0
				row.base_rate_with_margin = 0
			continue
		precision = row.precision("rate")
		with_margin = quoted + _margin_value(quoted, row.margin_type, flt(row.margin_rate_or_amount))
		percent, amount = flt(row.get("discount_percentage")), flt(row.get("discount_amount"))
		if amount > 0 and not percent:
			rate = flt(with_margin - amount, precision)
		else:
			rate = flt(with_margin * (1 - percent / 100), precision)
			row.discount_amount = flt(with_margin - rate, row.precision("discount_amount"))
		row.rate_with_margin = flt(with_margin, row.precision("rate_with_margin"))
		row.base_rate_with_margin = flt(with_margin * conversion, row.precision("base_rate_with_margin"))
		row.rate = rate


def sq_fix_discount_amount(doc, method=None):
	"""validate (after ERPNext's totals): on a line with a margin and no
	discount, ERPNext sets Discount Amount = quoted rate - Rate, i.e. minus the
	margin. There is no discount, so it is 0."""
	for row in doc.get("items") or []:
		if _has_margin(row) and not flt(row.get("discount_percentage")) and flt(row.get("discount_amount")) < 0:
			row.discount_amount = 0
