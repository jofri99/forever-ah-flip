"""Gegner und ihre Beute - die Grundlage der Mob-Farms.

Die Rohdaten sind zwei Abzuege von ForeverDB: je Gegner eine Zeile mit Level, Fundorten
und Beute (creature_details.jsonl) und die Liste der Instanzen (dungeons.jsonl). Daraus
entstehen zwei Tabellen:

    creatures        ein Gegner: Level, Rang, Zone, Instanz
    creature_drops   was er fallen laesst, mit Chance in Prozent

Wie bei Rezepten und Quests gelten dieselben Abfragen an zwei Stellen: die lokale
Datenbank legt die Tabellen fest an (schema.py), `publish` baut sie fuer einen Lauf.
Wer sie benutzt, stellt `foreverdb_creatures` und `foreverdb_dungeons` bereit, wie
`creatures_source` und `dungeons_source` sie lesen.

Eine Chance beruht entweder auf dem, was Spieler in Forever gesehen haben, oder auf
Classic. Das Erste traegt `confirmed`.
"""

from __future__ import annotations

from . import foreverdb_dump, store
from .config import Settings

# Ein Gegner mit Beute, wie /creatures/{id} ihn liefert, auf das beschraenkt, was das
# Modell braucht.
CREATURE_COLUMNS = (
    "id INTEGER, name VARCHAR, minLevel INTEGER, maxLevel INTEGER, rare BOOLEAN, rareElite BOOLEAN, "
    "boss BOOLEAN, instanceMapId INTEGER, "
    "locations STRUCT(uiMapId INTEGER, zone VARCHAR, x DOUBLE, y DOUBLE, seenInForever BOOLEAN)[], "
    "url VARCHAR, "
    "drops STRUCT(itemId INTEGER, name VARCHAR, chancePercent DOUBLE, source VARCHAR, kills INTEGER, "
    "droppedByCreatures INTEGER, worldDrop BOOLEAN)[]"
)
# Eine Instanz aus /dungeons. Ihre ID ist die Karten-ID, die an den Gegnern steht.
DUNGEON_COLUMNS = "id INTEGER, name VARCHAR, kind VARCHAR, players INTEGER"

# So beginnt die Quellenangabe von allem, was in Forever selbst gesehen wurde.
SEEN = "seen in WoW Forever%"


def _source(settings: Settings, file_name: str, columns: str) -> str | None:
    target = foreverdb_dump.dump_dir(settings) / file_name
    if not target.is_file() or target.stat().st_size == 0:
        return None
    # Der Abzug haengt Zeile um Zeile an: eine abgerissene letzte Zeile wird uebergangen.
    return (
        f"SELECT * FROM read_json('{store.sql_path(target)}', format = 'newline_delimited', "
        f"columns = {store.json_columns(columns)}, ignore_errors = true) "
        "WHERE id IS NOT NULL"
    )


def creatures_source(settings: Settings) -> str | None:
    """Die abgezogenen Gegner samt Beute als Abfrage, oder None, wenn es den Abzug nicht gibt."""
    return _source(settings, foreverdb_dump.CREATURE_DETAILS_FILE, CREATURE_COLUMNS)


def dungeons_source(settings: Settings) -> str | None:
    """Die Instanzen als Abfrage, oder None ohne Abzug."""
    return _source(settings, foreverdb_dump.DUNGEONS_FILE, DUNGEON_COLUMNS)


# Eine Zeile je Gegner. Als Zone gilt die, in der die meisten seiner Fundorte liegen;
# x und y sind deren Mitte. Viele Gegner haben gar keinen bekannten Fundort.
CREATURES_SELECT = """
WITH one AS (
    SELECT * FROM foreverdb_creatures
    QUALIFY row_number() OVER (PARTITION BY id ORDER BY len(drops) DESC NULLS LAST) = 1
),
spots AS (
    SELECT c.id, l.zone, count(*) AS n, avg(l.x) AS x, avg(l.y) AS y
    FROM one c, unnest(c.locations) AS t(l)
    WHERE l.zone IS NOT NULL
    GROUP BY c.id, l.zone
),
home AS (
    SELECT id, zone, x, y FROM spots
    QUALIFY row_number() OVER (PARTITION BY id ORDER BY n DESC, zone) = 1
)
SELECT c.id AS creature_id, c.name, c.minLevel AS min_level, c.maxLevel AS max_level,
       CASE WHEN coalesce(c.boss, false) THEN 'boss'
            WHEN coalesce(c.rare, false) OR coalesce(c.rareElite, false) THEN 'rare'
            ELSE 'normal' END AS rank,
       c.instanceMapId AS instance_map_id, d.name AS instance,
       h.zone, round(h.x, 1) AS x, round(h.y, 1) AS y,
       coalesce(len(c.locations), 0)::INTEGER AS spots, c.url
FROM one c
LEFT JOIN home h ON h.id = c.id
LEFT JOIN (SELECT id, any_value(name) AS name FROM foreverdb_dungeons GROUP BY id) d ON d.id = c.instanceMapId
"""

# Was ein Gegner fallen laesst. Nennt er ein Item zweimal, gilt die hoehere Chance.
# Setzt die Tabelle `creatures` voraus.
CREATURE_DROPS_SELECT = f"""
SELECT c.id AS creature_id, d.itemId AS item_id, max(d.chancePercent) AS chance,
       bool_or(coalesce(d.source LIKE '{SEEN}', false)) AS confirmed, max(d.kills) AS kills
FROM foreverdb_creatures c, unnest(c.drops) AS t(d)
WHERE d.itemId IS NOT NULL AND d.chancePercent > 0
  AND c.id IN (SELECT creature_id FROM creatures)
GROUP BY c.id, d.itemId
"""

# Tabelle -> Abfrage, die sie fuellt. Die Namen sind die aus schema.TABLES.
MODEL: dict[str, str] = {
    "creatures": CREATURES_SELECT,
    "creature_drops": CREATURE_DROPS_SELECT,
}


def model_sql(create: str) -> str:
    """Beide Tabellen fuer einen Lauf, z. B. mit "CREATE OR REPLACE TEMP TABLE"."""
    return "".join(f"{create} {name} AS {select};\n" for name, select in MODEL.items())
