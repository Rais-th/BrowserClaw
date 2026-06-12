import { generateText, stepCountIs } from "ai";
import { TwinSchema, DEFAULT_TWIN, type Twin } from "@/lib/twin";
import {
  buildSystemPrompt,
  buildZionTools,
  ZION_MODEL,
} from "@/app/api/chat/route";

export const maxDuration = 60;

/**
 * Non-streaming Zion turn, used by the WebMCP `ask_zion` tool so an external
 * in-browser agent can converse with Zion and get a plain-text reply back in a
 * single awaited call. Reuses the exact same model, system prompt, and tool set
 * as /api/chat (single source of truth), so tool side effects (simulated
 * actions, source reads) run identically. Returns { reply: string }.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const message: string =
    typeof body?.message === "string" ? body.message : "";
  if (!message.trim()) {
    return Response.json({ reply: "" }, { status: 400 });
  }

  const twinResult = TwinSchema.safeParse(body?.twin);
  const twin: Twin = twinResult.success ? twinResult.data : DEFAULT_TWIN;

  try {
    const result = await generateText({
      model: ZION_MODEL,
      system: buildSystemPrompt(twin),
      messages: [{ role: "user", content: message }],
      tools: buildZionTools(),
      stopWhen: stepCountIs(8),
    });

    // Surface the twin-mutating tool calls so the client can write them through
    // the same DB path the streaming UI uses, keeping the visible twin in sync.
    // IMPORTANT: aggregate across ALL steps. result.toolCalls is only the last
    // step, so tools called early (e.g. update_identity then a follow-up reply)
    // would be lost. result.steps carries every step's tool calls.
    const allCalls = result.steps.flatMap((s) => s.toolCalls ?? []);
    const toolCalls = allCalls.map((c) => ({
      toolName: c.toolName,
      input: c.input,
    }));

    return Response.json({ reply: result.text ?? "", toolCalls });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "zion error";
    return Response.json({ reply: `zion hit an error: ${reason}` }, {
      status: 500,
    });
  }
}
