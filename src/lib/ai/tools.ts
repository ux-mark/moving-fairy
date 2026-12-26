/**
 * Single source for the LLM tool schemas shared by the background assessment
 * runner (assess-item.ts) and the per-item chat route.
 *
 * The render_assessment_card input schema is the superset of the two copies
 * that previously lived in assess-item.ts and the chat route — the chat copy
 * had drifted behind (missing biosecurity, category and care fields). Only
 * the tool description differs per mode.
 */

import type { ToolDefinition } from '@/lib/claude-cli'
import type { PlantCare } from '@/types/database'

// ─── Shared field guidance ───────────────────────────────────────────────────

/**
 * The description shows on the itinerary and the inventory, so it is written
 * only when it adds something the name does not. A description that restates
 * the name or describes the photo is noise there (owner, 26 Dec 2026).
 */
const ITEM_DESCRIPTION_GUIDANCE =
  'Usually OMIT this. The description shows on the owner\'s itinerary and inventory, ' +
  'so write one only when it adds something the item name does not: a quantity ' +
  '(e.g. "6 dinner plates"), what is in a set, or a biosecurity-relevant material ' +
  '(wood, plant matter, soil, leather, foodstuffs) for the customs declaration. ' +
  'Never restate the name, describe the photo, or give a verdict or advice. One short sentence at most.'

// ─── render_assessment_card ──────────────────────────────────────────────────

const RENDER_ASSESSMENT_CARD_SCHEMA: ToolDefinition['input_schema'] = {
  type: 'object',
  properties: {
    item: { type: 'string', description: 'Item name' },
    verdict: {
      type: 'string',
      enum: ['SHIP', 'SELL', 'DONATE', 'DISCARD', 'CARRY', 'REVISIT'],
    },
    confidence: { type: 'number', description: 'Confidence score 0–100' },
    rationale: {
      type: 'string',
      description: '1–3 sentences: voltage, cost, restrictions',
    },
    action: { type: 'string', description: 'One concrete next step' },
    import_note: {
      type: 'string',
      description:
        'Free-text customs / import restriction that affects the verdict. Omit if none. Use biosecurity_note for the specific biosec reason.',
    },
    biosecurity_flag: {
      type: 'string',
      enum: ['none', 'declare', 'high_risk', 'prohibited'],
      description:
        'Biosecurity risk level at the destination. ALWAYS consider biosecurity risk for every item. Whenever ANY risk exists (e.g. wood, plant matter, soil, leather, food), set a non-"none" flag. Omit entirely only for genuinely biosec-neutral items (e.g. glass, metal, ceramic). Do NOT emit "none" for every item.',
    },
    biosecurity_category: {
      type: 'string',
      enum: ['wood', 'plant_matter', 'soil', 'leather', 'food', 'other'],
      description:
        'Biosecurity category. Required whenever biosecurity_flag is set to anything other than "none".',
    },
    biosecurity_note: {
      type: 'string',
      description:
        'One-line reason the item is flagged (e.g. "Untreated wood with bark — must declare on arrival"). Omit when biosecurity_flag is omitted.',
    },
    item_description: {
      type: 'string',
      description: ITEM_DESCRIPTION_GUIDANCE,
    },
    voltage_compatible: {
      type: 'boolean',
      description: 'Whether item works at destination voltage',
    },
    needs_transformer: {
      type: 'boolean',
      description: 'Whether item needs a voltage transformer',
    },
    estimated_ship_cost_usd: {
      type: 'number',
      description:
        'Estimated shipping cost in departure currency (SHIP/CARRY only)',
    },
    currency: {
      type: 'string',
      description: 'Currency code for estimated_ship_cost_usd (e.g. "USD")',
    },
    estimated_replace_cost_usd: {
      type: 'number',
      description:
        'Estimated replacement cost at arrival destination (SHIP/CARRY only)',
    },
    replace_currency: {
      type: 'string',
      description:
        'Currency code for estimated_replace_cost_usd (e.g. "EUR")',
    },
    category: {
      type: 'string',
      description:
        'Listing category for this item. Prefer one of the seller\'s existing categories; only propose a new short label when none of the existing options fit. Omit entirely if no category clearly applies.',
    },
    care: {
      type: 'object',
      description:
        'Plant-care record. Populate ONLY when biosecurity_category is "plant_matter"; omit for non-plant items. Partial records are fine — emit only what you are confident about.',
      properties: {
        light: { type: 'string', description: 'e.g. "Bright indirect", "Full sun", "Low – bright"' },
        light_level: { type: 'number', description: '1 (low), 2 (medium), 3 (bright)' },
        water: { type: 'string', description: 'e.g. "When dry", "Sparse", "Keep moist"' },
        water_level: { type: 'number', description: '1 (sparse), 2 (medium), 3 (frequent)' },
        soil: { type: 'string', description: 'e.g. "Standard mix", "Well-draining", "Cactus mix"' },
        soil_type: {
          type: 'string',
          enum: ['drain', 'standard', 'moist', 'specialty'],
          description:
            'Coarse soil-type bucket — picks the soil-icon glyph in the buyer-side care grid. "drain" = gritty / cactus mix; "standard" = standard potting mix; "moist" = moisture-loving; "specialty" = specialty mix (e.g. African violet).',
        },
        feed: { type: 'string', description: 'e.g. "Monthly", "Twice yearly", "Weekly in bloom"' },
        feed_level: { type: 'number', description: '1 (sparse), 2 (monthly), 3 (weekly)' },
        summary: { type: 'string', description: 'One-sentence prose covering light / water / soil / feed at a glance.' },
      },
    },
  },
  required: ['item', 'verdict', 'confidence', 'rationale', 'action'],
}

