import { describe, expect, it } from "vitest"

import { farmList, isFarmable, rangeText } from "./farm"
import { marketRow, questNeed } from "./test-fixtures"
import { DEFAULT_ASSUMPTIONS } from "./trade"
import type { QuestNeed } from "./types"

const a = DEFAULT_ASSUMPTIONS // verkauft zum guenstigsten Angebot, 10 % Anteil
const nothing = { crafted: () => false, vendor: () => false }

// Stoff, den drei Quests verlangen; ein Quest-Item ohne bekannte Quest; ein Schwert, das niemand braucht.
const cloth = marketRow({ item_id: 1, item_class: "Trade Goods", min_price: 500, low_24h: 400, qty_sold_24h: 1_000 })
const card = marketRow({ item_id: 2, item_class: "Quest", min_price: 80_000, qty_sold_24h: 20 })
const sword = marketRow({ item_id: 3, item_class: "Weapon", min_price: 9_000, qty_sold_24h: 5 })
const quests = new Map<number, QuestNeed[]>([
  [
    1,
    [
      questNeed({ item_id: 1, quest_id: 10, count: 20, level: 55 }),
      questNeed({ item_id: 1, quest_id: 11, count: 60, level: 60 }),
      questNeed({ item_id: 1, quest_id: 12, role: "starts", count: 1, level: 58 }),
    ],
  ],
])

describe("Farm-Liste", () => {
  it("nimmt auf, was eine Quest verlangt oder die Klasse Quest traegt", () => {
    const lines = farmList([cloth, card, sword], quests, nothing, a)
    expect(lines.map((line) => line.row.item_id)).toEqual([1, 2])
    expect(lines[0]).toMatchObject({ questClass: false, quests: 3, perQuest: [20, 60], levels: [55, 60] })
    // Das Quest-Item kennt keine Quest: es steht trotzdem da, nur ohne Mengen und Level.
    expect(lines[1]).toMatchObject({ questClass: true, quests: 0, perQuest: null, levels: null, needs: [] })
  })

  it("rechnet, was ein Stueck und was der eigene Anteil am Tag bringt", () => {
    const [line] = farmList([cloth], quests, nothing, a)
    expect(line.each).toBeCloseTo(475) // 5 Silber abzueglich 5 %
    expect(line.perDay).toBeCloseTo(47_500) // ein Zehntel von 1.000 Stueck
    // Vorsichtig gerechnet gilt das Tief der letzten 24 Stunden.
    expect(farmList([cloth], quests, nothing, { ...a, basis: "low" })[0].each).toBeCloseTo(380)
    // Ein Preissprung zaehlt nicht: ueblich sind 3 Silber, also gilt das.
    expect(farmList([{ ...cloth, usual_price: 300 }], quests, nothing, a)[0].each).toBeCloseTo(285)
    // Steht der Preis unter dem ueblichen, gilt der heutige.
    expect(farmList([{ ...cloth, usual_price: 900 }], quests, nothing, a)[0].each).toBeCloseTo(475)
    // Ohne Verkaeufe laesst sich der Tag nicht schaetzen.
    const unsold = farmList([{ ...cloth, qty_sold_24h: null }], quests, nothing, a)[0]
    expect(unsold).toMatchObject({ perDay: null })
    expect(unsold.each).toBeCloseTo(475)
  })

  it("merkt sich, was hergestellt oder beim Haendler gekauft wird", () => {
    const lines = farmList([cloth, card], quests, { crafted: (id) => id === 1, vendor: (id) => id === 2 }, a)
    expect(lines.map(isFarmable)).toEqual([false, false])
    expect(lines[0]).toMatchObject({ crafted: true, vendor: false })
    expect(farmList([cloth], quests, nothing, a).map(isFarmable)).toEqual([true])
  })

  it("schreibt Spannen kurz", () => {
    expect(rangeText([10, 10])).toBe("10")
    expect(rangeText([2, 20])).toBe("2–20")
  })
})
