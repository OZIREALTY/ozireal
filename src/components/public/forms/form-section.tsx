import { EnquiryForm } from "./enquiry-form";
import { formForSlug } from "./definitions";
import { publicFormKey } from "@/server/public/forms";
import { AGENCY } from "../agency";
import { BookingWidget } from "../booking/booking-widget";

/**
 * The server half of an enquiry form.
 *
 * It exists so a page does not have to know how a form addresses the CRM. It resolves the
 * tenant's form key through the public projection layer and hands it to the client island
 * along with the definition, which keeps `src/app/(public)` free of any database import
 * and keeps `tests/public-boundary.test.ts` passing.
 *
 * Renders nothing when a slug has no form, so adding a page without one is not an error.
 */
export async function FormSection({
  slug,
  bare = false,
  phone = AGENCY.phone,
  phoneHref = AGENCY.phoneHref,
}: {
  slug: string;
  bare?: boolean;
  /** The number in the reassurance line; defaults to the office line. */
  phone?: string;
  phoneHref?: string;
}) {
  const definition = formForSlug(slug);
  if (!definition) return null;
  const formKey = await publicFormKey();

  // The meeting form is the live calendar booking everywhere (owner, 2026-12-05); the
  // request form underneath shows only while Google Calendar is not connected.
  if (slug === "book-online") {
    const booking = (
      <BookingWidget
        formKey={formKey}
        fallback={<EnquiryForm definition={definition} formKey={formKey} phone={phone} phoneHref={phoneHref} />}
      />
    );
    return bare ? booking : <section className="sec enq-sec" id="enquire"><div className="wrap">{booking}</div></section>;
  }

  // `bare`: just the form, for a section that supplies its own layout (the home page book).
  if (bare) {
    return (
      <EnquiryForm
        definition={definition}
        formKey={formKey}
        phone={phone}
        phoneHref={phoneHref}
      />
    );
  }

  return (
    <section className="sec enq-sec" id="enquire">
      <div className="wrap">
        <EnquiryForm
          definition={definition}
          formKey={formKey}
          phone={phone}
          phoneHref={phoneHref}
        />
      </div>
    </section>
  );
}
