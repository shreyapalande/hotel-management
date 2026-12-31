import type { ReactNode } from "react";
import { Link, NavLink, Outlet, useNavigate, useParams } from "react-router";

import { ApiError } from "../../api/client";
import { useMyAccess, useProperties } from "../../api/properties";
import type { PropertyListItem } from "../../api/types";
import { onForestFocus } from "../../components/buttonStyles";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { HomeLink } from "../../components/HomeLink";
import {
  BookingsIcon,
  CabinsIcon,
  GuestsIcon,
  SettingsIcon,
  TeamIcon,
  TodayIcon,
} from "../../components/icons";
import { textLinkClass } from "../../components/linkStyles";
import { Loading } from "../../components/Loading";
import { LogoutButton } from "../../components/LogoutButton";
import { useCurrentUser } from "../auth/authContext";
import { PropertyContext } from "./propertyContext";

/** /p/:pid. Pages below it read the property and my access with usePropertyAccess(). */
export function PropertyLayout() {
  const { pid } = useParams();
  // "/p/abc" can't be a property: say so without asking the server.
  if (pid === undefined || !/^\d+$/.test(pid)) {
    return (
      <PropertyFrame>
        <PropertyNotFound />
      </PropertyFrame>
    );
  }
  return <LoadedProperty propertyId={Number(pid)} />;
}

function LoadedProperty({ propertyId }: { propertyId: number }) {
  const access = useMyAccess(propertyId);
  // /me has no name; the (cached) list gives it and feeds the switcher.
  const properties = useProperties();
  const all = properties.data ?? [];

  // One PropertyFrame for every state, so it stays in place while the hotel loads.
  return (
    <PropertyFrame
      hotel={access.isSuccess && <Hotel propertyId={propertyId} properties={all} />}
      nav={
        access.isSuccess && (
          <PropertyNav
            propertyId={propertyId}
            canSeeSettings={access.data.permissions.includes("property.settings")}
          />
        )
      }
    >
      {content()}
    </PropertyFrame>
  );

  function content() {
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
    return (
      <PropertyContext value={{ ...access.data, propertyId }}>
        {/* key: switching property starts the pages fresh, so a half-filled
            form or an open "Confirm remove" can't carry over to another property.
            Lists with keepPreviousData rely on it too: without the remount they
            would show the previous hotel's rows until the new ones arrive. */}
        <Outlet key={propertyId} />
      </PropertyContext>
    );
  }
}

type PropertyFrameProps = {
  /** The hotel's name and switcher, once loaded. */
  hotel?: ReactNode;
  /** The hotel's pages, once loaded. */
  nav?: ReactNode;
  children: ReactNode;
};

/**
 * From lg (1024px) a sidebar; below it a top bar, with the nav at the bottom of
 * the screen. Everything is rendered once and moved with CSS: a second copy
 * would be read out twice by screen readers.
 */
function PropertyFrame({ hotel, nav, children }: PropertyFrameProps) {
  const user = useCurrentUser();
  return (
    <div className="lg:flex lg:items-start">
      {/* No transform, filter, backdrop-filter or contain here: the nav inside is
          position: fixed, and would then be fixed to this header, not the screen. */}
      <header className="flex items-center gap-2 bg-forest px-4 py-1.5 text-white lg:sticky lg:top-(--banner-height) lg:h-[calc(100dvh-var(--banner-height))] lg:w-54 lg:shrink-0 lg:flex-col lg:items-stretch lg:gap-5 lg:overflow-y-auto lg:py-4">
        <HomeLink />
        {hotel}
        {nav}
        <div className="ml-auto flex shrink-0 flex-col gap-2 lg:mt-auto lg:ml-0">
          <span className="hidden text-sm break-words lg:block">{user.full_name}</span>
          <LogoutButton />
        </div>
      </header>
      {/* Margin, content, margin. A child with data-full-width spans all three, e.g. the
          picture on Today. minmax(0, ...): a wide table then scrolls inside
          TableScroll; without the 0 it would stretch the column and the page. */}
      <main className="grid min-w-0 grid-cols-[minmax(2rem,1fr)_minmax(0,1200px)_minmax(2rem,1fr)] pt-8 pb-[calc(var(--phone-nav-height)+2rem)] lg:flex-1 lg:pb-8 [&>:not([data-full-width])]:col-start-2">
        {children}
      </main>
    </div>
  );
}

