import { describe, expect, it } from "vitest"

import { buyList, isShaky, soundResets } from "./buylist"
import { buyScore } from "./score"
import type { BuyScore } from "./score"
import { marketRow } from "./test-fixtures"
import { bestReset, DEFAULT_ASSUMPTIONS } from "./trade"
import type { Tier } from "./trade"
import type { MarketRow } from "./types"

const levels = { typical: 3, fast: 4 }

/** Ueblich ein Gold, 100 verkauft am Tag, zuletzt stand der Preis dort. */
const item = (item_id: number, rest: Partial<MarketRow> = {}) =>
  marketRow({ item_id, usual_price: 10_000, qty_sold_24h: 100, median_24h: 10_000, ...rest })

function scored(a: typeof DEFAULT_ASSUMPTIONS, entries: [MarketRow, Tier[]][]) {
  const scores = new Map<number, BuyScore>()
  for (const [row, tiers] of entries) scores.set(row.item_id, buyScore(row, tiers, a, levels))
  return { rows: entries.map(([row]) => row), scores }
}

describe("Kaufliste", () => {
  // Mit 20 Gold: A bindet 15 Gold, B braeuchte 9 - das reicht nicht mehr fuer beide.
  const a = { ...DEFAULT_ASSUMPTIONS, gold: 20 }
  const A = item(1)
  const B = item(2)
  const cheap: Tier[] = [[5_000, 30], [9_000, 10]]
  const dearer: Tier[] = [[6_000, 15], [9_000, 10]]

  it("nimmt die besten zuerst, solange das Gold reicht", () => {
    const { rows, scores } = scored(a, [[B, dearer], [A, cheap]])
    const list = buyList(rows, scores, a)
    expect(list.picks.map((pick) => pick.row.item_id)).toEqual([1])
    expect(list.unaffordable.map((pick) => pick.row.item_id)).toEqual([2])
    expect(list).toMatchObject({ cost: 150_000, profit: 135_000 })

    // Mit mehr Gold stehen beide da, der bessere Score vorn.
    const rich = { ...DEFAULT_ASSUMPTIONS, gold: 500 }
    const both = scored(rich, [[B, dearer], [A, cheap]])
    expect(buyList(both.rows, both.scores, rich).picks.map((pick) => pick.row.item_id)).toEqual([1, 2])
  })

  it("nennt je Kauf die Preisgrenze und das Angebot, das stehen bleibt", () => {
    const { rows, scores } = scored(a, [[A, cheap]])
    expect(buyList(rows, scores, a).picks[0]).toMatchObject({ upTo: 5_000, next: 9_000 })

    // Nur 20 der 30 Stueck sind bezahlbar: der Rest der Stufe bleibt das guenstigste Angebot.
    const poor = { ...DEFAULT_ASSUMPTIONS, gold: 10 }
    const part = scored(poor, [[A, cheap]])
    expect(buyList(part.rows, part.scores, poor).picks[0]).toMatchObject({ upTo: 5_000, next: 5_000 })
  })

  it("stellt beiseite, wessen Preis rutscht, und laesst Abwaertstrends ganz weg", () => {
    const sliding = item(3, { trend_pct_day: -11, trend_fit: 0.67 })
    const falling = item(4, { trend_pct_day: -11, trend_fit: 0.8 })
    expect(isShaky(sliding)).toBe(true)
    expect(isShaky(falling)).toBe(false) // das ist schon ein Abwaertstrend
    expect(isShaky(item(5, { trend_pct_day: -2, trend_fit: 0.65 }))).toBe(false)

    const { rows, scores } = scored(a, [[sliding, cheap], [falling, cheap]])
    const list = buyList(rows, scores, a)
    expect(list.picks).toEqual([])
    expect(list.shaky.map((pick) => pick.row.item_id)).toEqual([3])
  })

  it("laesst weg, was den Score nicht erreicht", () => {
    // Zehn Prozent unter dem ueblichen Preis: nach der Gebuehr bleibt kaum etwas.
    const { rows, scores } = scored(a, [[A, [[9_000, 30]]]])
    expect(buyList(rows, scores, a)).toMatchObject({ picks: [], shaky: [], unaffordable: [] })
  })
})

describe("Resets, die die strenge Pruefung bestehen", () => {
  const a = DEFAULT_ASSUMPTIONS
  // Zehn Stueck zu 60 Silber, dahinter eine Luecke bis zum ueblichen Preis von einem Gold.
  const tiers: Tier[] = [[6_000, 10], [10_000, 50]]
  const base = { usual_price: 10_000, qty_sold_24h: 100, qty_new_24h: 200, median_24h: 10_000 }
  const check = (rest: Partial<MarketRow>) => {
    const row = marketRow({ item_id: 1, ...base, ...rest })
    const plan = bestReset(row, tiers, a)!
    return soundResets([plan], new Map([[1, row]]), a, levels).length
  }

  it("verlangt ein sauberes Urteil, einen ruhigen Preis und Resets, die lange genug hielten", () => {
    expect(check({})).toBe(1)
    expect(check({ qty_new_24h: 500 })).toBe(0) // Nachschub zu schnell
    expect(check({ trend_pct_day: -8, trend_fit: 0.65 })).toBe(0) // der Preis rutscht
    expect(check({ median_24h: 7_000 })).toBe(0) // stand zuletzt nicht beim ueblichen Preis
    // Zehn Stueck brauchen bei 100 am Tag gut zwei Stunden: ein Reset, der eine hielt, reicht nicht.
    expect(check({ resets_seen: 2, reset_hold_hours: 1 })).toBe(0)
    expect(check({ resets_seen: 2, reset_hold_hours: 6 })).toBe(1)
  })
})
