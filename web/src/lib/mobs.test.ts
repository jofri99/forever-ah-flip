import { describe, expect, it } from "vitest"

import { dropValue, isFarmableMob, isRareSpawn, isUnknown, mobLevel, mobLine, mobLines, mobPlace } from "./mobs"
import { marketRow, mob } from "./test-fixtures"
import { DEFAULT_ASSUMPTIONS } from "./trade"
import type { MarketRow, MobDrop } from "./types"

const a = DEFAULT_ASSUMPTIONS // verkauft zum guenstigsten Angebot, 10 % Anteil

// Stoff: 5 Silber, 1.000 verkauft am Tag. Ein Schwert: 20 Gold, drei am Tag.
const cloth = marketRow({ item_id: 1, min_price: 500, usual_price: 500, qty_sold_24h: 1_000, vendor_sell: 40 })
const sword = marketRow({ item_id: 2, min_price: 200_000, usual_price: 200_000, qty_sold_24h: 3 })
const drop = (item_id: number, chance: number, confirmed = true): MobDrop => ({ creature_id: 7, item_id, chance, confirmed })
const rows = new Map<number, MarketRow>([[1, cloth], [2, sword]])

describe("Wert einer Beute", () => {
  it("rechnet Chance mal Preis nach der Gebuehr", () => {
    // 30 % auf den Stoff: 30 Stueck aus 100 Kills, und der Markt nimmt 100 am Tag.
    expect(dropValue(drop(1, 30), cloth, a)).toMatchObject({ via: "ah", each: 475, units: 30, sellable: 30, steady: true })
    expect(dropValue(drop(1, 30), cloth, a)!.perKill).toBeCloseTo(142.5)
    expect(dropValue(drop(1, 30), cloth, a)!.perRound).toBeCloseTo(14_250)
  })

  it("zaehlt nur, was der eigene Anteil an einem Tag absetzt", () => {
    // 2 % auf das Schwert: zwei Stueck aus 100 Kills - aber der eigene Anteil sind 0,3 am Tag.
    const value = dropValue(drop(2, 2), sword, a)!
    expect(value.units).toBe(2)
    expect(value.sellable).toBeCloseTo(0.3)
    expect(value.perKill).toBeCloseTo(3_800)
    expect(value.perRound).toBeCloseTo(0.3 * 190_000)
    // Was der Markt nicht nimmt, geht zum Haendler, wenn der etwas zahlt.
    const flooded = dropValue(drop(1, 100), { ...cloth, qty_sold_24h: 100 }, a)!
    expect(flooded.sellable).toBe(10)
    expect(flooded.perRound).toBeCloseTo(10 * 475 + 90 * 40)
  })

  it("nimmt den niedrigeren aus aktuellem und ueblichem Preis", () => {
    expect(dropValue(drop(1, 10), { ...cloth, min_price: 5_000 }, a)!.each).toBe(475)
    expect(dropValue(drop(1, 10), { ...cloth, min_price: 300 }, a)!.each).toBe(285)
  })

  it("geht zum Haendler, wenn der mehr zahlt oder im Auktionshaus nichts verkauft wird", () => {
    expect(dropValue(drop(1, 10), { ...cloth, vendor_sell: 900 }, a)).toMatchObject({ via: "vendor", each: 900, sellable: 10 })
    expect(dropValue(drop(1, 10), { ...cloth, qty_sold_24h: null }, a)).toMatchObject({ via: "vendor", each: 40 })
    // Kein Verkauf und kein Haendlerpreis: nichts wert. Ebenso, was gar nicht im Markt steht.
    expect(dropValue(drop(2, 10), { ...sword, qty_sold_24h: null }, a)).toBeNull()
    expect(dropValue(drop(9, 10), undefined, a)).toBeNull()
  })
})

describe("Mob-Farms", () => {
  const wolf = mob({ creature_id: 7, name: "Wolf", min_level: 24, max_level: 25, zone: "Duskwood" })

  it("zaehlt die Beute zusammen, der groesste Beitrag zuerst", () => {
    const line = mobLine(wolf, [drop(1, 30), drop(2, 2, false), drop(9, 50)], rows, a)!
    expect(line.drops.map((value) => value.itemId)).toEqual([2, 1])
    expect(line.perKill).toBeCloseTo(142.5 + 3_800)
    expect(line.perRound).toBeCloseTo(14_250 + 57_000)
    expect(line.lucky).toBe(0)
    // Nur der Stoff wurde in Forever gesehen.
    expect(line.seen).toBeCloseTo(14_250 / 71_250)
  })

  it("haelt Gluecksfaelle aus der Runde heraus", () => {
    // Das Schwert faellt bei einem von tausend Kills: in hundert ist damit nicht zu rechnen.
    const line = mobLine(wolf, [drop(1, 30), drop(2, 0.1)], rows, a)!
    expect(line.drops.map((value) => [value.itemId, value.steady])).toEqual([[1, true], [2, false]])
    expect(line.perRound).toBeCloseTo(14_250)
    expect(line.lucky).toBeCloseTo(0.1 * 190_000)
    // Je Kill zaehlt der Durchschnitt ueber alles.
    expect(line.perKill).toBeCloseTo(142.5 + 190)
    expect(line.seen).toBe(1)
    // Genau ein Stueck je Runde gilt noch als verlaesslich.
    expect(mobLine(wolf, [drop(2, 1)], rows, a)!.drops[0].steady).toBe(true)
  })

  it("laesst Gegner weg, deren Beute nichts bringt", () => {
    expect(mobLine(wolf, [drop(9, 50)], rows, a)).toBeNull()
    const other = mob({ creature_id: 8, name: "Rat" })
    const lines = mobLines([wolf, other], new Map([[7, [drop(1, 30)]]]), rows, a)
    expect(lines.map((line) => line.mob.creature_id)).toEqual([7])
  })

  it("beschreibt Level, Ort und Rang", () => {
    expect(mobLevel(wolf)).toBe("24–25")
    expect(mobLevel(mob({ creature_id: 1, min_level: 60, max_level: 60 }))).toBe("60")
    expect(mobLevel(mob({ creature_id: 1, min_level: null, max_level: null }))).toBe("–")
    expect(mobPlace(wolf)).toBe("Duskwood")
    expect(mobPlace(mob({ creature_id: 1, zone: "Badlands", instance: "Uldaman" }))).toBe("Uldaman")
    expect(mobPlace(mob({ creature_id: 1 }))).toBeNull()
    expect([wolf, mob({ creature_id: 1, rank: "rare" }), mob({ creature_id: 2, rank: "boss" })].map(isRareSpawn)).toEqual([
      false, true, true,
    ])
    // Ein Weltboss, den die Daten nicht als Boss fuehren: sein Level verraet ihn.
    expect(isRareSpawn(mob({ creature_id: 3, min_level: 63, max_level: 63 }))).toBe(true)
    expect(isRareSpawn(mob({ creature_id: 4, min_level: 60, max_level: 61 }))).toBe(false)
    // Weder Level noch Ort: damit laesst sich nichts planen. Eines von beiden genuegt.
    const nowhere = mob({ creature_id: 5, min_level: null, max_level: null })
    expect(isUnknown(nowhere)).toBe(true)
    expect(isUnknown({ ...nowhere, instance: "Stratholme" })).toBe(false)
    expect(isUnknown(mob({ creature_id: 6 }))).toBe(false)
    expect([wolf, nowhere, mob({ creature_id: 7, rank: "rare" })].map(isFarmableMob)).toEqual([true, false, false])
  })
})