function Hotel({ propertyId, properties }: { propertyId: number; properties: PropertyListItem[] }) {
  const name = properties.find((p) => p.id === propertyId)?.name;
  const canSwitch = properties.length >= 2;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2 lg:flex-none">
      {/* On phones the switcher already shows the name; screen readers keep the heading. */}
      <h1
        className={`font-sans text-base leading-5 font-semibold wrap-anywhere ${canSwitch ? "max-lg:sr-only" : "max-lg:line-clamp-2"}`}
      >
        {name ?? "Property"}
      </h1>
      {canSwitch && <PropertySwitcher current={propertyId} properties={properties} />}
    </div>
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
  return (
    <select
      aria-label="Switch property"
      value={current}
      onChange={(event) => void navigate(`/p/${event.target.value}`)}
      className={`min-h-11 w-full rounded-md border border-white/50 bg-forest-light px-1.5 text-sm text-white lg:px-2 ${onForestFocus}`}
    >
      {properties.map((p) => (
        <option key={p.id} value={p.id} className="bg-white text-ink">
          {p.name}
        </option>
      ))}
    </select>
  );
}

function PropertyNav({
  propertyId,
  canSeeSettings,
}: {
  propertyId: number;
  canSeeSettings: boolean;
}) {
  const home = `/p/${propertyId}`;
  return (
    <nav
      aria-label="Property"
      className="fixed inset-x-0 bottom-0 z-10 grid h-(--phone-nav-height) auto-cols-fr grid-flow-col border-t border-line bg-white lg:static lg:flex lg:h-auto lg:flex-col lg:gap-1 lg:border-t-0 lg:bg-transparent"
    >
      <PropertyNavLink to={home} end icon={<TodayIcon />}>
        Today
      </PropertyNavLink>
      <PropertyNavLink to={`${home}/bookings`} icon={<BookingsIcon />}>
        Bookings
      </PropertyNavLink>
      <PropertyNavLink to={`${home}/cabins`} icon={<CabinsIcon />}>
        Cabins
      </PropertyNavLink>
      <PropertyNavLink to={`${home}/guests`} icon={<GuestsIcon />}>
        Guests
      </PropertyNavLink>
      <PropertyNavLink to={`${home}/members`} icon={<TeamIcon />}>
        Team
      </PropertyNavLink>
      {canSeeSettings && (
        <PropertyNavLink to={`${home}/settings`} icon={<SettingsIcon />}>
          Settings
        </PropertyNavLink>
      )}
    </nav>
  );
}

type PropertyNavLinkProps = { to: string; end?: boolean; icon: ReactNode; children: string };

function PropertyNavLink({ to, end, icon, children }: PropertyNavLinkProps) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        // On phones the outline goes inside: the links touch each other and the screen's edge.
        `flex flex-col items-center justify-center gap-0.5 text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-forest lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-md lg:px-3 lg:text-sm lg:text-white lg:focus-visible:outline-white ${
          isActive
            ? "font-medium text-ember lg:bg-forest-light"
            : "text-muted hover:text-ink lg:hover:bg-forest-light/60 lg:hover:text-white"
        }`
      }
    >
      {icon}
      {children}
    </NavLink>
  );
}

function PropertyNotFound() {
  return (
    <EmptyState title="Property not found">
      <Link to="/properties" className={textLinkClass}>
        Back to your properties
      </Link>
    </EmptyState>
  );
}
