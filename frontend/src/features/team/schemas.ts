import { z } from "zod";

import { ROLES } from "../properties/roles";

// Quick feedback only: the backend checks the email and decides which roles
// you may grant (403 ROLE_NOT_ASSIGNABLE).
export const inviteSchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email address")),
  role: z.enum(ROLES),
});
