import { AH_KEEP, sellAt, soldPerDay } from "./trade"
import type { Assumptions } from "./trade"
import type { MarketRow, Mob, MobDrop } from "./types"

/**
 * Mob-Farms: was es bringt, einen Gegner wieder und wieder zu toeten. Gerechnet wird
 * aus der Drop-Chance jeder Beute und dem, was sie heute im Auktionshaus bringt.
 * Reine Funktionen - die Oberflaeche zeigt nur an.
 */

/** Die Einheit, in der gerechnet wird: eine Runde von so vielen Kills. */
export const KILLS = 100

/** Was eine Beute zu einer Runde beitraegt. */
export interface DropValue {
  itemId: number
  /** Drop-Chance in Prozent. */
  chance: number
  /** Die Chance wurde in Forever gesehen, nicht aus Classic uebernommen. */
  confirmed: boolean
  /** Was ein Stueck bringt: im Auktionshaus nach der Gebuehr, oder beim Haendler. */
  each: number
  via: "ah" | "vendor"
  /** Stueck aus einer Runde. */
  units: number
  /**
   * Mit mindestens einem Stueck je Runde ist zu rechnen. Alles Seltenere ist ein
   * Gluecksfall: im Schnitt ueber viele Runden bringt es etwas, in einer meist nichts.
   */
  steady: boolean
  /** So viele davon setzt der eigene Anteil an einem Tag im Auktionshaus ab. Beim Haendler alle. */
  sellable: number
  /** Erwarteter Erloes je Kill, ohne Ruecksicht darauf, ob der Markt so viel nimmt. */
  perKill: number
  /** Erloes einer Runde: was der Markt nicht nimmt, geht zum Haendler oder verfaellt. */
  perRound: number
}

/**
 * Bewertet eine Beute. Im Auktionshaus gilt der niedrigere aus aktuellem und ueblichem
 * Preis, und nur fuer so viele Stueck, wie der eigene Anteil an einem Tag absetzt. Zahlt
 * der Haendler mehr, geht alles dorthin. Ohne Preis ist die Beute nichts wert.
 */
export function dropValue(drop: MobDrop, row: MarketRow | undefined, a: Assumptions): DropValue | null {
  if (!row) return null
  const current = sellAt(row, a.basis)
  const sold = soldPerDay(row)
  const auction =
    current == null || sold == null
      ? null
      : (row.usual_price != null ? Math.min(current, row.usual_price) : current) * AH_KEEP
  const vendor = row.vendor_sell != null && row.vendor_sell > 0 ? row.vendor_sell : null
  if (auction == null && vendor == null) return null

  const units = (KILLS * drop.chance) / 100
  const base = { itemId: drop.item_id, chance: drop.chance, confirmed: drop.confirmed, units, steady: units >= 1 }
  if (auction == null || (vendor != null && vendor >= auction)) {
    const each = vendor as number
    return { ...base, each, via: "vendor", sellable: units, perKill: (drop.chance / 100) * each, perRound: units * each }
  }
  const sellable = Math.min(units, (sold as number) * a.share)
  return {
    ...base,
    each: auction,
    via: "ah",
    sellable,
    perKill: (drop.chance / 100) * auction,
    perRound: sellable * auction + (units - sellable) * (vendor ?? 0),
  }
}

export interface MobLine {
  mob: Mob
  /** Die Beute, die etwas bringt: erst die verlaessliche, dann die Gluecksfaelle - je der groesste Beitrag zuerst. */
  drops: DropValue[]
  /** Erwarteter Erloes je Kill aus allem, auch den Gluecksfaellen. */
  perKill: number
  /** Erloes einer Runde aus der verlaesslichen Beute. Danach wird sortiert. */
  perRound: number
  /** Was die Gluecksfaelle im Schnitt je Runde dazu bringen. */
  lucky: number
  /** Anteil des verlaesslichen Erloeses, dessen Drop-Chance in Forever gesehen wurde. */
  seen: number
}

/** Was ein Gegner bringt. Fehlt, wenn nichts von seiner Beute einen Preis hat. */
export function mobLine(
  mob: Mob,
  drops: readonly MobDrop[],
  rows: ReadonlyMap<number, MarketRow>,
  a: Assumptions,
): MobLine | null {
  const valued: DropValue[] = []
  for (const drop of drops) {
    const value = dropValue(drop, rows.get(drop.item_id), a)
    if (value) valued.push(value)
  }
  if (!valued.length) return null
  valued.sort((x, y) => Number(y.steady) - Number(x.steady) || y.perRound - x.perRound || y.perKill - x.perKill)
  let perRound = 0
  let lucky = 0
  let seen = 0
  for (const value of valued) {
    if (!value.steady) lucky += value.perRound
    else {
      perRound += value.perRound
      if (value.confirmed) seen += value.perRound
    }
  }
  return {
    mob,
    drops: valued,
    perKill: valued.reduce((sum, value) => sum + value.perKill, 0),
    perRound,
    lucky,
    seen: perRound > 0 ? seen / perRound : 0,
  }
}

export function mobLines(
  mobs: readonly Mob[],
  drops: ReadonlyMap<number, MobDrop[]>,
  rows: ReadonlyMap<number, MarketRow>,
  a: Assumptions,
): MobLine[] {
  const lines: MobLine[] = []
  for (const mob of mobs) {
    const line = mobLine(mob, drops.get(mob.creature_id) ?? [], rows, a)
    if (line) lines.push(line)
  }
  return lines
}

/**
 * Ab diesem Level steht ein Gegner ueber jedem Spieler: das sind Welt- und Raidbosse und
 * ihr Gefolge, auch wo die Daten sie nicht als Boss fuehren (Azuregos etwa).
 */
export const BOSS_LEVEL = 62

/** Ein Gegner, den man nicht am Stueck farmt: er erscheint selten, nur einmal je Instanz, oder ist ein Raidgegner. */
export function isRareSpawn(mob: Mob): boolean {
  return mob.rank !== "normal" || (mob.min_level ?? 0) >= BOSS_LEVEL
}

/**
 * Von dem Gegner ist weder Level noch Ort bekannt. Meist sind das Ereignis- oder
 * Raidgegner, die nur aus Classic stammen - planen laesst sich damit nichts.
 */
export function isUnknown(mob: Mob): boolean {
  return mob.min_level == null && mob.max_level == null && mobPlace(mob) == null
}

/** Am Stueck zu farmen: kein seltener Gegner, kein Boss, kein Raidgegner, und man weiss, wo er steht oder wie stark er ist. */
export function isFarmableMob(mob: Mob): boolean {
  return !isRareSpawn(mob) && !isUnknown(mob)
}

/** Wo ein Gegner steht: in seiner Instanz, sonst in seiner Zone. */
export function mobPlace(mob: Mob): string | null {
  return mob.instance ?? mob.zone
}

/** Das Level als Text: "24", "24–25" - oder ein Strich, wo es keines gibt. */
export function mobLevel(mob: Mob): string {
  if (mob.min_level == null && mob.max_level == null) return "–"
  const low = mob.min_level ?? mob.max_level
  const high = mob.max_level ?? mob.min_level
  return low === high ? String(low) : `${low}–${high}`
}
