"""Small framing fixtures for the bounded PBF source inventory."""
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import unittest
import zlib

from inventory_india_pbf import inventory


def _varint(value):
    data = bytearray()
    while value >= 128:
        data.append((value & 127) | 128)
        value >>= 7
    return bytes(data + bytes([value]))


def _field(number, value):
    return _varint(number << 3 | 2) + _varint(len(value)) + value


def _number(number, value):
    return _varint(number << 3) + _varint(value)


def _block(kind, raw):
    payload = _number(2, len(raw)) + _field(3, zlib.compress(raw))
    header = _field(1, kind.encode()) + _number(3, len(payload))
    return struct.pack(">I", len(header)) + header + payload


class InventoryTests(unittest.TestCase):
    def test_counts_dense_nodes_ways_and_relations(self):
        dense = _field(1, b"\x01\x02")
        group = _field(2, dense) + _field(3, b"") + _field(4, b"")
        data = _field(2, group)
        with TemporaryDirectory() as folder:
            path = Path(folder) / "sample.osm.pbf"
            path.write_bytes(_block("OSMHeader", b"") + _block("OSMData", data))
            result = inventory(path)
            self.assertEqual((result["nodes"], result["ways"], result["relations"]), (2, 1, 1))

    def test_rejects_corrupt_payload(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "sample.osm.pbf"
            raw = bytearray(_block("OSMHeader", b"") + _block("OSMData", b""))
            raw[-1] ^= 0xFF
            path.write_bytes(raw)
            with self.assertRaises((ValueError, zlib.error)):
                inventory(path)


if __name__ == "__main__":
    unittest.main()
