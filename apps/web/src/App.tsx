import { Link, Navigate, Route, Routes } from 'react-router';
import { HealthPage } from './health/HealthPage.tsx';
import { NewOrderPage } from './orders/NewOrderPage.tsx';
import { OrderPage } from './orders/OrderPage.tsx';
import { OrdersPage } from './orders/OrdersPage.tsx';
import { Layout } from './ui/Layout.tsx';
import { Notice } from './ui/Notice.tsx';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to="/pedidos" replace />} />
        <Route path="pedidos" element={<OrdersPage />} />
        <Route path="pedidos/nuevo" element={<NewOrderPage />} />
        <Route path="pedidos/:id/editar" element={<OrderPage />} />
        <Route path="estado" element={<HealthPage />} />
        <Route
          path="*"
          element={
            <Notice
              icon="page"
              title="Esta página no existe"
              action={
                <Link to="/pedidos" className="button">
                  Ir a pedidos
                </Link>
              }
            >
              Revisa la dirección o vuelve al listado.
            </Notice>
          }
        />
      </Route>
    </Routes>
  );
}
