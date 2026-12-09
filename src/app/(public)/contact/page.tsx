import type { Metadata } from "next";
import { ContactPage } from "@/components/public/contact-page";

export const metadata: Metadata = {
  title: { absolute: "Contact Ozi Realty, Prospect Adelaide" },
  description:
    "Contact OziRealty in Prospect, Adelaide: call Esi Dor on 0422 271 293, send a message, or request a free one-on-one property consultation. 308 Prospect Rd, Prospect SA 5082.",
  alternates: { canonical: "/contact" },
};

export default function Page() {
  return <ContactPage tab="message" />;
}
