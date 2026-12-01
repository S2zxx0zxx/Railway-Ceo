"""MAP-03: reference-backed station normalization for reviewed source records.

No source acquisition, territorial approval, coordinate snapping, inferred track
connections or topology creation. The caller must first screen the source and
supply independently verified same-snapshot node/way and station-link evidence.
This module checks structural/reference consistency; it cannot certify the input.
"""
from collections import Counter, defaultdict
from dataclasses import dataclass
import math
import sqlite3
from india_rail_attribute_intake import alias_key, stable_station_id

MAX_ITEMS = 250_000
MAX_REFS = 20_000
MAX_TOTAL_REFS = 4_000_000
MAX_ALIASES = 16


@dataclass(frozen=True)
class StationCandidate:
    source_id: str
    point: tuple[float, float]
    names: tuple[str, ...]


@dataclass(frozen=True)
class TrackNode:
    source_id: str
    point: tuple[float, float]


@dataclass(frozen=True)
class TrackWay:
    source_id: str
    node_refs: tuple[str, ...]


@dataclass(frozen=True)
class ReviewedLink:
    station_source_id: str
    node_source_id: str
    evidence_id: str  # independently reviewed station-specific relation/reference


@dataclass(frozen=True)
class Station:
    id: str
    source_ids: tuple[str, ...]
    anchor_node_id: str
    anchor_point: tuple[float, float]
    aliases: tuple[str, ...]


def _point(value):
    if (type(value) is not tuple or len(value) != 2 or
            any(type(v) not in (float, int) for v in value)):
        raise ValueError("invalid point")
    x, y = value
    if not (-180 <= x <= 180 and -90 <= y <= 90):
        raise ValueError("invalid coordinate range")
    if not all(math.isfinite(v) for v in value):
        raise ValueError("nonfinite point")
    return (float(x), float(y))


def _id(value, kind=None):
    stable_station_id(value)
    if kind and not value.startswith(kind + "/"):
        raise ValueError("incorrect source object type")
    return value


def _bounded(items):
    if not isinstance(items, (tuple, list)) or len(items) > MAX_ITEMS:
        raise ValueError("bounded reviewed input required")
    return items


def _unique(items, expected_type, validate):
    grouped = {}
    conflicts = set()
    sizes = Counter()
    for item in _bounded(items):
        if type(item) is not expected_type:
            raise ValueError("unexpected reviewed record")
        validate(item)
        key = item.source_id
        sizes[key] += 1
        if key in grouped:
            if grouped[key] != item:
                conflicts.add(key)
        else:
            grouped[key] = item
    for key in conflicts:
        grouped.pop(key)
    duplicates = sum(sizes[key] - 1 for key in grouped)
    return grouped, conflicts, duplicates


