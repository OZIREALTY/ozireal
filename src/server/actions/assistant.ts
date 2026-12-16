"use server";

import { z } from "zod";
import { auth } from "@/auth";
import { callClaude, ClaudeError, type ContentBlock } from "@/server/ai/claude";
import { loadPrompt, fillPrompt } from "@/server/ai/prompts";
import { getAgency } from "@/server/queries";
import { TOOLS, TOOL_DEFINITIONS, isToolName, runReadTool } from "@/server/assistant/tools";
import { describeWrite, applyWrite, type WriteCard, type WriteOutcome } from "@/server/assistant/writes";
import type { ActionResult } from "./action";

/**
 * The assistant (chat widget), as two actions.
 *
 * assistantTurn — one exchange. Runs the model; read tools are answered on the spot and
 *   fed back, up to a few rounds. The moment the model proposes a CHANGE, the turn stops
 *   and returns it as a pending card. The model never executes a write (rules 1 and 5).
 *
 * assistantApply — runs one change the person confirmed, through that screen's own
 *   Server Action. The result goes back into the conversation on the next turn so the
 *   model can say what happened.
 *
 * Neither is defineAction: a turn can take several model round trips, and defineAction
 * would hold a database transaction open across all of them. Both still authenticate,
 * and both still Zod-validate their input (§13). Tenant scoping comes from the session
 * inside every query and action they call.
 *
 * The conversation lives in the browser and is sent back each turn. It holds nothing
 * the user could not already read on screen, and every change still passes through a
 * validated action, so a tampered history can at worst ask for something the user
 * could have done themselves.
 */

const PROMPT = "assistant.v10";
const MAX_ROUNDS = 14;

/** Free to search the web for any question; results come back cited. Searches favour Australia. */
const WEB_SEARCH = {
  type: "web_search_20250305",
  name: "web_search",
  max_uses: 8,
  user_location: { type: "approximate", city: "Adelaide", region: "South Australia", country: "AU", timezone: "Australia/Adelaide" },
};

const block = z.union([
  z.object({ type: z.literal("text"), text: z.string().max(20_000) }),
  /** A screenshot or photo the agent pasted (resized in the browser to about 1.5k px). */
  z.object({
    type: z.literal("image"),
    source: z.object({
      type: z.literal("base64"),
      media_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
      data: z.string().max(1_600_000).regex(/^[A-Za-z0-9+/=]+$/),
    }),
  }),
  z.object({ type: z.literal("tool_use"), id: z.string().max(100), name: z.string().max(64), input: z.unknown() }),
  z.object({
    type: z.literal("tool_result"),
    tool_use_id: z.string().max(100),
    content: z.string().max(60_000),
    is_error: z.boolean().optional(),
  }),
]);
const message = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.union([z.string().min(1).max(20_000), z.array(block).min(1).max(40)]),
});
export type ChatMessage = z.infer<typeof message>;

export type PendingWrite = { id: string; name: string; input: unknown; card: WriteCard };

export type TurnResult = {
  messages: ChatMessage[];
  /** Changes awaiting Do it / Cancel. */
  pending: PendingWrite[];
  /** Read results from the same model message, sent back alongside the decisions. */
  pendingResults: ChatMessage["content"];
};

/**
 * Keep the history short enough to send each turn, cutting only at a plain user
 * message so a tool_use is never separated from its tool_result.
 */
function trim(messages: ChatMessage[], max = 40): ChatMessage[] {
  if (messages.length <= max) return messages;
  let start = messages.length - max;
  while (start < messages.length && !(messages[start].role === "user" && typeof messages[start].content === "string")) {
    start++;
  }
  return messages.slice(start);
}

async function session() {
  const s = await auth();
  return s?.user?.tenantId ? { tenantId: s.user.tenantId } : null;
}

