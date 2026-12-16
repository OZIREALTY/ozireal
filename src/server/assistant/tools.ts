import { z } from "zod";
import type { ToolDefinition } from "@/server/ai/claude";
import {
  getHomeCounts,
  getContacts,
  getContact,
  getInteractionsFor,
  getProperties,
  getListings,
  getTasks,
  getMatchesForListing,
  getMatchesForProperty,
  getMatchesForContact,
} from "@/server/queries";
import { getSitePages, getWorkingPage, getWorkingTheme } from "@/server/queries/website";
import { servicePageBySlug } from "@/components/public/site-pages";
import { fixedSectionsFor } from "@/lib/fixed-sections";
import { FORMS } from "@/components/public/forms/definitions";
import {
  BlockInputSchema,
  GALLERY,
  HeroTextSchema,
  ServiceTextSchema,
  ThemeDocSchema,
  isBuiltinPath,
} from "@/lib/site-content";
import { CONTACT_ROLES as CONTACT_ROLES_ALL } from "@/lib/roles";

/**
 * The assistant's tools.
 *
 * Two kinds, and the difference is the product's rules made mechanical:
 *
 *   read  — answered on the spot. Reports, lists, look-ups. Nothing changes.
 *   write — NEVER executed by the model. The turn stops, the chat shows a card saying
 *           exactly what would happen, and only the person's "Do it" runs it — through
 *           the same Server Action the screen's own button calls, so every check,
 *           refusal and audit row applies unchanged (rules 1 and 5).
 *
 * There is no send tool. The furthest a message gets is a draft in Approvals.
 */

const ROLES = CONTACT_ROLES_ALL;
const PROPERTY_TYPES = ["house", "unit", "townhouse", "land", "acreage", "commercial"] as const;
const uuid = () => z.string().uuid();

type ToolSpec = {
  kind: "read" | "write";
  description: string;
  /** Always a z.object; typed loosely so `satisfies` does not fight Zod's generics. */
  schema: z.ZodTypeAny;
};

