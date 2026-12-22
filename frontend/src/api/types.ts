/**
 * Names for the API types we use, all from the generated schema.d.ts.
 * Never write an API type by hand: change the backend, run `npm run gen:api`
 * (with the backend running), and the types follow.
 */
import type { components } from "./schema";

type Schemas = components["schemas"];

// Auth
export type User = Schemas["UserResponse"];
export type LoginInput = Schemas["LoginRequest"];
export type RegisterInput = Schemas["RegisterRequest"];
export type TokenResponse = Schemas["TokenResponse"];

// Roles and permissions: string unions, so a typo is a compile error.
export type Role = Schemas["Role"];
export type Permission = Schemas["Permission"];

// Properties
export type Property = Schemas["PropertyResponse"];
export type PropertyListItem = Schemas["PropertyListItem"];
export type PropertyCreate = Schemas["PropertyCreate"];
export type PropertySettingsUpdate = Schemas["PropertySettingsUpdate"];
/** GET /properties/{id}/me: your role here and what it allows. */
export type PropertyAccess = Schemas["PropertyAccessResponse"];

// Members
export type Member = Schemas["MemberResponse"];
export type MemberRoleUpdate = Schemas["MemberRoleUpdate"];

// Invitations
export type Invitation = Schemas["InvitationResponse"];
export type InvitationCreate = Schemas["InvitationCreate"];
/** The create response: the only one that contains the token. */
export type InvitationCreated = Schemas["InvitationCreatedResponse"];
export type InvitationPreview = Schemas["InvitationPreviewResponse"];
export type InvitationAccept = Schemas["InvitationAcceptResponse"];
