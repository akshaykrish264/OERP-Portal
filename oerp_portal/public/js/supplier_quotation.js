// Supplier Quotation: the Desk form prices a line with the same rule as the
// server (oerp_portal/pricing.py):
//
//   rate with margin = Supplier Quoted Rate (Price List Rate) + margin
//   net rate (Rate)  = rate with margin - discount (% of it, or an amount)
//
// ERPNext's form script sends every change of Price List Rate, margin or
// discount through apply_pricing_rule_on_item(), which sets Rate with
// set_value. That fires ERPNext's generic Rate handler, and on a line whose
// Rate is above Price List Rate it rewrites the line as "margin Amount = Rate -
// Price List Rate, discount 0%" and leaves the old Discount Amount behind. The
// margin and discount typed in were lost, and the server then saved a Rate
// different from the one on screen. On this form apply_pricing_rule_on_item
// applies the rule above and sets Rate without firing that handler.
//
// Typing a Rate directly still goes through ERPNext's handler (a Rate above
// the quoted rate becomes an Amount margin, below it a discount); the stale
// Discount Amount it leaves on such a margin line is cleared.
//
// Everything stays inside the handlers: doctype scripts from all apps share one
// scope, and Frappe can evaluate them more than once in a session.

frappe.ui.form.on('Supplier Quotation', {
    setup(frm) {
        const cscript = frm.cscript;
        if (!cscript || cscript.__oerp_quoted_rate_rule) return;
        cscript.__oerp_quoted_rate_rule = true;

        cscript.apply_pricing_rule_on_item = function (item) {
            const quoted = flt(item.price_list_rate);
            // no quoted rate: Rate is whatever was typed in it
            if (quoted <= 0) return;

            const margin_value = flt(item.margin_rate_or_amount);
            const has_margin = ['Percentage', 'Amount'].includes(item.margin_type) && margin_value !== 0;
            const margin = !has_margin ? 0 : item.margin_type === 'Percentage' ? (quoted * margin_value) / 100 : margin_value;
            const with_margin = quoted + margin;

            const percent = flt(item.discount_percentage);
            const amount = flt(item.discount_amount);
            let rate;
            if (amount > 0 && !percent) {
                rate = flt(with_margin - amount, precision('rate', item));
            } else {
                rate = flt(with_margin * (1 - percent / 100), precision('rate', item));
                item.discount_amount = flt(with_margin - rate, precision('discount_amount', item));
            }

            item.rate_with_margin = has_margin ? flt(with_margin, precision('rate_with_margin', item)) : 0;
            item.base_rate_with_margin = flt(
                item.rate_with_margin * flt(this.frm.doc.conversion_rate),
                precision('base_rate_with_margin', item)
            );
            item.rate = rate;
            if (this.calculate_stock_uom_rate) this.calculate_stock_uom_rate(this.frm, item.doctype, item.name);
            this.frm.refresh_field('items');
        };
    },
});

frappe.ui.form.on('Supplier Quotation Item', {
    rate(frm, cdt, cdn) {
        // runs after ERPNext's own Rate handler in the same change
        setTimeout(() => {
            const row = locals[cdt] && locals[cdt][cdn];
            if (!row) return;
            const margin_from_rate = flt(row.rate_with_margin) && flt(row.rate) === flt(row.rate_with_margin);
            if (margin_from_rate && !flt(row.discount_percentage) && flt(row.discount_amount)) {
                row.discount_amount = 0;
                frm.refresh_field('items');
            }
        }, 0);
    },
});