export const TOOLS = {
  /* ------------------------------------------------------------------ reads */
  read_web_page: {
    kind: "read",
    description:
      "Open a public web page the agent linked (a listing, a developer's project page, an agency site, an article) and read it: title, description, main photo URL, any schema.org listing data, and the page text. Use it whenever the agent pastes a link, then act on what it says exactly as for a pasted screenshot (e.g. add_property_with_listing). If the site refuses (big portals often do), say so and ask for a screenshot or the pasted text.",
    schema: z.object({ url: z.string().url().max(2000) }),
  },
  search_knowledge: {
    kind: "read",
    description:
      "Look up the owner's AI training (Settings → AI training): the agency knowledge that did not fit in your instructions, and the legal library (Acts, regulations, official guidance). Call it for ANY question about how the agency works and for ANY legal, tenancy, sale or compliance question, before saying anything is not covered. The library is in English: ALWAYS write `queries` in English, whatever language the user wrote in, and give 2-4 different phrasings with the legal terms an Act would use (e.g. for a Persian question about a tenant handing a lease to someone else: 'assignment of tenancy', 'sublet consent landlord', 'condition report new tenant', 'ingoing inspection report'). Both shelves are searched. Returns passages with the source title, and for legal ones the jurisdiction, instrument, section and version date. Answer in the user's language. Legal answers must cite 'jurisdiction, instrument, s. section', are research support to be verified with a licensee or solicitor, and are never a definitive ruling. If every phrasing returns nothing relevant, search the web instead (web_search) and answer from official sources.",
    schema: z.object({
      queries: z.array(z.string().trim().min(2).max(200)).min(1).max(4),
      jurisdiction: z.string().trim().max(40).optional(),
    }),
  },
  gmail_search: {
    kind: "read",
    description:
      "Search the agency's Gmail (admin mailbox: inbox, sent and archived, full history), read-only. `query` uses Gmail search syntax exactly as in the Gmail search box, e.g. 'from:sarah@x.com', 'subject:contract has:attachment', 'Norwood after:2026/03/01', 'filename:pdf from:conveyancer'. Returns newest first: id, threadId, date, from, to, subject and attachment list (part, filename). Use it whenever the owner asks about an email, a conversation history or a document someone sent. Only when asked: never browse the mailbox on your own initiative. Nothing found here is ever written to a contact without the owner confirming through a card.",
    schema: z.object({ query: z.string().trim().max(300), limit: z.number().int().min(1).max(30).optional() }),
  },
  gmail_read_message: {
    kind: "read",
    description: "Open one Gmail message by the id from gmail_search: sender, recipients, date, subject, the full text and its attachments.",
    schema: z.object({ id: z.string().regex(/^\d+$/) }),
  },
  gmail_read_thread: {
    kind: "read",
    description: "Read a whole Gmail conversation (up to 20 messages, oldest first) by the threadId from gmail_search. Use it for 'what's the history with X'.",
    schema: z.object({ threadId: z.string().regex(/^\d+$/) }),
  },
  gmail_read_attachment: {
    kind: "read",
    description: "Open one attachment (PDF, Word .docx or text) from a Gmail message and read its text. id is the message id, part the attachment's part from gmail_search or gmail_read_message. Images are not read.",
    schema: z.object({ id: z.string().regex(/^\d+$/), part: z.string().regex(/^[\d.]+$/) }),
  },
  get_overview: {
    kind: "read",
    description:
      "Headline numbers: contacts, follow-ups due, properties (listed / off market), open and overdue tasks, and items waiting in Approvals or the Confirm queue.",
    schema: z.object({}),
  },
  search_contacts: {
    kind: "read",
    description:
      "Find contacts. Filter by free text (name, email, phone, suburb), by role, or to those with a follow-up due. Returns up to `limit` rows with id, roles, intent and follow-up state.",
    schema: z.object({
      query: z.string().max(100).optional(),
      role: z.enum(ROLES).optional(),
      followupDue: z.boolean().optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }),
  },
  get_contact: {
    kind: "read",
    description:
      "One contact in full: details, roles, preferences, AI brief, recent interactions and open tasks.",
    schema: z.object({ contactId: uuid() }),
  },
  list_properties: {
    kind: "read",
    description:
      "Properties, optionally filtered. status 'listed' means a live or under-offer campaign; the others are the property's own status.",
    schema: z.object({
      status: z
        .enum(["all", "listed", "off_market", "prospect", "appraised", "sold", "archived"])
        .optional(),
      suburb: z.string().max(80).optional(),
    }),
  },
  get_property: {
    kind: "read",
    description: "One property with its owner and every listing (campaign) it has had.",
    schema: z.object({ propertyId: uuid() }),
  },
  list_listings: {
    kind: "read",
    description: "Sale and rental campaigns, optionally by status, with price wording, views and enquiries.",
    schema: z.object({
      status: z.enum(["draft", "live", "under_offer", "sold", "leased", "withdrawn"]).optional(),
    }),
  },
  list_tasks: {
    kind: "read",
    description: "Tasks. filter: open (default), overdue, done or all.",
    schema: z.object({ filter: z.enum(["open", "overdue", "done", "all"]).optional() }),
  },
  get_matches: {
    kind: "read",
    description:
      "Existing match results: contacts matched to a property (or to a listing's property), or properties matched to a contact, each with its one-line reason. Use run_matching first if none exist.",
    schema: z.object({
      propertyId: uuid().optional(),
      listingId: uuid().optional(),
      contactId: uuid().optional(),
    }),
  },

  /* ----------------------------------------------------------------- writes */
  create_contact: {
    kind: "write",
    description: "Add a person to the contact list. Duplicates by email or phone raise a merge review, never a merge.",
    schema: z.object({
      firstName: z.string().min(1).max(80),
      lastName: z.string().min(1).max(80),
      email: z.string().max(320).optional(),
      phone: z.string().max(30).optional(),
      suburb: z.string().max(80).optional(),
      roles: z.array(z.enum(ROLES)).min(1),
    }),
  },
  update_contact: {
    kind: "write",
    description: "Change a contact's details or roles. Only the fields given change.",
    schema: z.object({
      contactId: uuid(),
      firstName: z.string().min(1).max(80).optional(),
      lastName: z.string().min(1).max(80).optional(),
      email: z.string().max(320).optional(),
      phone: z.string().max(30).optional(),
      suburb: z.string().max(80).optional(),
      roles: z.array(z.enum(ROLES)).min(1).optional(),
    }),
  },
  set_preferences: {
    kind: "write",
    description:
      "Set what a contact is looking for: budget (priceMin/priceMax, or rentPwMax for renters), minimum beds/baths/parking, property types, areas (suburb names and/or 4-digit postcodes, e.g. 'Norwood', '5067', 'Salisbury 5108'), timeline, finance status, and soft requirements in their words. Only the fields given change; areas are added unless replaceAreas is true. Matching needs these: a contact with none cannot be matched.",
    schema: z.object({
      contactId: uuid(),
      priceMin: z.number().int().min(0).max(50_000_000).optional(),
      priceMax: z.number().int().min(0).max(50_000_000).optional(),
      rentPwMax: z.number().int().min(0).max(100_000).optional(),
      bedsMin: z.number().int().min(0).max(12).optional(),
      bathsMin: z.number().int().min(0).max(12).optional(),
      parkingMin: z.number().int().min(0).max(12).optional(),
      propertyTypes: z.array(z.enum(PROPERTY_TYPES)).max(6).optional(),
      areas: z.array(z.string().min(1).max(80)).max(40).optional(),
      replaceAreas: z.boolean().optional(),
      timeline: z.string().max(200).optional(),
      financeStatus: z.string().max(200).optional(),
      softRequirements: z.string().max(1000).optional(),
    }),
  },
  log_interaction: {
    kind: "write",
    description: "Record something that happened with a contact (a call, a meeting, an SMS conversation).",
    schema: z.object({
      contactId: uuid(),
      channel: z.enum(["phone", "sms", "manual", "social"]),
      direction: z.enum(["in", "out"]),
      subject: z.string().max(200).optional(),
      body: z.string().min(1).max(4000),
    }),
  },
  record_followup: {
    kind: "write",
    description: "Record the outcome of a follow-up and, optionally, when the next one is due.",
    schema: z.object({
      contactId: uuid(),
      outcome: z.string().min(3).max(500),
      channel: z.enum(["phone", "email", "sms", "manual", "social"]),
      nextDueInDays: z.number().int().min(0).max(365).optional(),
    }),
  },
  create_task: {
    kind: "write",
    description: "Create a task, optionally tied to a contact or listing and due in N days.",
    schema: z.object({
      title: z.string().min(3).max(200),
      contactId: uuid().optional(),
      listingId: uuid().optional(),
      dueInDays: z.number().int().min(0).max(365).optional(),
    }),
  },
  complete_task: {
    kind: "write",
    description: "Mark a task done.",
    schema: z.object({ taskId: uuid() }),
  },
  create_property: {
    kind: "write",
    description:
      "Add a property to stock. `suburb` is a suburb name, anywhere in Australia; always give its postcode, and a suburb not yet on the list is added. Status is prospect, appraised or off_market.",
    schema: z.object({
      unit: z.string().max(20).optional(),
      streetNumber: z.string().max(20).optional(),
      street: z.string().min(1).max(120),
      suburb: z.string().min(1).max(80),
      postcode: z.string().max(10).optional(),
      /** SA, NSW, VIC, QLD, WA, TAS, NT or ACT. Worked out from the postcode when left out. */
      state: z.string().max(3).optional(),
      propertyType: z.enum(PROPERTY_TYPES),
      status: z.enum(["prospect", "appraised", "off_market"]).optional(),
      beds: z.number().int().min(0).max(30).optional(),
      baths: z.number().int().min(0).max(30).optional(),
      parking: z.number().int().min(0).max(30).optional(),
      landAreaSqm: z.number().int().min(0).max(10_000_000).optional(),
      ownerContactId: uuid().optional(),
      internalNotes: z.string().max(2000).optional(),
    }),
  },
  add_property_with_listing: {
    kind: "write",
    description:
      "ONE card that adds a new property AND its DRAFT listing together, plus any people on it (owner, landlord, builder…). Use this whenever the agent shares a listing, a screenshot, a brochure or a pasted message describing a property for sale or rent: fill every field you can read, in a single call. Never published here. priceDisplay only when the wording is in the source verbatim. For a new-homes project use section new_homes with projectName.",
    schema: z.object({
      listingType: z.enum(["sale", "rent"]),
      section: z.enum(["advertised", "new_homes"]).default("advertised"),
      unit: z.string().max(20).optional(),
      streetNumber: z.string().max(20).optional(),
      street: z.string().max(120).optional(),
      suburb: z.string().min(1).max(80),
      postcode: z.string().max(10).optional(),
      /** SA, NSW, VIC, QLD, WA, TAS, NT or ACT. Worked out from the postcode when left out. */
      state: z.string().max(3).optional(),
      propertyType: z.enum(PROPERTY_TYPES),
      beds: z.number().int().min(0).max(30).optional(),
      baths: z.number().int().min(0).max(30).optional(),
      parking: z.number().int().min(0).max(30).optional(),
      landAreaSqm: z.number().int().min(0).max(10_000_000).optional(),
      floorAreaSqm: z.number().int().min(0).max(100_000).optional(),
      projectName: z.string().max(120).optional(),
      highlights: z.array(z.string().min(1).max(60)).max(4).optional(),
      priceDisplay: z.string().max(200).optional(),
      searchPriceMin: z.number().int().min(0).max(50_000_000).optional(),
      searchPriceMax: z.number().int().min(0).max(50_000_000).optional(),
      rentPw: z.number().int().min(0).max(100_000).optional(),
      publicHeadline: z.string().max(200).optional(),
      publicCopy: z.string().max(6000).optional(),
      people: z
        .array(
          z.object({
            role: z.enum(["owner", "landlord", "tenant", "interested_buyer", "builder_developer", "estate_agent", "other"]),
            contactId: uuid().optional(),
            firstName: z.string().max(100).optional(),
            lastName: z.string().max(100).optional(),
            phone: z.string().max(40).optional(),
            email: z.string().max(320).optional(),
          }),
        )
        .max(10)
        .optional(),
    }),
  },
  update_property: {
    kind: "write",
    description: "Change a property's details, owner or status. Only the fields given change.",
    schema: z.object({
      propertyId: uuid(),
      propertyType: z.enum(PROPERTY_TYPES).optional(),
      status: z.enum(["prospect", "appraised", "off_market", "archived"]).optional(),
      beds: z.number().int().min(0).max(30).optional(),
      baths: z.number().int().min(0).max(30).optional(),
      parking: z.number().int().min(0).max(30).optional(),
      landAreaSqm: z.number().int().min(0).max(10_000_000).optional(),
      ownerContactId: uuid().optional(),
      internalNotes: z.string().max(2000).optional(),
    }),
  },
  create_listing: {
    kind: "write",
    description:
      "Start a DRAFT sale or rental campaign for a property. priceDisplay is the exact public wording (e.g. 'Offers over $750,000') and must be the agent's words — ask for it rather than inventing one. Publishing is done by the agent on the listing screen, not here.",
    schema: z.object({
      propertyId: uuid(),
      listingType: z.enum(["sale", "rent"]),
      method: z.string().max(60).optional(),
      priceDisplay: z.string().max(200).optional(),
      searchPriceMin: z.number().int().min(0).max(50_000_000).optional(),
      searchPriceMax: z.number().int().min(0).max(50_000_000).optional(),
      rentPw: z.number().int().min(0).max(100_000).optional(),
      publicHeadline: z.string().max(200).optional(),
      publicCopy: z.string().max(6000).optional(),
    }),
  },
  update_listing: {
    kind: "write",
    description: "Change a listing's wording, headline, copy, method or price fields. Only the fields given change.",
    schema: z.object({
      listingId: uuid(),
      method: z.string().max(60).optional(),
      priceDisplay: z.string().max(200).optional(),
      searchPriceMin: z.number().int().min(0).max(50_000_000).optional(),
      searchPriceMax: z.number().int().min(0).max(50_000_000).optional(),
      rentPw: z.number().int().min(0).max(100_000).optional(),
      publicHeadline: z.string().max(200).optional(),
      publicCopy: z.string().max(6000).optional(),
    }),
  },
  run_matching: {
    kind: "write",
    description:
      "Run the matching engine for a PROPERTY (find buyers), a LISTING (the same, for its property) or a CONTACT (find properties). Properties match whether or not they are listed; an unlisted one simply has no price to filter on. A contact needs preferences first (set_preferences). Uses AI, so it asks first. Then read the results with get_matches.",
    schema: z.object({
      propertyId: uuid().optional(),
      listingId: uuid().optional(),
      contactId: uuid().optional(),
    }),
  },
  record_consent: {
    kind: "write",
    description:
      "Record that a contact agreed to (or withdrew from) SMS, email or phone contact, given outside a web form. ONLY when the agent tells you the person actually agreed — never infer it. For a grant, `wording` is what they agreed to and is required.",
    schema: z.object({
      contactId: uuid(),
      channel: z.enum(["sms", "email", "phone"]),
      status: z.enum(["granted", "revoked"]),
      method: z.enum(["phone_call", "email", "sms", "in_person", "in_writing"]),
      wording: z.string().max(1000).optional(),
    }),
  },
  draft_message: {
    kind: "write",
    description:
      "Draft an SMS or email to one contact. It goes to Approvals; the agent reviews and sends it there. Refused if the contact has not consented on that channel.",
    schema: z.object({
      contactId: uuid(),
      channel: z.enum(["sms", "email"]),
      subject: z.string().max(200).optional(),
      body: z.string().min(1).max(4000),
      listingId: uuid().optional(),
    }),
  },

  /* --------------------------------------------------------------- website */
  website_list_pages: {
    kind: "read",
    description:
      "Website editor: every page (built-in pages and pages created here) with whether it has unpublished changes, plus the image gallery ids and the enquiry forms a page can embed.",
    schema: z.object({}),
  },
  website_get_page: {
    kind: "read",
    description:
      "Website editor: one page's current edits (hero text, service points/sections, added blocks with their ids) and the words currently on the live page. Read this before changing a page.",
    schema: z.object({ path: z.string().max(80) }),
  },
  website_create_page: {
    kind: "write",
    description:
      "Create a NEW website page at a new path (e.g. /first-home-buyers) from blocks. Start with a hero block. Saved as a draft; the agent previews and publishes it.",
    schema: z.object({
      path: z.string().max(80),
      title: z.string().max(70).optional(),
      description: z.string().max(170).optional(),
      blocks: z.array(BlockInputSchema).min(1).max(20),
    }),
  },
  website_add_block: {
    kind: "write",
    description:
      "Add a block to a page. On built-in pages choose zone: after_hero, end, or before:<section id> / after:<section id> to place it next to a built-in section (ids from website_get_page); no hero blocks there. On new pages, position is the 0-based index (omit to add at the end). Saved as a draft.",
    schema: z.object({
      path: z.string().max(80),
      block: BlockInputSchema,
      zone: z.string().max(60).optional(),
      position: z.number().int().min(0).max(120).optional(),
    }),
  },
  website_update_block: {
    kind: "write",
    description:
      "Replace one added block with a new version (give the whole block, same type or a different one). Get block ids from website_get_page. Saved as a draft.",
    schema: z.object({ path: z.string().max(80), blockId: z.string().max(40), block: BlockInputSchema }),
  },
  website_show_hide_section: {
    kind: "write",
    description:
      "Hide (hidden:true) or show again (hidden:false) one BUILT-IN section of a built-in page, such as the home page's free book form. Section ids come from website_get_page. To change the words of a built-in section, hide it and add a block with the new words in its place (zone after:<section id>). Saved as a draft.",
    schema: z.object({ path: z.string().max(80), sectionId: z.string().max(40), hidden: z.boolean() }),
  },
  website_remove_block: {
    kind: "write",
    description: "Remove one added block from a page. Saved as a draft.",
    schema: z.object({ path: z.string().max(80), blockId: z.string().max(40) }),
  },
  website_set_text: {
    kind: "write",
    description:
      "Change words on a page. Built-in pages: hero {eyebrow, title, titleEm, lede}; service pages also service {points, sections:[{heading, body:[...]}]} which REPLACE the whole list. New pages: title and description (search listing). reset puts the original words back. Saved as a draft.",
    schema: z.object({
      path: z.string().max(80),
      hero: HeroTextSchema.optional(),
      service: ServiceTextSchema.optional(),
      title: z.string().max(70).optional(),
      description: z.string().max(170).optional(),
      reset: z.array(z.enum(["hero", "service", "meta"])).optional(),
    }),
  },
  website_set_theme: {
    kind: "write",
    description:
      "Change the site-wide look: accent (buttons, highlights), ink (dark sections, text), paper (background) as #RRGGBB; fontPair classic (serif headings, the default) | modern (all sans-serif) | editorial (all serif); buttonShape square | rounded | pill. reset:true returns to the original design. Saved as a draft.",
    schema: ThemeDocSchema.extend({ reset: z.boolean().optional() }),
  },
  website_delete_page: {
    kind: "write",
    description: "Take down a page created in the editor (built-in pages cannot be deleted). Takes effect when published.",
    schema: z.object({ path: z.string().max(80) }),
  },
  website_publish: {
    kind: "write",
    description:
      "Publish a page's draft changes to the live website. Use path \"@theme\" for the theme. Only when the agent asks to publish.",
    schema: z.object({ path: z.string().max(80) }),
  },
} satisfies Record<string, ToolSpec>;

