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
import MarketplacePage from "./pages/marketplace-page";
import ListingDetailPage from "./pages/listing-detail-page";
import CreateListingPage from "./pages/create-listing-page";
import EditListingPage from "./pages/edit-listing-page";
import MyListingsPage from "./pages/my-listings-page";
import BookingsPage from "./pages/bookings-page";
import BookingDetailPage from "./pages/booking-detail-page";
import ProfilePage from "./pages/profile-page";
import LandingPage from "./pages/landing-page";

export default function App() {
    return (
        <BrowserRouter>
            <AuthProvider>
                <AuthBoundary>
                    <Routes>
                        <Route
                            path="/"
                            element={<LandingPage />}
                        />

                        <Route
                            path="/marketplace"
                            element={<MarketplacePage />}
                        />

                        <Route
                            path="/listings/:listingId"
                            element={<ListingDetailPage />}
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
                                <Route
                                    path="/listings/new"
                                    element={<CreateListingPage />}
                                />
                                <Route
                                    path="/listings/:listingId/edit"
                                    element={<EditListingPage />}
                                />
                                <Route
                                    path="/my-listings"
                                    element={<MyListingsPage />}
                                />
                                <Route
                                    path="/bookings"
                                    element={<BookingsPage />}
                                />
                                <Route
                                    path="/bookings/:bookingId"
                                    element={<BookingDetailPage />}
                                />
                                <Route
                                    path="/profile"
                                    element={<ProfilePage />}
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