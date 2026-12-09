import type { Metadata } from "next";
import { ContactPage } from "@/components/public/contact-page";

/** The meeting tab at its own address (owner, 2026-12-09), so it can be linked and shared. */
export const metadata: Metadata = {
  title: { absolute: "Book a free meeting with Esi Dor | Ozi Realty, Prospect Adelaide" },
  description:
    "Book a free one-on-one property consultation with Esi Dor, Principal of Ozi Realty: at the office in Prospect, at your property, by video or by phone.",
  alternates: { canonical: "/contact/book-a-meeting" },
};

export default function Page() {
  return <ContactPage tab="meeting" />;
}
