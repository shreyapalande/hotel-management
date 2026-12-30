import { Link, NavLink, Outlet, useNavigate, useParams } from "react-router";

import { ApiError } from "../../api/client";
import { useMyAccess, useProperties } from "../../api/properties";
import type { PropertyListItem } from "../../api/types";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { Loading } from "../../components/Loading";
import { PropertyContext } from "./propertyContext";

/** /p/:pid. Pages below it read the property and my access with usePropertyAccess(). */
export function PropertyLayout() {
  const { pid } = useParams();
  // "/p/abc" can't be a property: say so without asking the server.
  if (pid === undefined || !/^\d+$/.test(pid)) {
    return <PropertyNotFound />;
  }
  return <LoadedProperty propertyId={Number(pid)} />;
}

function LoadedProperty({ propertyId }: { propertyId: number }) {
  const access = useMyAccess(propertyId);
  // /me has no name; the (cached) list gives it and feeds the switcher.
  const properties = useProperties();

  if (access.isPending) {
    return <Loading label="Loading property…" />;
  }
  if (access.isError) {
    // Not a member and no such property give the same 404.
    if (access.error instanceof ApiError && access.error.status === 404) {
      return <PropertyNotFound />;
    }
    return <ErrorState error={access.error} onRetry={() => void access.refetch()} />;
  }

  const all = properties.data ?? [];
  const name = all.find((p) => p.id === propertyId)?.name;

  return (
    <PropertyContext value={{ ...access.data, propertyId }}>
      <main className="mx-auto max-w-5xl p-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold text-gray-900">{name ?? "Property"}</h1>
          <PropertySwitcher current={propertyId} properties={all} />
        </header>
        <nav aria-label="Property" className="mt-4 flex gap-4 border-b border-gray-200">
          <PropertyNavLink to={`/p/${propertyId}`} end>
            Today
          </PropertyNavLink>
          <PropertyNavLink to={`/p/${propertyId}/bookings`}>Bookings</PropertyNavLink>
          <PropertyNavLink to={`/p/${propertyId}/cabins`}>Cabins</PropertyNavLink>
          <PropertyNavLink to={`/p/${propertyId}/guests`}>Guests</PropertyNavLink>
          <PropertyNavLink to={`/p/${propertyId}/members`}>Team</PropertyNavLink>
          {access.data.permissions.includes("property.settings") && (
            <PropertyNavLink to={`/p/${propertyId}/settings`}>Settings</PropertyNavLink>
          )}
        </nav>
        {/* key: switching property starts the pages fresh, so a half-filled
            form or an open "Confirm remove" can't carry over to another property.
            Lists with keepPreviousData rely on it too: without the remount they
            would show the previous hotel's rows until the new ones arrive. */}
        <div className="mt-6">
          <Outlet key={propertyId} />
        </div>
      </main>
    </PropertyContext>
  );
}

function PropertySwitcher({
  current,
  properties,
}: {
  current: number;
  properties: PropertyListItem[];
}) {
  const navigate = useNavigate();
  if (properties.length < 2) {
    return null;
  }
  return (
    <select
      aria-label="Switch property"
      value={current}
      onChange={(event) => void navigate(`/p/${event.target.value}`)}
      className="rounded-md border border-gray-300 px-3 py-1.5 text-sm"
    >
      {properties.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

function PropertyNavLink({ to, end, children }: { to: string; end?: boolean; children: string }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `-mb-px border-b-2 px-1 pb-2 text-sm ${
          isActive
            ? "border-gray-900 font-medium text-gray-900"
            : "border-transparent text-gray-600 hover:text-gray-900"
        }`
      }
    >
      {children}
    </NavLink>
  );
}

function PropertyNotFound() {
  return (
    <main className="mx-auto max-w-5xl p-8">
      <EmptyState title="Property not found">
        <Link to="/properties" className="text-blue-700 underline">
          Back to your properties
        </Link>
      </EmptyState>
    </main>
  );
}
