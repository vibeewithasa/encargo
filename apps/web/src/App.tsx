import { Route, Routes } from 'react-router';
import { HealthPage } from './health/HealthPage.tsx';
import { Layout } from './ui/Layout.tsx';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HealthPage />} />
        <Route path="estado" element={<HealthPage />} />
      </Route>
    </Routes>
  );
}
