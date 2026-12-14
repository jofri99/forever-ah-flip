"""Quests und die Items, die sie verlangen - die Grundlage der Farm-Ansicht.

Die Rohdaten sind der Abzug der Quest-Liste von ForeverDB (quests.jsonl, eine Zeile
je Quest). Daraus entstehen zwei Tabellen:

    quests        eine Quest: Name, Level, Fraktion, Zone
    quest_items   die Items einer Quest: was sie verlangt (objective) und was
                  sie beginnt (starts), mit Stueckzahl

Wie beim Herstellen gelten dieselben Abfragen an zwei Stellen: die lokale Datenbank
legt die Tabellen fest an (schema.py), `publish` baut sie fuer einen Lauf. Wer sie
benutzt, stellt `foreverdb_quests` bereit, wie `quests_source` es liest.

Das meiste davon stammt aus Classic und ist in Forever nicht bestaetigt. Was dort
gesehen wurde, traegt `confirmed`.
"""

from __future__ import annotations

from . import foreverdb_dump, store
from .config import Settings

# Eine Quest, wie /quests sie liefert, auf das beschraenkt, was das Modell braucht.
QUEST_COLUMNS = (
    "id INTEGER, name VARCHAR, level INTEGER, requiredLevel INTEGER, side VARCHAR, category VARCHAR, "
    "zone STRUCT(n VARCHAR), notImplemented BOOLEAN, "
    'starts STRUCT("type" VARCHAR, id INTEGER, source VARCHAR), '
    'objectives STRUCT("type" VARCHAR, id INTEGER, name VARCHAR, count INTEGER, source VARCHAR)[], '
    "url VARCHAR"
)

# So beginnt die Quellenangabe von allem, was in Forever selbst gesehen wurde.
SEEN = "seen in WoW Forever%"


def quests_source(settings: Settings) -> str | None:
    """Die abgezogenen Quests als Abfrage, oder None, wenn es den Abzug nicht gibt."""
    target = foreverdb_dump.dump_dir(settings) / foreverdb_dump.QUESTS_FILE
    if not target.is_file() or target.stat().st_size == 0:
        return None
    return (
        f"SELECT * FROM read_json('{store.sql_path(target)}', format = 'newline_delimited', "
        f"columns = {store.json_columns(QUEST_COLUMNS)}, ignore_errors = true) "
        "WHERE id IS NOT NULL"
    )


# Eine Zeile je Quest. Was das Spiel nicht umgesetzt hat, bleibt draussen.
QUESTS_SELECT = """
SELECT id AS quest_id, name, level, requiredLevel AS required_level, side,
       coalesce(zone.n, nullif(category, '')) AS zone, url
FROM foreverdb_quests
WHERE NOT coalesce(notImplemented, false)
QUALIFY row_number() OVER (PARTITION BY id ORDER BY name) = 1
"""

# Was eine Quest verlangt und womit sie beginnt. Nennt sie ein Item zweimal, gilt
# die groessere Menge. Setzt die Tabelle `quests` voraus.
QUEST_ITEMS_SELECT = f"""
SELECT quest_id, item_id, role, max(count) AS count, bool_or(confirmed) AS confirmed
FROM (
    SELECT q.id AS quest_id, o.id AS item_id, 'objective' AS role,
           greatest(coalesce(o.count, 1), 1) AS count,
           coalesce(o.source LIKE '{SEEN}', false) AS confirmed
    FROM foreverdb_quests q, unnest(q.objectives) AS t(o)
    WHERE o."type" = 'item' AND o.id IS NOT NULL
    UNION ALL
    SELECT q.id, q.starts.id, 'starts', 1, coalesce(q.starts.source LIKE '{SEEN}', false)
    FROM foreverdb_quests q
    WHERE q.starts."type" = 'item' AND q.starts.id IS NOT NULL
)
WHERE quest_id IN (SELECT quest_id FROM quests)
GROUP BY quest_id, item_id, role
"""

# Tabelle -> Abfrage, die sie fuellt. Die Namen sind die aus schema.TABLES.
MODEL: dict[str, str] = {
    "quests": QUESTS_SELECT,
    "quest_items": QUEST_ITEMS_SELECT,
}


def model_sql(create: str) -> str:
    """Beide Tabellen fuer einen Lauf, z. B. mit "CREATE OR REPLACE TEMP TABLE"."""
    return "".join(f"{create} {name} AS {select};\n" for name, select in MODEL.items())
