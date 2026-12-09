"use client";

import { useEffect, useState } from "react";

type Tab = "message" | "meeting";
const PATH: Record<Tab, string> = { message: "/contact", meeting: "/contact/book-a-meeting" };

/**
 * The Contact Us page's two forms behind tabs: "Send a message" and "Book a free meeting".
 * Both forms are server-rendered as children; this only shows one. Each tab has its own
 * address (owner, 2026-12-09): switching tabs changes the URL without a reload, Back
 * returns to the other tab, and old links ending #meeting still open the meeting tab.
 */
export function ContactTabs({ message, meeting, initial = "message" }: { message: React.ReactNode; meeting: React.ReactNode; initial?: Tab }) {
  const [tab, setTab] = useState<Tab>(initial);

  useEffect(() => {
    const sync = () => {
      if (window.location.hash === "#meeting" || window.location.pathname.startsWith(PATH.meeting)) setTab("meeting");
      else if (window.location.pathname === PATH.message) setTab("message");
    };
    sync();
    // Arriving on the meeting address scrolls to the form, as #meeting used to.
    if (initial === "meeting" || window.location.hash === "#meeting") {
      const el = document.getElementById("meeting");
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 90 });
    }
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, [initial]);

  const pick = (t: Tab) => {
    setTab(t);
    if (window.location.pathname !== PATH[t]) window.history.pushState(null, "", PATH[t] + window.location.search);
    document.title = t === "meeting" ? "Book a free meeting with Esi Dor | Ozi Realty, Prospect Adelaide" : "Contact Ozi Realty, Prospect Adelaide";
  };

  return (
    <div id="meeting" className="ct-forms">
      <div className="ct-tabs" role="tablist" aria-label="Choose how to get in touch">
        <button type="button" role="tab" id="ct-t1" aria-controls="ct-p1" aria-selected={tab === "message"} onClick={() => pick("message")}>
          Send a message
        </button>
        <button type="button" role="tab" id="ct-t2" aria-controls="ct-p2" aria-selected={tab === "meeting"} onClick={() => pick("meeting")}>
          Book a free meeting
        </button>
      </div>
      <div className="ss-form" role="tabpanel" id="ct-p1" aria-labelledby="ct-t1" hidden={tab !== "message"}>
        {message}
      </div>
      <div className="ss-form" role="tabpanel" id="ct-p2" aria-labelledby="ct-t2" hidden={tab !== "meeting"}>
        {meeting}
      </div>
    </div>
  );
}
