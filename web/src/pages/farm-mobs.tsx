import { useMemo, useState } from "react"
import { ExternalLink } from "lucide-react"

import { Assume, Hint, NameCell, Stat, Tag, Toggle } from "@/components/bits"
import { DataTable } from "@/components/data-table"
import type { DataColumn } from "@/components/data-table"
import { ItemLink } from "@/components/item-sections"
import { Money, Share } from "@/components/money"
import { CountNote, Empty, FilterBar, PageHeader, Panel, SearchInput } from "@/components/page"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useApp } from "@/lib/app"
import { formatAmount, formatInt } from "@/lib/format"
import { useMobs } from "@/lib/mob-data"
import { isFarmableMob, isRareSpawn, isUnknown, KILLS, mobLevel, mobLines, mobPlace } from "@/lib/mobs"
import type { MobLine } from "@/lib/mobs"
import { matches } from "@/lib/rows"

/** So viele Drops zeigt die Aufschluesselung; der Rest bringt zusammen kaum noch etwas. */
const SHOWN = 15

/** Die Beute eines Gegners, Stueck fuer Stueck gerechnet. */
function Loot({ line }: { line: MobLine }) {
  const app = useApp()
  const { mob } = line
  const place = mobPlace(mob)
  const rest = line.drops.slice(SHOWN)
  return (
    <Panel
      title={mob.name}
      action={
        <a
          href={`https://foreverdb.net/npc/${mob.creature_id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
        >
          <ExternalLink className="size-3" aria-hidden />
          ForeverDB
        </a>
      }
      sub={`Level ${mobLevel(mob)}${place ? ` · ${place}` : ""}${mob.x != null && mob.y != null && !mob.instance ? ` · around ${mob.x}, ${mob.y}` : ""}`}
      padded
    >
      <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
        <Stat label="Per kill" sub="expected, if the market took it all">
          <Money value={line.perKill} />
        </Stat>
        <Stat label={`${KILLS} kills, steady`} sub={`what your ${Math.round(app.a.share * 100)}% share sells in a day`}>
          <Money value={line.perRound} />
        </Stat>
        <Stat label="Lucky drops" sub={`on average per ${KILLS} kills`}>
          <Money value={line.lucky} />
        </Stat>
        <Stat label="Seen in Forever" sub="share of that value">
          <Share value={line.seen} />
        </Stat>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-[11px] tracking-wide whitespace-nowrap text-muted-foreground uppercase">
              <th className="py-1 pr-3 text-left font-medium">Drop</th>
              <th className="py-1 pr-3 text-right font-medium">Chance</th>
              <th className="py-1 pr-3 text-right font-medium">From {KILLS} kills</th>
              <th className="py-1 pr-3 text-right font-medium">You can sell</th>
              <th className="py-1 pr-3 text-right font-medium">Each</th>
              <th className="py-1 text-right font-medium">Worth</th>
            </tr>
          </thead>
          <tbody>
            {line.drops.slice(0, SHOWN).map((drop) => (
              <tr key={drop.itemId} className={`border-t whitespace-nowrap ${drop.steady ? "" : "text-muted-foreground"}`}>
                <td className="max-w-0 w-full py-1 pr-3">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <ItemLink itemId={drop.itemId} />
                    {!drop.steady && <Tag title={`Rarer than once in ${KILLS} kills: counted as luck, not as income`}>Lucky</Tag>}
                    {drop.via === "vendor" && <Tag title="A vendor pays more than the auction house brings">Vendor</Tag>}
                    {!drop.confirmed && <Tag title="Drop chance from Classic data, not seen in Forever">Classic</Tag>}
                  </span>
                </td>
                <td className="py-1 pr-3 text-right">{formatAmount(drop.chance)}%</td>
                <td className="py-1 pr-3 text-right">{formatAmount(drop.units)}</td>
                <td className={`py-1 pr-3 text-right ${drop.sellable < drop.units ? "text-down" : "text-muted-foreground"}`}>
                  {drop.sellable < drop.units ? formatAmount(drop.sellable) : "all"}
                </td>
                <td className="py-1 pr-3 text-right">
                  <Money value={drop.each} />
                </td>
                <td className="py-1 text-right">
                  <Money value={drop.perRound} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rest.length > 0 && (
        <Hint className="mt-1.5">
          and {formatInt(rest.length)} more drops worth <Money value={rest.reduce((sum, drop) => sum + drop.perRound, 0)} /> together
        </Hint>
      )}
      <Hint className="mt-2">
        “From {KILLS} kills” is the chance times {KILLS}. A drop rarer than once in {KILLS} kills is luck: over many
        rounds it averages out to its “Worth”, in a single one it usually brings nothing, so it stays out of the
        steady figure. “You can sell” is red where the loot is more than your share of a day's sales: the rest goes
        to a vendor, if one pays for it. “Each” is after the 5% cut, at the lower of the current and the usual
        price. Click a drop to see its market.
      </Hint>
    </Panel>
  )
}

/**
 * Welche Gegner sich zu farmen lohnen: was ihre Beute heute im Auktionshaus bringt,
 * je Kill und je Runde von hundert.
 */
export function MobFarm() {
  const app = useApp()
  const state = useMobs()
  const [query, setQuery] = useState("")
  const [level, setLevel] = useState("")
  const [common, setCommon] = useState(true)
  const [world, setWorld] = useState(false)
  const [chosen, setChosen] = useState<number | null>(null)

  const lines = useMemo(
    () => (state.status === "ready" ? mobLines(state.data.mobs, state.data.drops, app.rows, app.a) : []),
    [state, app.rows, app.a],
  )
  const upTo = parseInt(level, 10) || null
  const rows = useMemo(
    () =>
      lines.filter(
        ({ mob, drops }) =>
          (!common || isFarmableMob(mob)) &&
          (!world || mob.instance == null) &&
          (upTo == null || (mob.max_level ?? mob.min_level ?? Infinity) <= upTo) &&
          matches(query, mob.name, mobPlace(mob), ...drops.slice(0, 3).map((drop) => app.name(drop.itemId))),
      ),
    [app, lines, common, world, upTo, query],
  )
  const selected = chosen == null ? undefined : lines.find((line) => line.mob.creature_id === chosen)

  const columns = useMemo<DataColumn<MobLine>[]>(
    () => [
      {
        key: "name",
        label: "Mob",
        text: true,
        value: (line) => line.mob.name,
        cell: ({ mob }) => (
          <NameCell name={mob.name}>
            {mob.rank === "rare" && <Tag title="A rare spawn: not there to be farmed in a row">Rare</Tag>}
            {mob.rank === "boss" && <Tag title="A boss: one kill per run">Boss</Tag>}
            {mob.rank === "normal" && isRareSpawn(mob) && (
              <Tag title="Above every player's level: a world or raid mob">Raid</Tag>
            )}
            {isUnknown(mob) && <Tag title="Neither level nor place is known: mostly event or raid mobs from Classic data">Unknown</Tag>}
            {mob.instance && <Tag solid>Instance</Tag>}
          </NameCell>
        ),
      },
      { key: "level", label: "Level", numeric: true, width: 90, value: ({ mob }) => mob.max_level ?? mob.min_level, cell: ({ mob }) => <>{mobLevel(mob)}</> },
      {
        key: "place",
        label: "Where",
        text: true,
        width: 190,
        value: ({ mob }) => mobPlace(mob),
        cell: ({ mob }) => <span className="block truncate text-muted-foreground">{mobPlace(mob) ?? "–"}</span>,
      },
      {
        key: "top",
        label: "Best drop",
        text: true,
        width: 230,
        value: (line) => app.name(line.drops[0].itemId),
        cell: (line) => (
          <span className="block truncate">
            {app.name(line.drops[0].itemId)}{" "}
            <span className="text-muted-foreground">· {formatAmount(line.drops[0].chance)}%</span>
          </span>
        ),
      },
      { key: "kill", label: "Per kill", numeric: true, width: 110, value: (line) => line.perKill, cell: (line) => <Money value={line.perKill} /> },
      { key: "round", label: `${KILLS} kills`, numeric: true, width: 120, value: (line) => line.perRound, cell: (line) => <Money value={line.perRound} /> },
      {
        key: "lucky",
        label: "Lucky",
        numeric: true,
        width: 110,
        value: (line) => line.lucky,
        cell: (line) => (
          <span className="text-muted-foreground">
            <Money value={line.lucky} />
          </span>
        ),
      },
      { key: "seen", label: "Seen", numeric: true, width: 80, value: (line) => line.seen, cell: (line) => <Share value={line.seen} /> },
    ],
    [app],
  )

  if (state.status === "none" || state.status === "error") {
    return (
      <>
        <PageHeader title="Mobs to farm" />
        <div className="rounded-xl border bg-card">
          <Empty>
            {state.status === "error" ? (
              <>The creature data could not be loaded: {state.message}</>
            ) : (
              <>
                This needs the creatures and their loot from ForeverDB. Run{" "}
                <code>python -m collector foreverdb-creatures</code> (about two and a half hours, resumable) and then{" "}
                <code>python -m collector publish</code>.
              </>
            )}
          </Empty>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader title="Mobs to farm">
        What a mob's loot brings on the auction house right now: each drop's chance times what it sells for, after
        the 5% cut and at the lower of the current and the usual price. “Per kill” is the plain average over
        everything. “{KILLS} kills” is what you can count on: only drops you should see at least once in {KILLS}{" "}
        kills, and only as many as your share of a day's sales can take. Rarer drops stand under “Lucky” as an
        average. Coin and loot that no one trades are not in these numbers.
      </PageHeader>
      <FilterBar>
        <SearchInput value={query} onChange={setQuery} placeholder="Filter mobs, zones, drops…" />
        <Assume label="Up to level">
          <Input
            value={level}
            inputMode="numeric"
            aria-label="Up to level"
            placeholder="any"
            className="h-8 w-16 text-right"
            onChange={(event) => setLevel(event.target.value.replace(/\D/g, "").slice(0, 2))}
          />
        </Assume>
        <Toggle id="mobs-common" label="Farmable only" checked={common} onChange={setCommon} />
        <Toggle id="mobs-world" label="Hide instances" checked={world} onChange={setWorld} />
        <CountNote count={rows.length} noun="mob" />
      </FilterBar>
      {state.status === "loading" ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <DataTable
          rows={rows}
          columns={columns}
          itemOf={(line) => line.mob.creature_id}
          selection={{ selected: chosen, onSelect: setChosen }}
          initialSort={{ key: "round", dir: -1 }}
          minWidth={1110}
          emptyText="No mob matches the filters."
        />
      )}
      <div className="mt-3.5">
        {selected ? (
          <Loot line={selected} />
        ) : (
          <Hint>Click a mob to see its loot drop by drop.</Hint>
        )}
      </div>
      <Hint className="mt-2">
        Drop chances come from ForeverDB: seen by players in Forever where “Seen” says so, Classic data otherwise,
        and many rest on few kills. “Farmable only” leaves out rares, bosses, mobs above level 61 and mobs of
        which neither level nor place is known. How fast a mob dies and respawns is not in the data, so nothing
        here is per hour. {state.status === "ready" && <>{formatInt(state.data.mobs.length)} mobs have loot that is on the auction house.</>}
      </Hint>
    </>
  )
}
