import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { RequireAdmin, RequireAuthentication } from "./auth/ProtectedRoute";
import {
  AuthenticatedLayout,
} from "./pages/AuthenticatedPages";
import { LoginPage } from "./pages/LoginPage";
import { AdminLoginPage } from "./pages/AdminLoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { EventsDashboard } from "./features/events/EventsDashboard";
import { MyBookingsPage } from "./features/bookings/MyBookingsPage";
import { AdminEventsPage } from "./features/admin/AdminEventsPage";

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route element={<RequireAuthentication />}>
          <Route element={<AuthenticatedLayout />}>
            <Route path="/events" element={<EventsDashboard />} />
            <Route path="/my-bookings" element={<MyBookingsPage />} />
            <Route element={<RequireAdmin />}>
              <Route path="/admin/*" element={<AdminEventsPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/events" replace />} />
      </Routes>
    </AuthProvider>
  );
}
