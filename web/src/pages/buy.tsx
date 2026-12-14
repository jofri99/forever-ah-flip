import { useMemo, useState } from "react"
import { Copy } from "lucide-react"

import { GoldField, HorizonField } from "@/components/assumptions"
import { Hint, NameCell, ScoreMeter, Stat, Tag, WarnBadge } from "@/components/bits"
import { DataTable } from "@/components/data-table"
import type { DataColumn } from "@/components/data-table"
import { Count, Dash, Money, Profit } from "@/components/money"
import { Empty, FilterBar, LinkButton, NoLadder, PageHeader, Panel } from "@/components/page"
import { PanelRow } from "@/components/panel-row"
import { Button } from "@/components/ui/button"
import { useApp } from "@/lib/app"
import { BUY_MIN_SCORE, soundResets } from "@/lib/buylist"
import type { BuyPick } from "@/lib/buylist"
import { formatDateTime, formatDays, formatHours, formatInt, formatRatio, moneyText } from "@/lib/format"
import { refillsFast } from "@/lib/trade"

const TOP = 6
const Name = ({ children }: { children: string }) => <span className="truncate">{children}</span>
const units = (count: number) => `${formatInt(count)} unit${count === 1 ? "" : "s"}`

/**
 * Die Kaufliste: was sich jetzt zu kaufen lohnt, die besten zuerst, so weit das
 * Gold reicht - und daneben, was knapp nicht darauf steht und warum.
 */
