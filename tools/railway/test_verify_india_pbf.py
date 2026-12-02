"""Identity gate tests for dated local PBF files."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from verify_india_pbf import digest, parse_sidecar, verify


class VerifyIndiaPbfTests(unittest.TestCase):
    def test_exact_sidecar(self):
        self.assertEqual(parse_sidecar(b"a" * 32 + b"  india-261130.osm.pbf\n",
                                       "india-261130.osm.pbf"), "a" * 32)
        with self.assertRaises(ValueError):
            parse_sidecar(b"a" * 32 + b"  india-latest.osm.pbf\n",
                          "india-261130.osm.pbf")

    def test_byte_mutation_fails_identity(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "india-261130.osm.pbf"
            path.write_bytes(b"example-source")
            expected = digest(path, "md5")
            self.assertTrue(verify(path, expected)["checksumMatch"])
            path.write_bytes(b"changed-source")
            self.assertFalse(verify(path, expected)["checksumMatch"])

    def test_wrong_name_rejected(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "india-latest.osm.pbf"
            path.write_bytes(b"x")
            with self.assertRaises(ValueError):
                verify(path, digest(path, "md5"))


if __name__ == "__main__":
    unittest.main()
