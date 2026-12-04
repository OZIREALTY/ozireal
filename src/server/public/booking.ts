import { systemTenantId } from "@/db";
import { bookingForToken } from "@/server/booking/book";

/**
 * The public cancel page's read (rule 8): only the time, topic, first name and state of
 * the one booking the private link points at. Nothing else about the person or the calendar.
 */
export async function publicBooking(token: string) {
  return bookingForToken(await systemTenantId(), token);
}