export function BuyPage() {
  const app = useApp()
  const [copied, setCopied] = useState<string | null>(null)
  const { picks, shaky, unaffordable, cost, profit } = app.buy
  const resets = useMemo(
    () => soundResets(app.trades.resets, app.rows, app.a, app.levels),
    [app.trades.resets, app.rows, app.a, app.levels],
  )

  const columns = useMemo<DataColumn<BuyPick>[]>(
    () => [
      {
        key: "name",
        label: "Item",
        text: true,
        value: (pick) => app.name(pick.row.item_id),
        cell: (pick) => (
          <NameCell name={app.name(pick.row.item_id)}>
            {refillsFast(pick.row, app.levels) && <WarnBadge>Refills fast</WarnBadge>}
          </NameCell>
        ),
      },
      { key: "score", label: "Score", numeric: true, width: 90, value: (pick) => pick.score, cell: (pick) => <ScoreMeter value={pick.score} /> },
      { key: "units", label: "Buy", numeric: true, width: 80, value: (pick) => pick.plan.units, cell: (pick) => <Count value={pick.plan.units} /> },
      { key: "upTo", label: "Up to", numeric: true, width: 120, value: (pick) => pick.upTo, cell: (pick) => <Money value={pick.upTo} precise /> },
      { key: "cost", label: "Cost", numeric: true, width: 110, value: (pick) => pick.plan.cost, cell: (pick) => <Money value={pick.plan.cost} /> },
      { key: "next", label: "Next listing", numeric: true, width: 120, value: (pick) => pick.next, cell: (pick) => <Money value={pick.next} /> },
      { key: "target", label: "Usual", numeric: true, width: 110, value: (pick) => pick.plan.target, cell: (pick) => <Money value={pick.plan.target} /> },
      { key: "profit", label: "Profit", numeric: true, width: 110, value: (pick) => pick.plan.profit, cell: (pick) => <Profit value={pick.plan.profit} /> },
      {
        key: "days",
        label: "Sells in",
        numeric: true,
        width: 90,
        value: (pick) => pick.plan.days,
        cell: (pick) => (pick.plan.days == null ? <Dash /> : <>{formatDays(pick.plan.days)}</>),
      },
    ],
    [app],
  )

  if (app.ladder.size === 0) {
    return (
      <>
        <PageHeader title="Buy now" />
        <NoLadder />
      </>
    )
  }

  const asOf = formatDateTime(app.meta.live_snapshot ?? app.meta.last_snapshot)
  const copy = () => {
    const lines = picks.map(
      (pick) =>
        `${formatInt(pick.plan.units)} x ${app.name(pick.row.item_id)}  up to ${moneyText(pick.upTo)} each  (${moneyText(pick.plan.cost)})` +
        `  -> list at ${moneyText(pick.plan.target)}` +
        (pick.next != null ? `, next listing ${moneyText(pick.next)}` : ""),
    )
    const text = [`Buy now, listings as of ${asOf}`, ...lines, `Total: ${moneyText(cost)}`].join("\n")
    if (!navigator.clipboard?.writeText) return setCopied("Copying is not available here")
    navigator.clipboard.writeText(text).then(
      () => setCopied("Copied"),
      () => setCopied("Copying is blocked in this view"),
    )
  }

  return (
    <>
      <PageHeader title="Buy now">
        What the numbers say is worth buying right now, best buy score first, as far as your gold goes. Every line
        is an order: how many, up to which price, and what it should sell for. On the list is what scores{" "}
        {BUY_MIN_SCORE} or more and is not on a downtrend. The listings are from {asOf}: check in game that they
        are still there.
      </PageHeader>
      <FilterBar>
        <GoldField />
        <HorizonField />
        <Button variant="outline" onClick={copy} disabled={picks.length === 0}>
          <Copy aria-hidden />
          {copied ?? "Copy as text"}
        </Button>
      </FilterBar>
      <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
        <Stat label="To buy" sub={`score ${BUY_MIN_SCORE} or more`}>
          {formatInt(picks.length)} item{picks.length === 1 ? "" : "s"}
        </Stat>
        <Stat label="Gold it uses" sub={`of ${formatInt(app.a.gold)}g`}>
          <Money value={cost} />
        </Stat>
        <Stat label="Profit if everything sells" sub="at the usual price, after the 5% cut">
          <Profit value={picks.length ? profit : null} />
        </Stat>
      </div>
      <DataTable
        rows={picks}
        columns={columns}
        itemOf={(pick) => pick.row.item_id}
        initialSort={{ key: "score", dir: -1 }}
        minWidth={1100}
        emptyText={`Nothing scores ${BUY_MIN_SCORE} or more right now. Allowing more time to sell, or a larger share of sales, widens the list.`}
      />
      <Hint className="mt-2">
        Buy only what is still listed at or below “Up to”. “Next listing” is the cheapest one you leave behind: list
        just under it for a quick sale, or at the usual price if you can wait. Double-click a row for the full
        breakdown.
      </Hint>

      <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] items-start gap-3.5">
        {shaky.length > 0 && (
          <Panel
            title="Sliding prices"
            count={shaky.length}
            sub="Good score, but the daily price has been falling: not steadily enough to call it a downtrend, too much for a clean buy."
          >
            {shaky.slice(0, TOP).map((pick) => (
              <PanelRow
                key={pick.row.item_id}
                itemId={pick.row.item_id}
                title={
                  <>
                    <Name>{app.name(pick.row.item_id)}</Name>
                    <Tag solid>Score {pick.score}</Tag>
                  </>
                }
                value={<Money value={pick.plan.profit} />}
                detail={`Falling about ${formatRatio(-(pick.row.trend_pct_day ?? 0))}% a day, ${Math.round((pick.row.trend_fit ?? 0) * 100)}% of day pairs · ${units(pick.plan.units)} up to ${moneyText(pick.upTo)}`}
              />
            ))}
          </Panel>
        )}

        {unaffordable.length > 0 && (
          <Panel title="No gold left for" count={unaffordable.length} sub="Good score, but the list above already uses your gold.">
            {unaffordable.slice(0, TOP).map((pick) => (
              <PanelRow
                key={pick.row.item_id}
                itemId={pick.row.item_id}
                title={
                  <>
                    <Name>{app.name(pick.row.item_id)}</Name>
                    <Tag solid>Score {pick.score}</Tag>
                  </>
                }
                value={<Money value={pick.plan.profit} />}
                detail={`${units(pick.plan.units)} up to ${moneyText(pick.upTo)} · costs ${moneyText(pick.plan.cost)}`}
              />
            ))}
          </Panel>
        )}

        <Panel
          title="Resets that pass a strict check"
          count={resets.length}
          action={<LinkButton onClick={() => app.go("reset")}>All resets →</LinkButton>}
          sub="Workable on the numbers, the price steady and not sliding, and earlier resets of the item held long enough to sell. Smaller and riskier than the list above, and not counted against your gold."
        >
          {resets.slice(0, TOP).map((plan) => {
            const row = app.rows.get(plan.itemId)
            return (
              <PanelRow
                key={plan.itemId}
                itemId={plan.itemId}
                title={<Name>{app.name(plan.itemId)}</Name>}
                value={<Money value={plan.profit} />}
                detail={
                  `${units(plan.units)} up to ${moneyText(plan.rows[plan.rows.length - 1].price)} (${moneyText(plan.cost)}) · relist at ${moneyText(plan.target)}` +
                  (row?.resets_seen && row.reset_hold_hours != null ? ` · earlier resets held ${formatHours(row.reset_hold_hours)}` : "")
                }
              />
            )
          })}
          {resets.length === 0 && <Empty>No reset passes the check right now.</Empty>}
        </Panel>
      </div>
    </>
  )
}
