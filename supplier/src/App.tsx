import { FrappeProvider } from 'frappe-react-sdk'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Building2, SearchX } from 'lucide-react'
import { boot, isGuest, logoUrl } from '@/lib/boot'
import { logout } from '@/lib/api'
import Layout from '@/components/Layout'
import { ToastProvider } from '@/components/feedback'
import { Card, EmptyState } from '@/components/ui'
import Login from '@/pages/Login'
import Dashboard from '@/pages/Dashboard'
import RfqList from '@/pages/RfqList'
import RfqDetail from '@/pages/RfqDetail'
import QuoteEntry from '@/pages/QuoteEntry'
import DocList from '@/pages/DocList'
import { InvoicePage, OrderPage, QuotationPage } from '@/pages/DocDetail'
import Account from '@/pages/Account'

function RequireLogin() {
	const location = useLocation()
	const next = location.pathname + location.search
	return <Navigate to={`/login${next && next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} replace />
}

function NoSupplier() {
	return (
		<div className="flex min-h-screen items-center justify-center p-6">
			<div className="card w-full max-w-md p-8 text-center">
				<img src={logoUrl()} alt="" className="mx-auto mb-6 h-9 w-auto max-w-[220px] object-contain" />
				<div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-link">
					<Building2 className="h-6 w-6" />
				</div>
				<h1 className="text-lg font-semibold">This account is not linked to a supplier</h1>
				<p className="mt-2 text-sm text-muted">
					You are signed in as {boot.email || boot.user}. The supplier portal is only for supplier contacts. Staff can continue in the ERP.
				</p>
				<div className="mt-6 flex justify-center gap-2">
					<a className="btn btn-default" href="/desk">
						Go to ERP
					</a>
					<button className="btn btn-primary" onClick={() => logout()}>
						Log out
					</button>
				</div>
			</div>
		</div>
	)
}

function NotFound() {
	return (
		<Card>
			<EmptyState
				icon={<SearchX className="h-6 w-6" />}
				title="Page not found"
				text="The page you opened does not exist in the supplier portal."
				action={
					<Link to="/" className="btn btn-default">
						Go to dashboard
					</Link>
				}
			/>
		</Card>
	)
}

function PortalRoutes() {
	if (isGuest()) {
		return (
			<Routes>
				<Route path="/login" element={<Login />} />
				<Route path="*" element={<RequireLogin />} />
			</Routes>
		)
	}
	if (!boot.suppliers?.length) return <NoSupplier />
	return (
		<Routes>
			<Route path="/login" element={<Navigate to="/" replace />} />
			<Route element={<Layout />}>
				<Route index element={<Dashboard />} />
				<Route path="rfq" element={<RfqList />} />
				<Route path="rfq/:name" element={<RfqDetail />} />
				<Route path="rfq/:name/quote" element={<QuoteEntry />} />
				<Route path="quotations" element={<DocList key="quotations" kind="quotations" />} />
				<Route path="quotations/:name" element={<QuotationPage />} />
				<Route path="orders" element={<DocList key="orders" kind="orders" />} />
				<Route path="orders/:name" element={<OrderPage />} />
				<Route path="invoices" element={<DocList key="invoices" kind="invoices" />} />
				<Route path="invoices/:name" element={<InvoicePage />} />
				<Route path="account" element={<Account />} />
				<Route path="*" element={<NotFound />} />
			</Route>
		</Routes>
	)
}

export default function App() {
	return (
		<FrappeProvider enableSocket={false}>
			<ToastProvider>
				<BrowserRouter basename="/supplier">
					<PortalRoutes />
				</BrowserRouter>
			</ToastProvider>
		</FrappeProvider>
	)
}