def normalize_reviewed_stations(*, source_snapshot, reference_snapshot,
                                stations, nodes, ways, links=(), groups=()):
    """Return normalized rows, source-ID crosswalk and aggregate diagnostics.

    Input station points must be reviewed points of the original geometry
    (a polygon representative point is computed upstream, never here).
    Group tuples are reviewed (canonical source ID, tuple of member source IDs).
    Existing station IDs are not rewritten automatically; crosswalk is explicit.
    A group is accepted only if each member independently resolves to the same
    existing track node. Distinct valid anchors are quarantined for review.
    """
    if not isinstance(source_snapshot, str) or not source_snapshot or source_snapshot != reference_snapshot:
        raise ValueError("source/reference snapshot mismatch")
    def station_check(s):
        _id(s.source_id)
        _point(s.point)
        if type(s.names) is not tuple or len(s.names) > MAX_ALIASES or any(type(n) is not str for n in s.names):
            raise ValueError("invalid station names")
    def node_check(n):
        _id(n.source_id, "node")
        _point(n.point)
    def way_check(w):
        _id(w.source_id, "way")
        if type(w.node_refs) is not tuple or not 2 <= len(w.node_refs) <= MAX_REFS:
            raise ValueError("invalid way references")
        for n in w.node_refs:
            _id(n, "node")
    st, st_conflicts, dup = _unique(stations, StationCandidate, station_check)
    nd, nd_conflicts, node_dup = _unique(nodes, TrackNode, node_check)
    ws, way_conflicts, way_dup = _unique(ways, TrackWay, way_check)
    counts = Counter(exact_station_duplicates=dup, conflicting_station_ids=len(st_conflicts),
                     exact_node_duplicates=node_dup, conflicting_node_ids=len(nd_conflicts),
                     exact_way_duplicates=way_dup, conflicting_way_ids=len(way_conflicts))
    track_nodes = set()
    total_refs = 0
    for way in ws.values():
        total_refs += len(way.node_refs)
        if total_refs > MAX_TOTAL_REFS:
            raise ValueError("track reference budget exceeded")
        if len(set(way.node_refs)) < 2 or any(n not in nd for n in way.node_refs):
            counts["unresolved_ways"] += 1
            continue
        track_nodes.update(way.node_refs)
    by_station = defaultdict(set)
    broken_links = set()
    for link in _bounded(links):
        if type(link) is not ReviewedLink:
            raise ValueError("invalid reviewed link")
        _id(link.station_source_id)
        _id(link.node_source_id, "node")
        _id(link.evidence_id, "relation")
        if link.station_source_id not in st or link.node_source_id not in track_nodes:
            broken_links.add(link.station_source_id)
            counts["unresolved_links"] += 1
        else:
            by_station[link.station_source_id].add(link.node_source_id)
    memberships = {}
    group_specs = {}
    for group in _bounded(groups):
        if type(group) is not tuple or len(group) != 2:
            raise ValueError("invalid reviewed group")
        canonical, members = group
        _id(canonical)
        if (type(members) is not tuple or not 2 <= len(members) <= MAX_REFS
                or canonical not in members or len(set(members)) != len(members)):
            raise ValueError("invalid group membership")
        if canonical in group_specs:
            raise ValueError("duplicate group")
        for sid in members:
            _id(sid)
            if sid in memberships:
                raise ValueError("overlapping reviewed groups")
            memberships[sid] = canonical
        group_specs[canonical] = tuple(sorted(members))
    for sid in st:
        if sid not in memberships:
            group_specs[sid] = (sid,)
    resolved = {}
    for sid, record in sorted(st.items()):
        if sid in broken_links:
            counts["station_unresolved_reference"] += 1
            continue
        candidates = set(by_station.get(sid, ()))
        if sid in track_nodes:
            if _point(record.point) != _point(nd[sid].point):
                counts["station_node_coordinate_mismatch"] += 1
                continue
            candidates.add(sid)
        if len(candidates) != 1:
            counts["station_no_anchor" if not candidates else "station_ambiguous_anchor"] += 1
            continue
        resolved[sid] = next(iter(candidates))
    result, crosswalk = [], {}
    for canonical, members in sorted(group_specs.items()):
        if any(sid not in resolved for sid in members):
            counts["unresolved_station_groups"] += 1
            continue
        anchors = {resolved[sid] for sid in members}
        if len(anchors) != 1:
            counts["conflicting_group_anchors"] += 1
            continue
        aliases = tuple(sorted({a for sid in members for name in st[sid].names
                               if (a := alias_key(name))}))
        if not aliases:
            counts["unnamed_station_groups"] += 1
            continue
        anchor = next(iter(anchors))
        station = Station(stable_station_id(canonical), members, anchor, _point(nd[anchor].point), aliases)
        result.append(station)
        for sid in members:
            crosswalk[stable_station_id(sid)] = station.id
    counts["normalized_station_groups"] = len(result)
    counts["resolved_source_station_ids"] = len(crosswalk)
    counts["unresolved_source_station_ids"] = len(st) + len(st_conflicts) - len(crosswalk)
    return tuple(result), dict(sorted(crosswalk.items())), dict(sorted(counts.items()))


class ReviewedStationIndex:
    """SQLite indexed exact-name and spatial lookup; no full-country UI scan.

    An R-tree stores only accepted anchor positions, not national track geometry.
    Use a private connection and caller-controlled lifetime. No network access.
    """
    def __init__(self, rows):
        self._db = sqlite3.connect(":memory:")
        try:
            self._db.executescript("""
              CREATE TABLE station(pk INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL,
                                   lon REAL NOT NULL, lat REAL NOT NULL);
              CREATE VIRTUAL TABLE spatial USING rtree(pk,minx,maxx,miny,maxy);
              CREATE TABLE alias(key TEXT NOT NULL, pk INTEGER NOT NULL,
                                 PRIMARY KEY(key,pk));
            """)
            with self._db:
                for row in _bounded(rows):
                    if type(row) is not Station:
                        raise ValueError("normalized station required")
                    x, y = _point(row.anchor_point)
                    pk = self._db.execute("INSERT INTO station(id,lon,lat) VALUES (?,?,?)", (row.id,x,y)).lastrowid
                    self._db.execute("INSERT INTO spatial VALUES (?,?,?,?,?)", (pk,x,x,y,y))
                    self._db.executemany("INSERT INTO alias VALUES (?,?)", [(a,pk) for a in row.aliases])
        except BaseException:
            self._db.close()
            raise

    @staticmethod
    def _limit(limit):
        if type(limit) is not int or not 1 <= limit <= 500:
            raise ValueError("invalid result limit")
        return limit

    def exact_name(self, name, limit=100):
        limit = self._limit(limit)
        key = alias_key(name)
        if not key:
            return ()
        return tuple(r[0] for r in self._db.execute(
            "SELECT station.id FROM alias JOIN station USING(pk) WHERE key=? ORDER BY station.id LIMIT ?",
            (key,limit)))

    def bbox(self, west, south, east, north, limit=100):
        west,south = _point((west,south))
        east,north = _point((east,north))
        if west > east or south > north:
            raise ValueError("invalid bounds")
        # R-tree coordinates round outwards; precise table coordinates recheck.
        return tuple(r[0] for r in self._db.execute(
            "SELECT station.id FROM spatial JOIN station USING(pk) "
            "WHERE maxx>=? AND minx<=? AND maxy>=? AND miny<=? "
            "AND lon>=? AND lon<=? AND lat>=? AND lat<=? ORDER BY station.id LIMIT ?",
            (west,east,south,north,west,east,south,north,self._limit(limit))))

    def close(self):
        self._db.close()
