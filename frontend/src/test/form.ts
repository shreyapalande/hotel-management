import { screen } from "@testing-library/react";

/** The error message linked to a field with aria-describedby, or null. */
export function errorOf(label: string): string | null {
  const id = screen.getByLabelText(label).getAttribute("aria-describedby");
  return id === null ? null : (document.getElementById(id)?.textContent ?? null);
}
