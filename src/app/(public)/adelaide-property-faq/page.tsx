import type { Metadata } from "next";
import { PageHero, CtaBand } from "@/components/public/page-shell";
import { Fixed } from "@/components/public/fixed";
import { KnowledgeBase } from "@/components/public/knowledge-base";
import { FAQS } from "@/components/public/faq-data";

/**
 * The property knowledge base (owner, 2026-12-04, approved preview). Questions grouped by
 * service, searchable and filterable by topic. Owner's rules: government sources only,
 * every answer cites its page, nothing guessed, and no prices or fees.
 *
 * FAQPage structured data is included so search engines read the questions as Q&A, even
 * though Google now shows FAQ rich results mainly for government and health sites.
 */

export const metadata: Metadata = {
  title: "Adelaide Property Questions Answered: Selling, Buying, Renting",
  description:
    "Plain answers about selling, buying, renting, property management, investing, foreign buyers and new homes in South Australia, each linked to the official government source.",
  alternates: { canonical: "/adelaide-property-faq" },
};

function faqJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

export default function Page() {
  return (
    <>
      <PageHero
        eyebrow="Property questions, answered"
        title="Adelaide property"
        titleEm="knowledge base"
        lede="Plain answers to the questions people ask about selling, buying, renting and investing in South Australia, each linked to the official government source."
        image="photo-1583847268964-b28dc8f51f92"
        imageAlt="Living room with a large window"
        facts={["Government sources", "South Australia", "General information only"]}
        className="phero--kb"
      />

      <Fixed id="questions">
        <section className="sec kb-after">
          <div className="wrap">
            <KnowledgeBase />
            <p className="faq-note">
              General information only, drawn from the government pages linked under each
              answer, and not legal, tax or financial advice. Laws change and your
              circumstances change what applies, so check the source and confirm anything
              that matters with a licensed conveyancer or a solicitor before relying on it.
            </p>
          </div>
        </section>
      </Fixed>

      <script
        type="application/ld+json"
        // Our own content, not user input.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd()) }}
      />

      <Fixed id="closing-cta">
        <CtaBand heading="Still have a" headingEm="question?" label="Book a free consultation" href="/contact/book-a-meeting" />
      </Fixed>
    </>
  );
}
