import { useId, type ComponentProps } from "react";

import { TextField } from "../../components/TextField";

// Suggestions only: the input accepts any text, and the backend decides.
// (Browsers' lists differ a little from the backend's, e.g. some omit "UTC".)
const TIMEZONES = Intl.supportedValuesOf("timeZone");

export function TimezoneField(props: Omit<ComponentProps<typeof TextField>, "label" | "list">) {
  const listId = useId();
  return (
    <>
      <TextField label="Timezone" list={listId} {...props} />
      <datalist id={listId}>
        {TIMEZONES.map((zone) => (
          <option key={zone} value={zone} />
        ))}
      </datalist>
    </>
  );
}