/** Background assessment mode — one card per assessed item. */
export const RENDER_ASSESSMENT_CARD_TOOL: ToolDefinition = {
  name: 'render_assessment_card',
  description:
    'Display a structured assessment card. Call this for EVERY item you assess — one call per item.',
  input_schema: RENDER_ASSESSMENT_CARD_SCHEMA,
}

/** Per-item chat mode — same schema, mode-specific description. */
export const CHAT_RENDER_ASSESSMENT_CARD_TOOL: ToolDefinition = {
  name: 'render_assessment_card',
  description:
    'Display an updated assessment card when your recommendation changes based on new information from the user.',
  input_schema: RENDER_ASSESSMENT_CARD_SCHEMA,
}

// ─── update_item_assessment (per-item chat only) ─────────────────────────────

export const UPDATE_ITEM_ASSESSMENT_TOOL: ToolDefinition = {
  name: 'update_item_assessment',
  description:
    'Save changes to this item. This is the ONLY way anything about the item is saved: ' +
    'a card, or saying "done", saves nothing. Call it whenever the owner asks for a change ' +
    '(name, description, verdict, costs, category, biosecurity) or new information changes ' +
    'your recommendation. Send only the fields that change. The result lists what was saved; ' +
    'tell the owner only what it lists.',
  input_schema: {
    type: 'object',
    properties: {
      item_name: { type: 'string', description: 'What the item is, in a few words (e.g. "German mandoline slicer")' },
      item_description: { type: 'string', description: `${ITEM_DESCRIPTION_GUIDANCE} Send an empty string to clear it.` },
      verdict: {
        type: 'string',
        enum: ['SHIP', 'SELL', 'DONATE', 'DISCARD', 'CARRY', 'REVISIT'],
      },
      advice_text: {
        type: 'string',
        description: 'Updated advice: 1–3 sentences of rationale, then the next step on a new line. Must agree with the verdict.',
      },
      confidence: { type: 'number', description: 'Updated confidence score 0–100' },
      voltage_compatible: { type: 'boolean' },
      needs_transformer: { type: 'boolean' },
      estimated_ship_cost: { type: 'number' },
      currency: { type: 'string', description: 'Currency code for estimated_ship_cost (e.g. "EUR")' },
      estimated_replace_cost: { type: 'number' },
      replace_currency: { type: 'string', description: 'Currency code for estimated_replace_cost (e.g. "USD")' },
      category: { type: 'string', description: 'Listing category. Prefer one of the owner\'s existing categories.' },
      biosecurity_flag: { type: 'string', enum: ['none', 'declare', 'high_risk', 'prohibited'] },
      biosecurity_category: {
        type: 'string',
        enum: ['wood', 'plant_matter', 'soil', 'leather', 'food', 'other'],
      },
      biosecurity_note: { type: 'string', description: 'One-line reason the item is flagged' },
    },
    required: [],
  },
}

// ─── Mapping a chat update onto the item ─────────────────────────────────────

const VERDICTS = ['SHIP', 'SELL', 'DONATE', 'DISCARD', 'CARRY', 'REVISIT'] as const
const BIOSEC_FLAGS = ['none', 'declare', 'high_risk', 'prohibited'] as const
const BIOSEC_CATEGORIES = ['wood', 'plant_matter', 'soil', 'leather', 'food', 'other'] as const

/** The item fields update_item_assessment can change. */
export interface ChatItemChanges {
  item_name?: string
  item_description?: string | null
  verdict?: (typeof VERDICTS)[number]
  advice_text?: string
  confidence?: number
  voltage_compatible?: boolean
  needs_transformer?: boolean
  estimated_ship_cost?: number
  currency?: string
  estimated_replace_cost?: number
  replace_currency?: string
  category?: string
  biosecurity_flag?: (typeof BIOSEC_FLAGS)[number] | null
  biosecurity_category?: (typeof BIOSEC_CATEGORIES)[number] | null
  biosecurity_note?: string | null
}

