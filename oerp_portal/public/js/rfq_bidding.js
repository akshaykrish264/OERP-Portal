// Request for Quotation: bid schedule banner (rules live server-side in
// oerp_portal/bidding.py).
//
// Datetimes are compared as "YYYY-MM-DD HH:mm:ss" strings in system time, the
// same format Frappe stores and frappe.datetime.now_datetime() returns.
//
// frm.set_intro() appends a new block every time it is called, and only a full
// form render clears them. Refresh runs again without a render (after save,
// submit, realtime "document updated" reloads), which stacked the same banner
// two or three times. So the banner carries a marker class and the previous one
// is removed before the new one is set. Everything stays inside the handler:
// doctype scripts from all apps share one scope, and Frappe can evaluate them
// more than once in a session.

frappe.ui.form.on('Request for Quotation', {
    refresh(frm) {
        const MARK = 'oerp-bid-status';

        const clear = () => {
            const $container = frm.layout && frm.layout.message;
            if (!$container) return;
            $container.find(`.${MARK}`).closest('.form-message').remove();
            if (!$container.children().length) $container.addClass('hidden');
        };
        const show = (message, color) => {
            clear();
            frm.set_intro(`<span class="${MARK}">${frappe.utils.escape_html(message)}</span>`, color);
        };

        const start = frm.doc.custom_bid_start;
        const end = frm.doc.custom_bid_end;
        const opening = frm.doc.custom_bid_opening;
        if (!start && !end && !opening) {
            if (frm.doc.docstatus === 0) {
                show(__('Set Bid Start, Bid End and Bid Opening before submitting.'), 'orange');
            } else {
                clear();
            }
            return;
        }

        const now = frappe.datetime.now_datetime();
        const fmt = (v) => frappe.datetime.str_to_user(v);
        const locked = frm.doc.docstatus === 1 ? ' ' + __('The bid schedule is locked.') : '';
        let message, color;
        if (start && now < start) {
            message = __('Bidding opens {0}. Suppliers cannot see this RFQ on the portal yet.', [fmt(start)]);
            color = 'blue';
        } else if (!end || now <= end) {
            message = end ? __('Bidding is open until {0}.', [fmt(end)]) : __('Bidding is open.');
            color = 'green';
        } else if (opening && now < opening) {
            message = __('Bidding closed {0}. Quotations stay sealed until {1}.', [fmt(end), fmt(opening)]);
            color = 'orange';
        } else {
            message = __('Bids opened {0}. Supplier quotations are visible.', [fmt(opening || end)]);
            color = 'blue';
        }
        show(message + locked, color);
    },
});
