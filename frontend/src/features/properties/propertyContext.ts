import { createContext, useContext } from "react";

import type { Permission, PropertyAccess } from "../../api/types";

/**
 * What every page inside /p/:pid can read: which property, and what I may do there.
 * /me doesn't return the property id, so the layout adds it.
 */
export type PropertyContextValue = PropertyAccess & { propertyId: number };

// The layout (step 8) renders <PropertyContext value={...}> only once /me has loaded.
export const PropertyContext = createContext<PropertyContextValue | null>(null);

/** The current property and my access to it. Only valid inside a property page. */
export function usePropertyAccess(): PropertyContextValue {
  const context = useContext(PropertyContext);
  if (context === null) {
    throw new Error("usePropertyAccess must be used inside a property page");
  }
  return context;
}

/** True if my role at this property has the permission. For hiding UI only; the API is the guard. */
export function usePermission(permission: Permission): boolean {
  return usePropertyAccess().permissions.includes(permission);
}