/**
 * Turn the model's update_item_assessment input into item changes, checking
 * each field. Anything not understood is returned in `rejected` with the
 * reason, so the tool result can say so instead of reporting success.
 */
export function mapChatItemUpdate(input: Record<string, unknown>): {
  changes: ChatItemChanges
  rejected: Record<string, string>
} {
  const changes: ChatItemChanges = {}
  const rejected: Record<string, string> = {}

  const str = (key: string, max: number): string | undefined => {
    const v = input[key]
    if (v === undefined || v === null) return undefined
    if (typeof v !== 'string') { rejected[key] = 'must be text'; return undefined }
    const t = v.trim()
    if (t.length > max) { rejected[key] = `must be ${max} characters or fewer`; return undefined }
    return t
  }
  const num = (key: string): number | undefined => {
    const v = input[key]
    if (v === undefined || v === null) return undefined
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) { rejected[key] = 'must be a number, 0 or more'; return undefined }
    return v
  }
  const bool = (key: string): boolean | undefined => {
    const v = input[key]
    if (v === undefined || v === null) return undefined
    if (typeof v !== 'boolean') { rejected[key] = 'must be true or false'; return undefined }
    return v
  }
  function oneOf<T extends string>(key: string, allowed: readonly T[]): T | undefined {
    const v = input[key]
    if (v === undefined || v === null) return undefined
    const s = typeof v === 'string' ? v.trim().toUpperCase() : ''
    const match = allowed.find((a) => a.toUpperCase() === s)
    if (!match) { rejected[key] = `must be one of ${allowed.join(', ')}`; return undefined }
    return match
  }

  const name = str('item_name', 200)
  if (name !== undefined) {
    if (name === '') rejected.item_name = 'must not be empty'
    else changes.item_name = name
  }
  const description = str('item_description', 1000)
  if (description !== undefined) changes.item_description = description === '' ? null : description

  const verdict = oneOf('verdict', VERDICTS)
  if (verdict) changes.verdict = verdict

  const advice = str('advice_text', 4000)
  if (advice) changes.advice_text = advice

  const confidence = num('confidence')
  if (confidence !== undefined) {
    if (confidence > 100) rejected.confidence = 'must be 0–100'
    else changes.confidence = Math.round(confidence)
  }

  const voltage = bool('voltage_compatible')
  if (voltage !== undefined) changes.voltage_compatible = voltage
  const transformer = bool('needs_transformer')
  if (transformer !== undefined) changes.needs_transformer = transformer

  const ship = num('estimated_ship_cost')
  if (ship !== undefined) changes.estimated_ship_cost = ship
  const currency = str('currency', 3)
  if (currency) changes.currency = currency.toUpperCase()
  const replace = num('estimated_replace_cost')
  if (replace !== undefined) changes.estimated_replace_cost = replace
  const replaceCurrency = str('replace_currency', 3)
  if (replaceCurrency) changes.replace_currency = replaceCurrency.toUpperCase()

  const category = str('category', 80)
  if (category) changes.category = category

  if (input.biosecurity_flag !== undefined) {
    const flag = oneOf('biosecurity_flag', BIOSEC_FLAGS)
    if (flag) {
      // 'none' is stored as no flag, matching the background assessment.
      changes.biosecurity_flag = flag === 'none' ? null : flag
      if (flag === 'none') {
        changes.biosecurity_category = null
        changes.biosecurity_note = null
      }
    }
  }
  if (changes.biosecurity_flag !== null) {
    const biosecCategory = oneOf('biosecurity_category', BIOSEC_CATEGORIES)
    if (biosecCategory) changes.biosecurity_category = biosecCategory
    const note = str('biosecurity_note', 500)
    if (note !== undefined) changes.biosecurity_note = note === '' ? null : note
  }

  // Name anything the tool does not know, so the model hears it was not saved.
  const known = new Set(Object.keys(UPDATE_ITEM_ASSESSMENT_TOOL.input_schema.properties))
  for (const key of Object.keys(input)) {
    if (!known.has(key)) rejected[key] = 'not a field this tool can change'
  }

  return { changes, rejected }
}

/** Tool set for the per-item chat route. */
export const CHAT_TOOLS: ToolDefinition[] = [
  CHAT_RENDER_ASSESSMENT_CARD_TOOL,
  UPDATE_ITEM_ASSESSMENT_TOOL,
]

// ─── Tool call shape returned by the LLM ─────────────────────────────────────

export interface AssessmentCardInput {
  item: string
  verdict: string
  confidence: number
  rationale: string
  action: string
  import_note?: string
  biosecurity_flag?: string
  biosecurity_category?: string
  biosecurity_note?: string
  item_description?: string
  voltage_compatible?: boolean
  needs_transformer?: boolean
  estimated_ship_cost_usd?: number
  currency?: string
  estimated_replace_cost_usd?: number
  replace_currency?: string
  category?: string
  care?: PlantCare
}
