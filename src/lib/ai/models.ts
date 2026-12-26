/**
 * Which Claude model each AI feature uses.
 *
 * Each feature names a family, never a model id. The newest model of the
 * family is found at run time (built from the `ai-features` skill):
 *
 * - An override setting per feature pins an exact id. Leave it unset unless
 *   the owner asks: a pinned id goes stale.
 * - CLI mode (dev, and the dev app behind the tunnel) passes the CLI's family
 *   alias (`sonnet`, `haiku`), which the CLI resolves to the newest itself.
 * - SDK mode lists the Models API and takes the newest id with the family's
 *   prefix, cached for 24 hours. If the list cannot be read, the fallback id
 *   below is used and logged.
 */


export type ModelFamily = 'sonnet' | 'haiku'

export type AiFeature = 'aisling' | 'light-assessment'

const FEATURE_FAMILY: Record<AiFeature, ModelFamily> = {
  // Item assessment, the per-item chat and sticker scans.
  aisling: 'sonnet',
  // The quick first pass on a batch upload.
  'light-assessment': 'haiku',
}

/** Override setting per feature. Unset in production unless the owner asks. */
const FEATURE_OVERRIDE_ENV: Record<AiFeature, string> = {
  aisling: 'AISLING_MODEL',
  'light-assessment': 'LIGHT_ASSESSMENT_MODEL',
}

/**
 * Used only when the Models API cannot be read. The one constant that goes
 * stale: update it when a family moves on.
 */
export const FALLBACK_MODEL: Record<ModelFamily, string> = {
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
}

const CACHE_MS = 24 * 60 * 60 * 1000

/** Minimal shape of a Models API entry. */
export interface ListedModel {
  id: string
  created_at: string
}

/** Anything that can list models — the SDK client, or a stand-in in tests. */
export interface ModelLister {
  models: { list: () => AsyncIterable<ListedModel> }
}

interface Resolved {
  newest: string
  previous: string | null
  at: number
}

const cache = new Map<ModelFamily, Resolved>()
const lastLogged = new Map<ModelFamily, string>()

/** Test hook: forget cached lookups. */
export function clearModelCache(): void {
  cache.clear()
  lastLogged.clear()
}

/** The newest and the one before it, by created_at, among ids of the family. */
export function pickNewest(
  models: ListedModel[],
  family: ModelFamily
): { newest: string; previous: string | null } | null {
  const prefix = `claude-${family}-`
  const ofFamily = models
    .filter((m) => m.id.startsWith(prefix))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  if (ofFamily.length === 0) return null
  return { newest: ofFamily[0]!.id, previous: ofFamily[1]?.id ?? null }
}

function override(feature: AiFeature): string | null {
  const v = process.env[FEATURE_OVERRIDE_ENV[feature]]?.trim()
  return v ? v : null
}

/**
 * The model for a feature in CLI mode: the override, else the CLI's family
 * alias, which always means the newest of the family.
 */
export function cliModelFor(feature: AiFeature): string {
  return override(feature) ?? FEATURE_FAMILY[feature]
}

/**
 * The models to try for a feature in SDK mode, newest first. The second, when
 * present, is the fallback for a 400 from a model shipped overnight.
 */
export async function sdkModelsFor(feature: AiFeature, client: ModelLister): Promise<string[]> {
  const pinned = override(feature)
  if (pinned) return [pinned]

  const family = FEATURE_FAMILY[feature]
  const hit = cache.get(family)
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return hit.previous ? [hit.newest, hit.previous] : [hit.newest]
  }

  try {
    const listed: ListedModel[] = []
    for await (const m of client.models.list()) listed.push({ id: m.id, created_at: m.created_at })
    const picked = pickNewest(listed, family)
    if (!picked) throw new Error(`no ${family} model listed`)

    const was = lastLogged.get(family)
    if (was !== picked.newest) {
      console.log(`[ai] model for ${family}: ${was ?? '(none)'} -> ${picked.newest}`)
      lastLogged.set(family, picked.newest)
    }
    cache.set(family, { ...picked, at: Date.now() })
    return picked.previous ? [picked.newest, picked.previous] : [picked.newest]
  } catch (err) {
    console.warn(
      `[ai] could not list models for ${family}; using fallback ${FALLBACK_MODEL[family]}:`,
      err instanceof Error ? err.message : err
    )
    return [FALLBACK_MODEL[family]]
  }
}

/** A 400 from the API: the request was refused as sent. */
export function isBadRequest(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { status?: unknown }).status === 400
}

/**
 * Run an SDK call on the newest model of the feature's family, and on a 400
 * try once more on the previous model, so a new model that refuses what the
 * old one took does not take the feature down.
 */
export async function withModelFallback<T>(
  feature: AiFeature,
  client: ModelLister,
  call: (model: string) => Promise<T>
): Promise<T> {
  const [first, second] = await sdkModelsFor(feature, client)
  try {
    return await call(first!)
  } catch (err) {
    if (second && isBadRequest(err)) {
      console.warn(`[ai] ${first} refused the request (400); retrying on ${second}`)
      return call(second)
    }
    throw err
  }
}
