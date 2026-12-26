import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch, jsonRequest, toQueryString } from "./client";
import { propertyKeys, propertyPath } from "./properties";
import type {
  AvailabilityItem,
  AvailabilityQuery,
  Booking,
  BookingCreate,
  BookingListQuery,
  BookingPage,
} from "./types";

export const bookingKeys = {
  /** Every booking query of a property: lists (a guest's too) and single bookings. */
  all: (propertyId: number) => [...propertyKeys.detail(propertyId), "bookings"] as const,
  list: (propertyId: number, params: BookingListQuery) =>
    [...bookingKeys.all(propertyId), "list", params] as const,
  detail: (propertyId: number, bookingId: number) =>
    [...bookingKeys.all(propertyId), "detail", bookingId] as const,
};

export const availabilityKeys = {
  all: (propertyId: number) => [...propertyKeys.detail(propertyId), "availability"] as const,
  query: (propertyId: number, query: AvailabilityQuery) =>
    [...availabilityKeys.all(propertyId), query] as const,
};

function bookingsPath(propertyId: number) {
  return `${propertyPath(propertyId)}/bookings` as const;
}

/**
 * One page of bookings. Filters: status, cabin_id, guest_id (a guest's
 * history), date_from / date_to (stays that touch the period).
 */
export function useBookings(propertyId: number, params: BookingListQuery) {
  return useQuery({
    queryKey: bookingKeys.list(propertyId, params),
    queryFn: () => apiFetch<BookingPage>(`${bookingsPath(propertyId)}${toQueryString(params)}`),
    placeholderData: keepPreviousData,
  });
}

export function useBooking(propertyId: number, bookingId: number) {
  return useQuery({
    queryKey: bookingKeys.detail(propertyId, bookingId),
    queryFn: () => apiFetch<Booking>(`${bookingsPath(propertyId)}/${bookingId}`),
  });
}

/**
 * Free cabins with finished prices. Pass null until the dates are complete:
 * nothing is requested then. No old answer: staleTime 0 alone would still
 * show the cached result at once while refetching. gcTime 0 starts the
 * cache's removal timer at 0 ms once no screen uses the query, so the next
 * visit to the cabin step loads fresh. (The docs describe gcTime as that
 * timer; they don't show 0 itself.)
 */
export function useAvailability(propertyId: number, query: AvailabilityQuery | null) {
  return useQuery({
    // The null key is never fetched (enabled: false); it only keeps the hook's shape.
    queryKey: query
      ? availabilityKeys.query(propertyId, query)
      : [...availabilityKeys.all(propertyId), null],
    queryFn: () =>
      apiFetch<AvailabilityItem[]>(
        `${propertyPath(propertyId)}/availability${toQueryString(query ?? {})}`,
      ),
    enabled: query !== null,
    staleTime: 0,
    gcTime: 0,
  });
}

/** A new or cancelled booking changes both the booking lists and what is free. */
function useInvalidateBookings(propertyId: number) {
  const queryClient = useQueryClient();
  // Returned, so the mutation waits: the data is fresh when the page moves on.
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: bookingKeys.all(propertyId) }),
      // Marked stale, not refetched: the Confirm step still shows its answer,
      // which would now leave out the cabin just booked and send the page back
      // ("isn't available") instead of to the booking. Every later visit
      // fetches anew anyway (staleTime 0, gcTime 0).
      queryClient.invalidateQueries({
        queryKey: availabilityKeys.all(propertyId),
        refetchType: "none",
      }),
    ]);
}

/** On 409 BOOKING_OVERLAP the cabin was just taken: show that, not a generic error. */
export function useCreateBooking(propertyId: number) {
  const invalidate = useInvalidateBookings(propertyId);
  return useMutation({
    mutationFn: (input: BookingCreate) =>
      apiFetch<Booking>(bookingsPath(propertyId), jsonRequest("POST", input)),
    onSuccess: invalidate,
  });
}

/** 409 INVALID_STATUS unless the booking is unconfirmed. */
export function useCancelBooking(propertyId: number) {
  const invalidate = useInvalidateBookings(propertyId);
  return useMutation({
    mutationFn: (bookingId: number) =>
      apiFetch<Booking>(`${bookingsPath(propertyId)}/${bookingId}/cancel`, { method: "POST" }),
    onSuccess: invalidate,
  });
}
