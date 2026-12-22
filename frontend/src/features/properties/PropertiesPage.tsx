import { Link } from "react-router";

import { useProperties } from "../../api/properties";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { Loading } from "../../components/Loading";
import { CreatePropertyForm } from "./CreatePropertyForm";
import { RoleBadge } from "./RoleBadge";

export function PropertiesPage() {
  return (
    <main className="mx-auto max-w-5xl p-8">
      <h1 className="text-2xl font-semibold text-gray-900">Your properties</h1>
      <PropertyList />
      <section className="mt-10">
        <h2 className="mb-4 text-lg font-medium text-gray-900">Create a property</h2>
        <CreatePropertyForm />
      </section>
    </main>
  );
}

function PropertyList() {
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
        <p>Create your first property below.</p>
      </EmptyState>
    );
  }
  return (
    <ul className="mt-6 divide-y divide-gray-200 rounded-md border border-gray-200">
      {properties.data.map((property) => (
        <li key={property.id}>
          <Link
            to={`/p/${property.id}`}
            className="flex items-center justify-between px-4 py-3 hover:bg-gray-50"
          >
            <span className="font-medium text-gray-900">{property.name}</span>
            <RoleBadge role={property.role} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
