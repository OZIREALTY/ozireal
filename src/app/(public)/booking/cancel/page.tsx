import type { Metadata } from "next";
import { publicBooking } from "@/server/public/booking";
import { CancelForm } from "@/components/public/booking/cancel-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Cancel your meeting", robots: { index: false, follow: false } };

export default async function CancelPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t = "" } = await searchParams;
  const b = await publicBooking(t).catch(() => null);
  return (
    <section className="sec">
      <div className="wrap" style={{ maxWidth: 560 }}>
        {!b ? (
          <>
            <h1>Link not found</h1>
            <p>This cancel link is not valid. Please phone the office on 1800 400 333.</p>
          </>
        ) : b.cancelled ? (
          <>
            <h1>Already cancelled</h1>
            <p>The meeting on {b.when} is cancelled.</p>
            <p><a className="btn" href="/contact/book-a-meeting">Book another time</a></p>
          </>
        ) : b.past ? (
          <>
            <h1>This meeting has passed</h1>
            <p>It was on {b.when}.</p>
          </>
        ) : (
          <CancelForm token={t} when={b.when} topic={b.topic} />
        )}
      </div>
    </section>
  );
}
