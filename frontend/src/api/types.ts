/**
 * Names for the API types we use, all from the generated schema.d.ts.
 * Never write an API type by hand: change the backend, run `npm run gen:api`
 * (with the backend running), and the types follow.
 */
import type { components, paths } from "./schema";

type Schemas = components["schemas"];

// Auth
export type User = Schemas["UserResponse"];
export type LoginInput = Schemas["LoginRequest"];
export type RegisterInput = Schemas["RegisterRequest"];
export type TokenResponse = Schemas["TokenResponse"];
export type DemoStatus = Schemas["DemoStatusResponse"];
export type DemoLoginInput = Schemas["DemoLoginRequest"];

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

// Cabins. Money (regular_price, discount) is a string such as "120.50":
// exact, unlike a JS number.
export type Cabin = Schemas["CabinResponse"];
export type CabinCreate = Schemas["CabinCreate"];
export type CabinUpdate = Schemas["CabinUpdate"];
export type CabinPage = Schemas["Page_CabinResponse_"];
/** The list's query parameters, as the backend declares them. */
export type CabinListQuery = NonNullable<
  paths["/api/v1/properties/{property_id}/cabins"]["get"]["parameters"]["query"]
>;

// Guests
export type Guest = Schemas["GuestResponse"];
export type GuestCreate = Schemas["GuestCreate"];
export type GuestUpdate = Schemas["GuestUpdate"];
export type GuestPage = Schemas["Page_GuestResponse_"];
export type GuestListQuery = NonNullable<
  paths["/api/v1/properties/{property_id}/guests"]["get"]["parameters"]["query"]
>;

// Bookings. check_in / check_out are plain "YYYY-MM-DD" strings: show them
// with formatDate, never through new Date() in the browser's timezone.
export type Booking = Schemas["BookingResponse"];
export type BookingCreate = Schemas["BookingCreate"];
export type BookingStatus = Schemas["BookingStatus"];
export type BookingPage = Schemas["Page_BookingResponse_"];
export type BookingListQuery = NonNullable<
  paths["/api/v1/properties/{property_id}/bookings"]["get"]["parameters"]["query"]
>;
/** What to charge at check-in, with and without adding breakfast. */
export type CheckInQuote = Schemas["CheckInQuote"];
export type CheckInInput = Schemas["CheckInRequest"];
/** The hotel's date, and who arrives, leaves and stays. Use its `date`, not the browser's. */
export type Today = Schemas["TodayResponse"];
/** A free cabin with the server's finished prices: never recalculate them. */
export type AvailabilityItem = Schemas["AvailabilityItem"];
export type AvailabilityQuery =
  paths["/api/v1/properties/{property_id}/availability"]["get"]["parameters"]["query"];
