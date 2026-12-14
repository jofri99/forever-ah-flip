import type { ReactNode } from "react"

import { useApp } from "@/lib/app"

/**
 * Eine Zeile in einer Karte: links was, rechts was es bringt, darunter woraus sich
 * das ergibt. Ein Klick waehlt das Item, ein Doppelklick oeffnet seine Seite.
 */
export function PanelRow({
  itemId,
  title,
  value,
  detail,
}: {
  itemId: number
  title: ReactNode
  value: ReactNode
  detail: string
}) {
  const { route, select, open } = useApp()
  return (
    <button
      type="button"
      onClick={() => select(itemId)}
      onDoubleClick={() => open(itemId)}
      className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-0.5 border-t px-3.5 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none ${
        route.id === itemId ? "bg-muted shadow-[inset_2px_0_0_var(--foreground)]" : ""
      }`}
    >
      <span className="flex min-w-0 items-center gap-1.5 font-medium">{title}</span>
      <span className="text-right font-semibold tabular-nums">{value}</span>
      <span className="col-span-2 truncate text-xs text-muted-foreground">{detail}</span>
    </button>
  )
}