export async function assistantTurn(raw: unknown): Promise<ActionResult<TurnResult>> {
  const s = await session();
  if (!s) return { ok: false, error: "You are signed out. Sign in and try again." };

  const parsed = z
    .object({
      messages: z
        .array(message)
        .min(1)
        .max(120)
        .refine(
          (ms) => ms.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "image").length <= 6,
          "Too many images",
        ),
      /** Where the agent is. Strictly shaped, so a URL cannot carry text into the prompt. */
      page: z
        .object({
          path: z.string().max(120).regex(/^\/[a-z0-9/-]*$/i),
          record: z
            .object({ kind: z.enum(["contact", "property", "listing"]), id: z.string().uuid() })
            .nullable()
            .optional(),
        })
        .optional(),
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That conversation could not be read. Start a new chat." };

  const page = parsed.data.page;
  const pageContext = !page
    ? ""
    : page.record
      ? ` The agent is on the page for one ${page.record.kind} (id ${page.record.id}). "This ${page.record.kind}" means that record: look it up first (${
          page.record.kind === "contact"
            ? "get_contact"
            : page.record.kind === "property"
              ? "get_property"
              : "list_listings and get_matches"
        }) rather than asking which one.`
      : ` The agent is on the ${page.path} page.`;

  const history: ChatMessage[] = trim(parsed.data.messages);
  const prompt = loadPrompt(PROMPT);
  const agency = await getAgency();
  const now = new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Australia/Adelaide",
    // Rounded to 10 minutes so the instructions stay identical between questions a few
    // minutes apart, and the cached conversation after them is reused (AI cost, 2026-11-25).
  }).format(new Date(Math.floor(Date.now() / 600_000) * 600_000));

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const res = await callClaude({
        task: "assistant",
        model: "sonnet",
        output: "prose",
        system: [
          { text: fillPrompt(prompt.text, { agency: agency.name, user: agency.user.name }), cache: true },
          { text: `It is now about ${now} in Adelaide.${pageContext}\nIf web search stops returning results (its limit per question is reached), answer from what you already found and say what is unconfirmed; never just tell the user to ask again.` },
        ],
        messages: history as { role: "user" | "assistant"; content: string | ContentBlock[] }[],
        cacheConversation: true,
        // Web search (2026-11-20): Anthropic runs it inside the reply and cites sources.
        tools: [...TOOL_DEFINITIONS, WEB_SEARCH],
        maxTokens: 16_000,
        tenantId: s.tenantId,
        promptVersion: prompt.version,
      });

      const content = res.content.length ? res.content : [{ type: "text" as const, text: "…" }];
      history.push({ role: "assistant", content: content as ChatMessage["content"] });

      const uses = res.content.filter(
        (b): b is Extract<ContentBlock, { type: "tool_use" }> => b.type === "tool_use",
      );
      // A long web research reply can pause; carry on from where it stopped.
      if (res.stopReason === "pause_turn") {
        history.push({ role: "user", content: "Continue." });
        continue;
      }
      if (res.stopReason !== "tool_use" || uses.length === 0) {
        return { ok: true, data: { messages: history, pending: [], pendingResults: [] } };
      }

      const results: Extract<ContentBlock, { type: "tool_result" }>[] = [];
      const pending: PendingWrite[] = [];

      for (const u of uses) {
        if (!isToolName(u.name)) {
          results.push({ type: "tool_result", tool_use_id: u.id, content: `Unknown tool ${u.name}.`, is_error: true });
          continue;
        }
        const spec = TOOLS[u.name];
        const valid = (spec.schema as z.ZodTypeAny).safeParse(u.input ?? {});
        if (!valid.success) {
          const issues = valid.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
          results.push({ type: "tool_result", tool_use_id: u.id, content: `Invalid input (${issues}).`, is_error: true });
          continue;
        }
        if (spec.kind === "read") {
          try {
            const out = await runReadTool(u.name, valid.data);
            results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out).slice(0, 55_000) });
          } catch (e) {
            results.push({
              type: "tool_result",
              tool_use_id: u.id,
              content: `Lookup failed: ${e instanceof Error ? e.message.slice(0, 200) : "unknown error"}`,
              is_error: true,
            });
          }
        } else {
          const input = valid.data as Record<string, unknown>;
          pending.push({ id: u.id, name: u.name, input, card: await describeWrite(u.name, input) });
        }
      }

      if (pending.length > 0) {
        return { ok: true, data: { messages: history, pending, pendingResults: results } };
      }
      history.push({ role: "user", content: results });
    }

    history.push({
      role: "assistant",
      content: "I ran out of steps before finishing. Say \"continue\" and I will pick up where I stopped.",
    });
    return { ok: true, data: { messages: history, pending: [], pendingResults: [] } };
  } catch (e) {
    if (e instanceof ClaudeError) {
      // Logged: a refusal from the provider is otherwise invisible (no tokens were
      // billed, so there is no ledger row). The message carries the status and the
      // provider's reason, never the key.
      console.error("[assistant] Claude refused:", e.status ?? "-", e.message.slice(0, 500));
      const m = e.message;
      return {
        ok: false,
        error: /No Anthropic API key/i.test(m)
          ? "The assistant needs an Anthropic API key. Add one in Advanced → Settings → Credentials."
          : e.status === 401 || /authentication|invalid x-api-key/i.test(m)
            ? "Anthropic refused the API key. Check it at console.anthropic.com → API Keys, then replace it in Advanced → Settings → Credentials."
            : /credit balance|billing|payment/i.test(m)
              ? "Your Anthropic account has no credit left. Add credit at console.anthropic.com → Plans & Billing, then ask again."
              : e.status === 404 || /model/i.test(m)
                ? `The configured AI model is not available to this key (${m.slice(0, 160)}). Check the model names in Advanced → Settings.`
                : e.status === 429
                  ? "Anthropic is rate-limiting this key. Wait a minute and ask again."
                  : /budget|spend/i.test(m)
                    ? m
                    : `The assistant could not answer (${m.slice(0, 200)}).`,
      };
    }
    console.error("[assistant] turn failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: "The assistant could not answer just now. Try again in a moment." };
  }
}

export async function assistantApply(raw: unknown): Promise<ActionResult<WriteOutcome>> {
  const s = await session();
  if (!s) return { ok: false, error: "You are signed out. Sign in and try again." };

  const parsed = z.object({ name: z.string().max(64), input: z.unknown() }).safeParse(raw);
  if (!parsed.success || !isToolName(parsed.data.name) || TOOLS[parsed.data.name].kind !== "write") {
    return { ok: false, error: "That is not a change the assistant can make." };
  }
  return { ok: true, data: await applyWrite(parsed.data.name, parsed.data.input) };
}
