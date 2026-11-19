import { Navigate, Outlet } from 'react-router'
import { useCanEdit } from '../mode'

/** Rutas de edición: en Móvil (o sin modo) no existen; se vuelve al listado. */
export default function EditOnly() {
  return useCanEdit() ? <Outlet /> : <Navigate to="/ordenes" replace />
}
