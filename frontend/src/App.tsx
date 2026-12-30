import { Navigate, Route, Routes } from "react-router";

import { AppLayout } from "./components/AppLayout";
import { NotFoundPage } from "./components/NotFoundPage";
import { GuestOnly } from "./features/auth/GuestOnly";
import { LoginPage } from "./features/auth/LoginPage";
import { RegisterPage } from "./features/auth/RegisterPage";
import { RequireAuth } from "./features/auth/RequireAuth";
import { BookingDetailPage } from "./features/bookings/BookingDetailPage";
import { BookingsPage } from "./features/bookings/BookingsPage";
import { NewBookingPage } from "./features/bookings/NewBookingPage";
import { CabinsPage } from "./features/cabins/CabinsPage";
import { CheckInPage } from "./features/checkin/CheckInPage";
import { DemoBanner } from "./features/demo/DemoBanner";
import { GuestDetailPage } from "./features/guests/GuestDetailPage";
import { GuestsPage } from "./features/guests/GuestsPage";
import { AcceptInvitePage } from "./features/invitations/AcceptInvitePage";
import { PropertiesPage } from "./features/properties/PropertiesPage";
import { PropertyLayout } from "./features/properties/PropertyLayout";
import { SettingsPage } from "./features/settings/SettingsPage";
import { TeamPage } from "./features/team/TeamPage";
import { TodayPage } from "./features/today/TodayPage";

/** The routes only: main.tsx adds the browser router and providers, tests a memory router. */
function App() {
  return (
    <>
      <DemoBanner />
      <Routes>
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route index element={<Navigate to="/properties" replace />} />
            <Route path="properties" element={<PropertiesPage />} />
            <Route path="p/:pid" element={<PropertyLayout />}>
              <Route index element={<TodayPage />} />
              <Route path="cabins" element={<CabinsPage />} />
              <Route path="guests" element={<GuestsPage />} />
              <Route path="guests/:guestId" element={<GuestDetailPage />} />
              <Route path="bookings" element={<BookingsPage />} />
              <Route path="bookings/new" element={<NewBookingPage />} />
              <Route path="bookings/:bookingId" element={<BookingDetailPage />} />
              <Route path="checkin/:bookingId" element={<CheckInPage />} />
              <Route path="members" element={<TeamPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
            {/* Behind RequireAuth: a logged-out invitee goes to /login and comes
              back here, hash (the token) included. */}
            <Route path="invite" element={<AcceptInvitePage />} />
          </Route>
        </Route>
        <Route element={<GuestOnly />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}

export default App;
