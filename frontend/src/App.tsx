import {
    BrowserRouter,
    Navigate,
    Route,
    Routes,
} from "react-router-dom";

import {
    AuthProvider,
} from "./features/auth/auth-provider";

import {
    AuthBoundary,
    RequireGuest,
    RequireAuthentication,
    RequireOnboarding,
    RequireIncompleteOnboarding,
} from "./features/auth/auth-guards";

import LoginPage from "./pages/login-page";
import OnboardingPage from "./pages/onboarding-page";
import DashboardPage from "./pages/dashboard-page";

export default function App() {
    return (
        <BrowserRouter>
            <AuthProvider>
                <AuthBoundary>
                    <Routes>
                        <Route
                            path="/"
                            element={<Navigate to="/login" replace />}
                        />

                        <Route element={<RequireGuest />}>
                            <Route
                                path="/login"
                                element={<LoginPage />}
                            />
                        </Route>

                        <Route element={<RequireAuthentication />}>
                            <Route
                                element={<RequireIncompleteOnboarding />}
                            >
                                <Route
                                    path="/onboarding"
                                    element={<OnboardingPage />}
                                />
                            </Route>

                            <Route element={<RequireOnboarding />}>
                                <Route
                                    path="/dashboard"
                                    element={<DashboardPage />}
                                />
                            </Route>
                        </Route>

                        <Route
                            path="*"
                            element={<Navigate to="/" replace />}
                        />
                    </Routes>
                </AuthBoundary>
            </AuthProvider>
        </BrowserRouter>
    );
}