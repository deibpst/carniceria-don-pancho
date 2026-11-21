import { Navigate, Route, Routes } from 'react-router'
import AppShell from './components/AppShell'
import EditOnly from './components/EditOnly'
import { useToken } from './auth/session'
import AccountPage from './pages/AccountPage'
import AnimalFormPage from './pages/AnimalFormPage'
import AnimalsPage from './pages/AnimalsPage'
import ArrivalPage from './pages/ArrivalPage'
import CustomerFormPage from './pages/CustomerFormPage'
import CustomersPage from './pages/CustomersPage'
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import OrderDetailPage from './pages/OrderDetailPage'
import OrderFormPage from './pages/OrderFormPage'
import OrdersPage from './pages/OrdersPage'
import ProductFormPage from './pages/ProductFormPage'
import ProductsPage from './pages/ProductsPage'
import StatementPage from './pages/StatementPage'
import StockAdjustPage from './pages/StockAdjustPage'

export default function App() {
  const authenticated = useToken() !== null
  return (
    <Routes>
      <Route path="/login" element={authenticated ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route element={<AppShell />}>
        <Route path="/" element={<HomePage />} />
        <Route path="ordenes" element={<OrdersPage />} />
        <Route path="ordenes/:id" element={<OrderDetailPage />} />
        <Route path="clientes" element={<CustomersPage />} />
        <Route path="clientes/:id/estado-de-cuenta" element={<StatementPage />} />
        <Route path="productos" element={<ProductsPage />} />
        <Route element={<EditOnly />}>
          <Route path="ordenes/nueva" element={<OrderFormPage />} />
          <Route path="ordenes/:id/editar" element={<OrderFormPage />} />
          <Route path="clientes/nuevo" element={<CustomerFormPage />} />
          <Route path="clientes/:id/editar" element={<CustomerFormPage />} />
          <Route path="productos/nuevo" element={<ProductFormPage />} />
          <Route path="productos/:id/editar" element={<ProductFormPage />} />
          <Route path="productos/:id/stock" element={<StockAdjustPage />} />
          <Route path="productos/llegada" element={<ArrivalPage />} />
          <Route path="animales" element={<AnimalsPage />} />
          <Route path="animales/nuevo" element={<AnimalFormPage />} />
          <Route path="animales/:id/editar" element={<AnimalFormPage />} />
          <Route path="cuenta" element={<AccountPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
