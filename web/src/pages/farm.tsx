import { useMemo, useState } from "react"

import { Hint, NameCell, Segmented, SpikeBadge, Tag, Toggle, TrendBadge } from "@/components/bits"
import { DataTable } from "@/components/data-table"
import type { DataColumn } from "@/components/data-table"
import { Count, Dash, Money } from "@/components/money"
import { CountNote, Empty, FilterBar, PageHeader, SearchInput } from "@/components/page"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useApp } from "@/lib/app"
import { isFarmable, rangeText } from "@/lib/farm"
import type { FarmLine } from "@/lib/farm"
import { formatInt } from "@/lib/format"
import { ALL, matches, tally } from "@/lib/rows"
import { usePersistent } from "@/lib/settings"
import { isDowntrend } from "@/lib/trade"
import { MobFarm } from "@/pages/farm-mobs"

/**
 * Was sich zu sammeln lohnt: Items, die eine Quest verlangt oder die das Spiel als
 * Quest-Item fuehrt, und die im Auktionshaus stehen.
 */
function QuestFarm() {
  const app = useApp()
  const [query, setQuery] = useState("")
  const [type, setType] = useState(ALL)
  const [gathered, setGathered] = useState(true)
  const [sold, setSold] = useState(true)
  const [steady, setSteady] = useState(false)

  const types = useMemo(() => tally(app.farm.map((line) => line.row.item_class)), [app.farm])
  const rows = useMemo(
    () =>
      app.farm.filter(
        (line) =>
          (type === ALL || line.row.item_class === type) &&
          (!gathered || isFarmable(line)) &&
          (!sold || (line.row.qty_sold_24h ?? 0) > 0) &&
          (!steady || !isDowntrend(line.row)) &&
          matches(query, app.name(line.row.item_id), ...line.needs.map((need) => need.quest)),
      ),
    [app, type, gathered, sold, steady, query],
  )

  const columns = useMemo<DataColumn<FarmLine>[]>(
    () => [
      {
        key: "name",
        label: "Item",
        text: true,
        value: (line) => app.name(line.row.item_id),
        cell: (line) => (
          <NameCell name={app.name(line.row.item_id)}>
            {line.questClass && <Tag solid>Quest item</Tag>}
            {line.crafted && <Tag title="A recipe makes this: crafted rather than gathered">Crafted</Tag>}
            {line.vendor && <Tag title="A vendor sells this without limit">Vendor</Tag>}
            <TrendBadge row={line.row} />
            <SpikeBadge row={line.row} basis={app.a.basis} />
          </NameCell>
        ),
      },
      {
        key: "type",
        label: "Type",
        text: true,
        width: 130,
        value: (line) => line.row.item_class,
        cell: (line) => <span className="block truncate text-muted-foreground">{line.row.item_class ?? "–"}</span>,
      },
      { key: "quests", label: "Quests", numeric: true, width: 90, value: (line) => line.quests || null, cell: (line) => (line.quests ? <Count value={line.quests} /> : <Dash />) },
      {
        key: "perQuest",
        label: "Per quest",
        numeric: true,
        width: 100,
        value: (line) => line.perQuest?.[1],
        cell: (line) => (line.perQuest ? <>×{rangeText(line.perQuest)}</> : <Dash />),
      },
      {
        key: "level",
        label: "Quest level",
        numeric: true,
        width: 110,
        value: (line) => line.levels?.[0],
        cell: (line) => (line.levels ? <>{rangeText(line.levels)}</> : <Dash />),
      },
      { key: "lowest", label: "Lowest", numeric: true, width: 110, value: (line) => line.row.min_price, cell: (line) => <Money value={line.row.min_price} /> },
      { key: "usual", label: "Usual", numeric: true, width: 110, value: (line) => line.row.usual_price, cell: (line) => <Money value={line.row.usual_price} /> },
      { key: "each", label: "Each, after cut", numeric: true, width: 130, value: (line) => line.each, cell: (line) => <Money value={line.each} /> },
      { key: "sold", label: "Sold/day", numeric: true, width: 100, value: (line) => line.row.qty_sold_24h, cell: (line) => <Count value={line.row.qty_sold_24h} /> },
      { key: "day", label: "Est./day", numeric: true, width: 120, value: (line) => line.perDay, cell: (line) => <Money value={line.perDay} /> },
    ],
    [app],
  )

  if (app.farm.length === 0) {
    return (
      <>
        <PageHeader title="Quest items to farm" />
        <div className="rounded-xl border bg-card">
          <Empty>
            This needs the quest list from ForeverDB. Run <code>python -m collector foreverdb quests</code> and then{" "}
            <code>python -m collector publish</code>.
          </Empty>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader title="Quest items to farm">
        Items worth gathering: a quest asks for them, or the game itself marks them as quest items, and they can be
        traded on the auction house. “Each” is what one unit leaves you after the 5% cut, at the lower of the
        current and the usual price: you sell over days, and a spike will not last that long. “Est./day” is that
        times your share of what sells in a day. Nothing is bought here, so every unit sold pays for your time.
      </PageHeader>
      <FilterBar>
        <SearchInput value={query} onChange={setQuery} placeholder="Filter items or quests…" />
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="w-48" aria-label="Type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All types</SelectItem>
            {types.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.value} ({formatInt(option.count)})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Toggle id="farm-gathered" label="Hide crafted and vendor-sold" checked={gathered} onChange={setGathered} />
        <Toggle id="farm-sold" label="Sold in 24h" checked={sold} onChange={setSold} />
        <Toggle id="farm-steady" label="Hide downtrends" checked={steady} onChange={setSteady} />
        <CountNote count={rows.length} noun="item" />
      </FilterBar>
      <DataTable
        rows={rows}
        columns={columns}
        itemOf={(line) => line.row.item_id}
        initialSort={{ key: "day", dir: -1 }}
        minWidth={1290}
        emptyText="No item matches the filters."
      />
      <Hint className="mt-2">
        Which quest needs what comes from ForeverDB and is mostly Classic data, not confirmed in Forever. “Quest
        item” is the game's own item class and needs no known quest. Where an item drops is not in the data. Click
        a row to see the quests behind it.
      </Hint>
    </>
  )
}

type View = "quests" | "mobs"

/** Was sich zu sammeln lohnt - nach Quest-Items oder nach Gegnern. */
export function FarmPage() {
  const [view, setView] = usePersistent<View>("farm.view", "quests")
  return (
    <>
      <div className="mb-3">
        <Segmented
          label="What to farm"
          value={view}
          onChange={setView}
          options={[
            ["quests", "Quest items"],
            ["mobs", "Mobs"],
          ]}
        />
      </div>
      {view === "mobs" ? <MobFarm /> : <QuestFarm />}
    </>
  )
}
