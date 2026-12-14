import type { BuyScore } from "./score"
import { isDowntrend, TREND_PCT_DAY, verdict } from "./trade"
import type { Assumptions, ChurnLevels, Plan } from "./trade"
import type { MarketRow } from "./types"

/**
 * Die Kaufliste: was sich jetzt zu kaufen lohnt, die besten zuerst, so weit das
 * Gold reicht. Jede Zeile ist ein Auftrag - wie viele, bis zu welchem Preis, und
 * wo wieder eingestellt wird.
 */

/** Ab diesem Score steht ein Item auf der Liste: "Decent" oder besser. */
export const BUY_MIN_SCORE = 40
/**
 * Faellt der Preis und laufen so viele Tagespaare mit, ist es noch kein
 * Abwaertstrend - aber auch kein Kauf ohne Vorbehalt.
 */
export const SHAKY_FIT = 0.6
/** Fuer einen Reset muss der Preis in den letzten 24 Stunden meist so nah am ueblichen gestanden haben. */
const STEADY_AT = 0.9

/** Der Preis faellt, nur nicht stetig genug fuer einen Abwaertstrend. */
export function isShaky(row: MarketRow | undefined): boolean {
  return (
    row?.trend_pct_day != null &&
    row.trend_fit != null &&
    row.trend_pct_day <= TREND_PCT_DAY &&
    row.trend_fit >= SHAKY_FIT &&
    !isDowntrend(row)
  )
}

export interface BuyPick {
  row: MarketRow
  score: number
  plan: Plan
  /** Der hoechste Preis je Stueck, zu dem gekauft wird. */
  upTo: number
  /** Das guenstigste Angebot, das danach stehen bleibt. */
  next: number | null
}

export interface BuyList {
  /** Was gekauft wird: die besten zuerst, solange das Gold reicht. */
  picks: BuyPick[]
  /** Guter Score, aber der Preis rutscht: zum Ansehen, nicht zum Kaufen. */
  shaky: BuyPick[]
  /** Guter Score, aber das Gold ist schon verplant. */
  unaffordable: BuyPick[]
  cost: number
  profit: number
}

export function buyList(
  rows: Iterable<MarketRow>,
  scores: ReadonlyMap<number, BuyScore>,
  a: Assumptions,
): BuyList {
  const candidates: BuyPick[] = []
  for (const row of rows) {
    const result = scores.get(row.item_id)
    if (!result?.plan || result.score == null || result.score < BUY_MIN_SCORE || isDowntrend(row)) continue
    const plan = result.plan
    const last = plan.rows[plan.rows.length - 1]
    candidates.push({
      row,
      score: result.score,
      plan,
      upTo: last.price,
      // Wird die letzte Stufe nur zum Teil gekauft, bleibt ihr Rest das guenstigste Angebot.
      next: last.take < last.quantity ? last.price : plan.next,
    })
  }
  candidates.sort((x, y) => y.score - x.score || y.plan.profit - x.plan.profit)

  const list: BuyList = { picks: [], shaky: [], unaffordable: [], cost: 0, profit: 0 }
  let left = Math.max(0, a.gold) * 10_000
  for (const pick of candidates) {
    if (isShaky(pick.row)) list.shaky.push(pick)
    else if (pick.plan.cost > left) list.unaffordable.push(pick)
    else {
      left -= pick.plan.cost
      list.cost += pick.plan.cost
      list.profit += pick.plan.profit
      list.picks.push(pick)
    }
  }
  return list
}

/**
 * Resets, die eine strenge Pruefung bestehen: das Urteil ist "machbar", der Preis
 * rutscht nicht, er stand zuletzt beim ueblichen, und fruehere Resets des Items
 * hielten so lange, wie dieser zum Verkaufen braucht. Die mit dem meisten Gewinn zuerst.
 */
export function soundResets(
  resets: readonly Plan[],
  rows: ReadonlyMap<number, MarketRow>,
  a: Assumptions,
  levels: ChurnLevels,
): Plan[] {
  return resets
    .filter((plan) => {
      const row = rows.get(plan.itemId)
      if (!row || verdict(plan, row, a, levels) !== "workable" || isDowntrend(row) || isShaky(row)) return false
      const steady =
        row.median_24h == null || row.usual_price == null || row.median_24h >= row.usual_price * STEADY_AT
      const held =
        !row.resets_seen ||
        row.reset_hold_hours == null ||
        (plan.days != null && row.reset_hold_hours >= plan.days * 24)
      return steady && held
    })
    .sort((x, y) => y.profit - x.profit)
}
