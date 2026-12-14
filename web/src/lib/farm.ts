import { AH_KEEP, sellAt, soldPerDay } from "./trade"
import type { Assumptions } from "./trade"
import type { MarketRow, QuestNeed } from "./types"

/**
 * Die Farm-Liste: Items, die eine Quest verlangt oder die das Spiel selbst als
 * Quest-Item fuehrt - und die im Auktionshaus stehen. Wer sie sammelt, verkauft an
 * Spieler, die sich den Weg sparen. Reine Funktionen - die Oberflaeche zeigt nur an.
 */

/** So heisst die Item-Klasse, mit der das Spiel Quest-Items kennzeichnet. */
export const QUEST_CLASS = "Quest"

export interface FarmLine {
  row: MarketRow
  /** Die Quests, die das Item verlangen oder mit ihm beginnen. Leer, wenn es nur die Klasse traegt. */
  needs: QuestNeed[]
  /** Das Spiel fuehrt das Item selbst als Quest-Item. */
  questClass: boolean
  /** Zahl der Quests, die es verlangen oder mit ihm beginnen. */
  quests: number
  /** Wie viele Stueck eine Quest verlangt: kleinste und groesste Menge. Fehlt, wenn keine es verlangt. */
  perQuest: readonly [number, number] | null
  /** Level der Quests: niedrigstes und hoechstes. */
  levels: readonly [number, number] | null
  /** Ein Rezept stellt es her - das wird hergestellt, nicht gesammelt. */
  crafted: boolean
  /** Ein Haendler verkauft es unbegrenzt - das wird gekauft, nicht gesammelt. */
  vendor: boolean
  /**
   * Was ein Stueck nach der Gebuehr des Auktionshauses bringt - zum niedrigeren aus
   * aktuellem und ueblichem Preis. Wer sammelt, verkauft ueber Tage: ein Preissprung
   * von heute haelt so lange nicht.
   */
  each: number | null
  /** Was der eigene Anteil an den Tagesverkaeufen bringt. */
  perDay: number | null
}

/** Woher ein Item sonst kommt: daran entscheidet sich, ob Sammeln ueberhaupt der Weg ist. */
export interface Sources {
  crafted: (itemId: number) => boolean
  vendor: (itemId: number) => boolean
}

const range = (values: number[]): readonly [number, number] | null =>
  values.length ? [Math.min(...values), Math.max(...values)] : null

export function farmList(
  rows: Iterable<MarketRow>,
  quests: ReadonlyMap<number, QuestNeed[]>,
  sources: Sources,
  a: Assumptions,
): FarmLine[] {
  const lines: FarmLine[] = []
  for (const row of rows) {
    const needs = quests.get(row.item_id) ?? []
    const questClass = row.item_class === QUEST_CLASS
    if (!needs.length && !questClass) continue
    const current = sellAt(row, a.basis)
    const price = current != null && row.usual_price != null ? Math.min(current, row.usual_price) : current
    const sold = soldPerDay(row)
    const each = price == null ? null : price * AH_KEEP
    lines.push({
      row,
      needs,
      questClass,
      quests: new Set(needs.map((need) => need.quest_id)).size,
      perQuest: range(needs.filter((need) => need.role === "objective").map((need) => need.count)),
      levels: range(needs.flatMap((need) => (need.level != null && need.level > 0 ? [need.level] : []))),
      crafted: sources.crafted(row.item_id),
      vendor: sources.vendor(row.item_id),
      each,
      perDay: each == null || sold == null ? null : each * sold * a.share,
    })
  }
  return lines
}

/** Sammeln ist der Weg, wenn weder ein Rezept noch ein Haendler das Item liefert. */
export function isFarmable(line: FarmLine): boolean {
  return !line.crafted && !line.vendor
}

/** Eine Spanne als Text: "10", "2–20". */
export function rangeText(span: readonly [number, number]): string {
  return span[0] === span[1] ? String(span[0]) : `${span[0]}–${span[1]}`
}
