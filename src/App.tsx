import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { PublicLayout } from "./components/PublicLayout";
import { PublicOnlyRoute } from "./components/PublicOnlyRoute";
import { Toaster } from "./components/ui/sonner";
import { ThemeProvider } from "./contexts/ThemeContext";
import { LandingPage, LoginPage, SignupPage } from "./pages";
import IDEPage from "./pages/IDEPage";
import { PricingPage } from "./pages/PricingPage";
import SwarmPage from "./pages/SwarmPage";

function PricingPageWrapper() {
  const navigate = useNavigate();
  return <PricingPage onBack={() => navigate("/ide")} />;
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark" switchable>
        <Toaster />
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="/" element={<LandingPage />} />
            <Route element={<PublicOnlyRoute />}>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
            </Route>
          </Route>

          <Route path="/pricing" element={<PricingPageWrapper />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/ide" element={<IDEPage />} />
            <Route path="/swarm" element={<SwarmPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
