import { BookingWidget } from "./booking-widget";
import { publicFormKey } from "@/server/public/forms";

/** Server half of the booking widget: resolves the public form key (as FormSection does). */
export async function BookingSection({ fallback }: { fallback: React.ReactNode }) {
  const formKey = await publicFormKey();
  return <BookingWidget formKey={formKey} fallback={fallback} />;
}
