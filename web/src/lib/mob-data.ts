import { useEffect, useState } from "react"

import { useApp } from "./app"
import { loadMobs } from "./data"
import type { MobData } from "./data"

export type MobState =
  | { status: "none" } // dieser Build hat keinen Abzug der Gegner
  | { status: "loading" }
  | { status: "ready"; data: MobData }
  | { status: "error"; message: string }

/**
 * Gegner und Beute. Die Dateien sind groesser als alles andere ausser dem Verlauf und
 * werden erst geholt, wenn eine Ansicht sie braucht - danach bleiben sie im Speicher.
 */
export function useMobs(): MobState {
  const { meta } = useApp()
  const available = meta.mobs != null
  const [state, setState] = useState<MobState>(available ? { status: "loading" } : { status: "none" })

  useEffect(() => {
    if (!available) return
    let cancelled = false
    loadMobs(meta)
      .then((data) => {
        if (!cancelled) setState({ status: "ready", data })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: "error", message: error instanceof Error ? error.message : String(error) })
      })
    return () => {
      cancelled = true
    }
  }, [meta, available])

  return state
}