export type ToolName = keyof typeof TOOLS;

export function isToolName(name: string): name is ToolName {
  return Object.prototype.hasOwnProperty.call(TOOLS, name);
}

/** The definitions sent to the model. Built once. */
export const TOOL_DEFINITIONS: ToolDefinition[] = Object.entries(TOOLS).map(([name, t]) => {
  const { $schema: _drop, ...schema } = z.toJSONSchema(t.schema) as Record<string, unknown>;
  void _drop;
  return {
    name,
    description: (t.kind === "write" ? "[Asks the user to confirm first] " : "") + t.description,
    input_schema: schema,
  };
});

/* --------------------------------------------------------------- reads */

function fullName(c: { firstName: string; lastName: string }) {
  return `${c.firstName} ${c.lastName}`.trim();
}

/** Runs a read tool. Results are compact JSON — the model reads them, a person does not. */
export async function runReadTool(name: ToolName, rawInput: unknown): Promise<unknown> {
  const input = (TOOLS[name].schema as z.ZodTypeAny).parse(rawInput ?? {}) as Record<string, unknown>;

  switch (name) {
    case "read_web_page": {
      const { fetchPage } = await import("@/server/web/fetch-page");
      try {
        return await fetchPage(String(input.url));
      } catch (e) {
        return { error: e instanceof Error ? e.message : "The page could not be read." };
      }
    }
    case "search_knowledge": {
      const { searchKnowledge } = await import("@/server/knowledge");
      const { currentTenantId } = await import("@/db");
      const tenantId = await currentTenantId();
      // Every phrasing is searched across both shelves and the best passages kept:
      // a wrong guess about the shelf, or one phrasing unlike the document, no longer
      // turns into "not covered" (owner's report, 2026-11-20).
      const seen = new Map<string, Awaited<ReturnType<typeof searchKnowledge>>[number]>();
      for (const q of input.queries as string[]) {
        for (const h of await searchKnowledge(tenantId, q, { jurisdiction: input.jurisdiction as string | undefined, limit: 6 })) {
          const key = `${h.document}|${h.section}|${h.text.slice(0, 80)}`;
          if (!seen.has(key)) seen.set(key, h);
        }
      }
      const hits = [...seen.values()].slice(0, 10);
      return hits.length
        ? { passages: hits }
        : { passages: [], note: "Nothing in the AI training matches. Search the web (web_search) and answer from official sources, naming them." };
    }
    case "gmail_search":
    case "gmail_read_message":
    case "gmail_read_thread":
    case "gmail_read_attachment": {
      const g = await import("@/server/gmail/mailbox");
      const { currentTenantId } = await import("@/db");
      const tenantId = await currentTenantId();
      try {
        if (name === "gmail_search") {
          const messages = await g.searchMail(tenantId, String(input.query ?? ""), (input.limit as number | undefined) ?? 15);
          return messages.length ? { messages } : { messages: [], note: "No email matches that search." };
        }
        if (name === "gmail_read_message") return (await g.readMessage(tenantId, String(input.id))) ?? { error: "No message with that id." };
        if (name === "gmail_read_thread") return { messages: await g.readThread(tenantId, String(input.threadId)) };
        return await g.readAttachment(tenantId, String(input.id), String(input.part));
      } catch (e) {
        return { error: e instanceof Error ? e.message : "Gmail could not be read." };
      }
    }
    case "get_overview":
      return getHomeCounts();

    case "search_contacts": {
      const q = String(input.query ?? "").toLowerCase().trim();
      const now = Date.now();
      const rows = (await getContacts()).filter(
        (c) =>
          (!q ||
            [fullName(c), c.email, c.phone, c.suburb]
              .filter(Boolean)
              .some((v) => String(v).toLowerCase().includes(q))) &&
          (!input.role || c.roles.includes(input.role as (typeof ROLES)[number])) &&
          (!input.followupDue || (c.followupDueAt && c.followupDueAt.getTime() <= now)),
      );
      const limit = (input.limit as number | undefined) ?? 20;
      return {
        total: rows.length,
        contacts: rows.slice(0, limit).map((c) => ({
          id: c.id,
          name: fullName(c),
          phone: c.phone,
          email: c.email,
          suburb: c.suburb,
          roles: c.roles,
          intent: c.intentType,
          sentiment: c.sentiment,
          budget: c.budgetBand,
          followupDue: c.followupDueAt,
          lastOutcome: c.lastFollowupOutcome,
          doNotContact: c.doNotContact,
        })),
      };
    }

    case "get_contact": {
      const id = input.contactId as string;
      const [c, history, tasks] = await Promise.all([
        getContact(id),
        getInteractionsFor(id),
        getTasks(),
      ]);
      if (!c) return { error: "No contact with that id." };
      return {
        id: c.id,
        name: fullName(c),
        phone: c.phone,
        email: c.email,
        suburb: c.suburb,
        roles: c.roles,
        doNotContact: c.doNotContact,
        followupDue: c.followupDueAt,
        lastOutcome: c.lastFollowupOutcome,
        brief: c.intent?.brief ?? null,
        intent: c.intent ? { type: c.intent.type, sentiment: c.intent.sentiment, budget: c.intent.budgetBand, timeline: c.intent.timeline } : null,
        preferences: c.preferences,
        consent: [...new Map(c.consents.map((k) => [k.channel, k.status])).entries()].map(
          ([channel, status]) => ({ channel, status }),
        ),
        recentInteractions: history.slice(0, 8).map((i) => ({
          at: i.at,
          channel: i.channel,
          direction: i.direction,
          subject: i.subject,
          body: (i.body ?? "").slice(0, 400),
        })),
        openTasks: tasks
          .filter((t) => t.contactId === id && !t.done)
          .map((t) => ({ id: t.id, title: t.title, dueAt: t.dueAt })),
      };
    }

    case "list_properties": {
      const status = (input.status as string | undefined) ?? "all";
      const suburb = String(input.suburb ?? "").toLowerCase().trim();
      const rows = (await getProperties()).filter((p) => {
        const listed = p.listings.some((l) => l.status === "live" || l.status === "under_offer");
        const ok =
          status === "all" ? p.status !== "archived" : status === "listed" ? listed : p.status === status;
        return ok && (!suburb || (p.suburb ?? "").toLowerCase().includes(suburb));
      });
      return {
        total: rows.length,
        properties: rows.slice(0, 50).map((p) => ({
          id: p.id,
          address: `${p.unit ? `${p.unit}/` : ""}${p.address}, ${p.suburb ?? ""}`,
          type: p.type,
          status: p.status,
          beds: p.beds,
          baths: p.baths,
          parking: p.parking,
          owner: p.ownerName,
          ownerContactId: p.ownerContactId,
          listings: p.listings.map((l) => ({ id: l.id, status: l.status })),
        })),
      };
    }

    case "get_property": {
      const id = input.propertyId as string;
      const [all, listings] = await Promise.all([getProperties(), getListings()]);
      const p = all.find((x) => x.id === id);
      if (!p) return { error: "No property with that id." };
      return {
        ...p,
        listings: listings
          .filter((l) => l.propertyId === id)
          .map((l) => ({
            id: l.id,
            type: l.type,
            status: l.status,
            priceDisplay: l.priceDisplay,
            headline: l.headline,
            views7d: l.views7d,
            enquiries7d: l.enquiries7d,
          })),
      };
    }

    case "list_listings": {
      const rows = (await getListings()).filter((l) => !input.status || l.status === input.status);
      return {
        total: rows.length,
        listings: rows.slice(0, 50).map((l) => ({
          id: l.id,
          propertyId: l.propertyId,
          address: l.address,
          type: l.type,
          status: l.status,
          priceDisplay: l.priceDisplay,
          headline: l.headline,
          photos: l.photos,
          views7d: l.views7d,
          enquiries7d: l.enquiries7d,
        })),
      };
    }

    case "list_tasks": {
      const filter = (input.filter as string | undefined) ?? "open";
      const now = Date.now();
      const rows = (await getTasks()).filter((t) =>
        filter === "all"
          ? true
          : filter === "done"
            ? t.done
            : filter === "overdue"
              ? !t.done && t.dueAt !== null && t.dueAt.getTime() < now
              : !t.done,
      );
      return {
        total: rows.length,
        tasks: rows.slice(0, 50).map((t) => ({
          id: t.id,
          title: t.title,
          dueAt: t.dueAt,
          overdue: !t.done && t.dueAt !== null && t.dueAt.getTime() < now,
          done: t.done,
          contact: t.contactName,
          contactId: t.contactId,
        })),
      };
    }

    case "get_matches": {
      if (input.propertyId || input.listingId) {
        const rows = input.propertyId
          ? await getMatchesForProperty(input.propertyId as string)
          : await getMatchesForListing(input.listingId as string);
        return rows.slice(0, 20).map((m) => ({
          contactId: m.contactId,
          contact: `${m.contactFirstName} ${m.contactLastName}`,
          score: m.score,
          reason: m.reason,
        }));
      }
      if (input.contactId) {
        const rows = await getMatchesForContact(input.contactId as string);
        return rows.slice(0, 20).map((m) => ({
          propertyId: m.propertyId,
          listingId: m.listingId,
          address: m.address,
          listed: m.listingStatus ?? "not listed",
          priceDisplay: m.priceDisplay,
          score: m.score,
          reason: m.reason,
        }));
      }
      return { error: "Give a propertyId, listingId or contactId." };
    }

    case "website_list_pages": {
      const [pages, theme] = await Promise.all([getSitePages(), getWorkingTheme()]);
      return {
        pages: pages.map((p) => ({
          path: p.path,
          label: p.label,
          kind: p.builtin ? "built-in" : "new page",
          locked: p.locked || undefined,
          unpublishedChanges: p.hasDraft,
          takenDown: p.deleted || undefined,
          service: servicePageBySlug(p.path.slice(1)) ? true : undefined,
        })),
        theme: { ...theme.theme, unpublishedChanges: theme.hasDraft },
        images: GALLERY,
        forms: FORMS.map((f) => ({ form: f.slug, title: f.title })),
      };
    }

    case "website_get_page": {
      const path = String(input.path);
      const { doc, state } = await getWorkingPage(path);
      const svc = servicePageBySlug(path.slice(1));
      let liveText: string | undefined;
      if (isBuiltinPath(path)) {
        // The words on the page as built, so edits can be made to what is really there.
        try {
          const r = await fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}${path}`, { cache: "no-store" });
          const html = await r.text();
          const main = html.split('<main id="main">')[1]?.split("</main>")[0] ?? html;
          liveText = main
            .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/&amp;/g, "&")
            .replace(/&#x27;|&rsquo;/g, "'")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 5000);
        } catch {
          liveText = undefined;
        }
      }
      return {
        path,
        kind: isBuiltinPath(path) ? "built-in" : doc ? "new page" : "does not exist",
        state,
        edits: doc,
        servicePage: svc ? { points: svc.points, sections: svc.sections } : undefined,
        builtInSections: isBuiltinPath(path)
          ? fixedSectionsFor(path).map((s) => ({ ...s, hidden: doc?.hidden?.includes(s.id) ?? false }))
          : undefined,
        liveText,
      };
    }

    default:
      throw new Error(`${name} is not a read tool.`);
  }
}
