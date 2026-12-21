import { Route, Routes } from "react-router";

import { NotFoundPage } from "./components/NotFoundPage";
import { GuestOnly } from "./features/auth/GuestOnly";
import { LoginPage } from "./features/auth/LoginPage";
import { RegisterPage } from "./features/auth/RegisterPage";
import { RequireAuth } from "./features/auth/RequireAuth";
import { HomePage } from "./features/home/HomePage";

/** The routes only: main.tsx adds the browser router and providers, tests a memory router. */
function App() {
  return (
    <Routes>
      <Route element={<RequireAuth />}>
        <Route index element={<HomePage />} />
      </Route>
      <Route element={<GuestOnly />}>
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export default App;
