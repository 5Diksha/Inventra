import React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { AppShell } from '@/components/layout/AppShell'
import { LoadingSkeleton } from '@/components/ui/States'

import { LoginPage } from '@/pages/LoginPage'
import { RegisterPage } from '@/pages/RegisterPage'
import { AdminDashboardPage } from '@/pages/AdminDashboardPage'
import { ShopkeeperDashboardPage } from '@/pages/ShopkeeperDashboardPage'
import { StoresPage } from '@/pages/StoresPage'
import { ProductsPage } from '@/pages/ProductsPage'
import { InventoryPage } from '@/pages/InventoryPage'
import { SuppliersPage } from '@/pages/SuppliersPage'
import { PurchaseOrdersPage } from '@/pages/PurchaseOrdersPage'
import { SalesPage } from '@/pages/SalesPage'
import { AlertsPage } from '@/pages/AlertsPage'
import { CsvImportPage } from '@/pages/CsvImportPage'
import { ReportsPage } from '@/pages/ReportsPage'
import { DemandForecastingPage } from '@/pages/DemandForecastingPage'
import { DqnOptimizationPage } from '@/pages/DqnOptimizationPage'
import { IntegratedOptimizationPage } from '@/pages/IntegratedOptimizationPage'
import { ResearchPerformancePage } from '@/pages/ResearchPerformancePage'
import { SettingsPage } from '@/pages/SettingsPage'

function ProtectedRoute({
  children,
  roles,
}: {
  children: React.ReactNode
  roles?: ('admin' | 'shopkeeper')[]
}) {
  const { user, loading } = useAuth()
  if (loading) {
    return (
      <div className="min-h-screen p-8 max-w-6xl mx-auto">
        <LoadingSkeleton rows={5} />
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.role)) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />
  }
  return <>{children}</>
}

function HomeRedirect() {
  const { user, loading } = useAuth()
  if (loading) return null
  if (!user) return <Navigate to="/login" replace />
  return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />

                <Route
                  path="/"
                  element={
                    <ProtectedRoute>
                      <AppShell />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<HomeRedirect />} />

                  {/* Admin Route */}
                  <Route
                    path="admin"
                    element={
                      <ProtectedRoute roles={['admin']}>
                        <AdminDashboardPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Shopkeeper Operational Routes */}
                  <Route
                    path="dashboard"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <ShopkeeperDashboardPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="stores"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <StoresPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="products"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <ProductsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="inventory"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <InventoryPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="suppliers"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <SuppliersPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="purchase-orders"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <PurchaseOrdersPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="sales"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <SalesPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="alerts"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <AlertsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="import"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <CsvImportPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="reports"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <ReportsPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* AI & Research Routes */}
                  <Route path="forecasting" element={<DemandForecastingPage />} />
                  <Route path="optimization/dqn" element={<DqnOptimizationPage />} />
                  <Route
                    path="optimization/integrated"
                    element={
                      <ProtectedRoute roles={['shopkeeper']}>
                        <IntegratedOptimizationPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="research" element={<ResearchPerformancePage />} />
                  <Route path="settings" element={<SettingsPage />} />
                </Route>

                <Route path="*" element={<HomeRedirect />} />
              </Routes>
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </MotionConfig>
  )
}
