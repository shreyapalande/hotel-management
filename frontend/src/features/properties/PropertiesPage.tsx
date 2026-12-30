import { Link } from "react-router";

import { useProperties } from "../../api/properties";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { pageTitleClass } from "../../components/headingStyles";
import { listLinkClass } from "../../components/linkStyles";
import { Loading } from "../../components/Loading";
import { useCurrentUser } from "../auth/authContext";
import { CreatePropertyForm } from "./CreatePropertyForm";
import { RoleBadge } from "./RoleBadge";

export function PropertiesPage() {
  const { is_demo } = useCurrentUser();
  return (
    <main className="mx-auto max-w-5xl p-8">
      <h1 className={pageTitleClass}>Your properties</h1>
      <PropertyList />
      {/* The backend refuses it too: 403 DEMO_NOT_ALLOWED. */}
      {!is_demo && (
        <section className="mt-10">
          <h2 className="mb-4 text-lg">Create a property</h2>
          <CreatePropertyForm />
        </section>
      )}
    </main>
  );
}

function PropertyList() {
  const { is_demo } = useCurrentUser();
  const properties = useProperties();

  if (properties.isPending) {
    return <Loading label="Loading your properties…" />;
  }
  if (properties.isError) {
    return <ErrorState error={properties.error} onRetry={() => void properties.refetch()} />;
  }
  if (properties.data.length === 0) {
    return (
      <EmptyState title="No properties yet">
        {is_demo ? (
          // Another visitor removed this user; every demo login puts them back.
          <p>Log out and choose the demo again to get back in.</p>
        ) : (
          <p>Create your first property below.</p>
        )}
      </EmptyState>
    );
  }
  return (
    <ul className="mt-6 divide-y divide-line rounded-md border border-line">
      {properties.data.map((property) => (
        <li key={property.id}>
          <Link
            to={`/p/${property.id}`}
            className="group flex items-center justify-between px-4 py-3 hover:bg-gray-50"
          >
            <span className={`${listLinkClass} group-hover:decoration-ember`}>{property.name}</span>
            <RoleBadge role={property.role} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
