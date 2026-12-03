import { PageHeader, Section, Empty } from "@/components/ui";
import { getCampaigns } from "@/server/queries";
import { composeData } from "@/server/queries/compose";
import { Composer } from "@/components/campaigns/composer";
import { CampaignTabs } from "@/components/campaigns/tabs";
import { EmailList } from "@/components/campaigns/email-list";

export const dynamic = "force-dynamic";

/**
 * Campaigns (redesigned 2026-11-20, owner-approved preview): the job here is writing one
 * email and choosing who gets it. The composer does that in four steps; below it, every
 * email batch as a card with where it is. Every draft goes to "Waiting for my OK".
 */


export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ new?: string; to?: string; audience?: string; resume?: string }> }) {
  const [{ new: startNew, to, audience, resume }, campaigns, data] = await Promise.all([searchParams, getCampaigns(), composeData()]);

  return (
    <>
      <PageHeader
        title="Campaigns"
        subtitle="Write one email, choose who gets it, and approve it. AI writes a personal draft for each person. Nothing goes out until you press send in Waiting for my OK."
      />
      <CampaignTabs active="write" />

      <div className="mb-8">
        <Composer key={to ?? audience ?? "none"} data={data} audience={audience} resume={resume === "1"} startOpen={startNew === "1" || !!audience || resume === "1" || campaigns.length === 0} to={to && data.people.some((p) => p.id === to) ? to : undefined} />
      </div>

      <Section title="Your emails">
        {campaigns.length === 0 ? (
          <Empty>No emails yet. Press New email to write the first one.</Empty>
        ) : (
          <EmailList rows={campaigns} />
        )}
      </Section>

    </>
  );
}
