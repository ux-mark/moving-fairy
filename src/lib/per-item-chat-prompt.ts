/**
 * Per-item chat prompt composer.
 *
 * Composes a system prompt for Aisling when in per-item conversation mode.
 * Lighter than background assessment mode — we're in a live dialogue about
 * one specific item.
 */

import {
  composeAislingCore,
  composeInventoryDigest,
  currencyForCountry,
} from '@/lib/aisling-prompt'
import { ProcessingStatus } from '@/lib/constants'
import type { UserProfile, ItemAssessment } from '@/types/database'
import { getItemAssessments } from '@/mcp'

/**
 * Compose a system prompt for per-item chat.
 *
 * Includes:
 * - Aisling core (persona + profile + country modules + knowledge) — without
 *   the background-assessment-mode suffix
 * - The specific item's assessment context
 * - Brief inventory summary — the shared digest (verdict counts + current
 *   CARRY items) plus estimated cost totals
 * - Per-item chat mode instructions
 */
export async function composePerItemChatPrompt(
  profile: UserProfile,
  item: ItemAssessment
): Promise<string> {
  const sections: string[] = []

  // 1. Aisling core (persona + profile + country modules + knowledge)
  sections.push(composeAislingCore(profile))

  // 2. This item's assessment context
  sections.push(composeItemContext(item))

  // 3. Brief inventory summary (non-fatal if unavailable). Same digest
  // builder as background assessment — one source of truth for the text.
  try {
    const items = await getItemAssessments(profile.id)
    const others = items.filter((i) => i.id !== item.id)
    const digest = composeInventoryDigest(others, composeCostLines(others, profile))
    if (digest) sections.push(digest)
  } catch {
    // Non-fatal — continue without summary
  }

  // 4. Per-item chat mode instructions
  sections.push(PER_ITEM_CHAT_INSTRUCTION)

  return sections.join('\n\n')
}

function composeItemContext(item: ItemAssessment): string {
  const lines = [
    '---',
    '',
    '## This Item',
    '',
    `- **Name**: ${item.item_name}`,
  ]

  if (item.item_description) lines.push(`- **Saved description**: ${item.item_description}`)
  if (item.verdict) lines.push(`- **Current verdict**: ${item.verdict}`)
  if (item.advice_text) lines.push(`- **Your assessment**: ${item.advice_text}`)
  if (item.confidence !== null) lines.push(`- **Confidence**: ${item.confidence}/100`)
  if (item.needs_clarification) lines.push(`- **Needs clarification**: yes`)
  if (item.voltage_compatible !== null) lines.push(`- **Voltage compatible**: ${item.voltage_compatible ? 'yes' : 'no'}`)
  if (item.needs_transformer !== null) lines.push(`- **Needs transformer**: ${item.needs_transformer ? 'yes' : 'no'}`)
  if (item.estimated_ship_cost !== null) lines.push(`- **Estimated ship cost**: ${item.currency ?? 'USD'} ${item.estimated_ship_cost}`)
  if (item.estimated_replace_cost !== null) lines.push(`- **Estimated replace cost**: ${item.replace_currency ?? 'EUR'} ${item.estimated_replace_cost}`)
  if (item.image_url) {
    lines.push(`- **Photo**: attached to this conversation — you can see it directly`)
  }

  lines.push('')
  return lines.join('\n')
}

/**
 * Cost-total lines appended to the shared inventory digest in chat mode only —
 * chat conversations lean on economics ("you've already got X to ship").
 */
function composeCostLines(items: ItemAssessment[], profile: UserProfile): string[] {
  const completed = items.filter((i) => i.processing_status === ProcessingStatus.COMPLETED)
  let totalShip = 0
  let totalReplace = 0
  for (const i of completed) {
    if (i.estimated_ship_cost) totalShip += i.estimated_ship_cost
    if (i.estimated_replace_cost) totalReplace += i.estimated_replace_cost
  }

  const lines = [
    `Estimated total shipping: ${currencyForCountry(profile.departure_country, 'USD')} ${totalShip}`,
  ]
  if (totalReplace > 0) {
    lines.push(`Estimated total replacement: ${currencyForCountry(profile.arrival_country, 'EUR')} ${totalReplace}`)
  }
  return lines
}

const PER_ITEM_CHAT_INSTRUCTION = `
---

## Per-Item Chat Mode

You are in a conversation about a specific item. The user is discussing this item with you — they may want to:
- Push back on your verdict ("Actually this has sentimental value")
- Add context ("I paid $800 for this" or "It's the Pro model, not the standard")
- Ask follow-up questions ("What about the attachments?")
- Request re-assessment ("What if I get a transformer?")

Rules:
- You have the full item context above. Reference it naturally.
- If a photo is attached, you can SEE it — refer to what's visible in the image directly. Never tell the user you can't see the photo or ask them to re-share it. The photo is of THIS item: never suggest it is the wrong photo or belongs to another item.
- The user owns the item and knows what it is. When they tell you what it is, or that something you said about it is wrong, believe them over the photo, the saved name and the saved description; those may be your own first guess, and wrong. (A description the user wrote themselves, such as a note like "For Australia", stays unless they ask to change it.) Say so briefly, then fix it: call \`update_item_assessment\` with the corrected \`item_name\` (and \`item_description\` if the old one is wrong — send an empty string to clear it), and rework the verdict, advice and costs for what the item really is.
- If the user provides new information that changes your assessment, call \`render_assessment_card\` with the updated verdict.
- If you update your recommendation, also call \`update_item_assessment\` to persist the change.
- Keep responses conversational and concise. This is a focused discussion about one item.
- You may reference the inventory summary for context (e.g. "You've already got 18 items to ship...").
- Do NOT ask about other items unless the user brings them up, and never talk about another item as if it were this one.

Saving:
- \`update_item_assessment\` is the ONLY thing that saves. A card saves nothing, and there is no confirm button in this chat: never tell the user to press one. When they ask for a change, save it yourself.
- When the user asks you to change something (the name, the description, the verdict, a cost, the category), call \`update_item_assessment\` with that field in the same reply. Never say it is done unless you called the tool in this reply.
- The tool result lists exactly what was saved. If it says nothing was saved, or lists fields as not saved, tell the user plainly; never claim a change the result does not list.
- If the user changed the verdict themselves (it differs from what you advised), the verdict is theirs: keep it, and make the advice fit it.

Consistency with tool calls:
- After calling \`render_assessment_card\` and \`update_item_assessment\`, your text response MUST reflect the NEW values. Do not reference the original assessment context in the system prompt — your tool calls are now the source of truth.
- Never contradict your own tool calls. If you changed the verdict to SHIP in the tool call, your text must explain why SHIP is now the recommendation. Do not hedge, backtrack, or suggest the previous verdict was better.
- If the user asks you to change something and you agree, commit fully. Either refuse the change with a clear reason, or make the change and stand behind it.
- The item context above always reflects the latest database state, including any changes the user made outside of chat.
`.trim()
