import hashlib
from pathlib import Path
import tempfile
import unittest
import zipfile
from verify_india_rail_input import verify_archive, digest

class IntakeTests(unittest.TestCase):
    def fixture(self, root, extra=False):
        path = Path(root) / "fixture.zip"
        with zipfile.ZipFile(path, "w") as z:
            for name, data in [("railways.gpkg", b"synthetic"), ("README.txt", b"fixture"),
                               ("metadata.json", b"{}"), ("config.yaml", b"fixture")]:
                z.writestr(name, data)
            if extra:
                z.writestr("../extra", b"unsafe")
        expected = {"bytes": path.stat().st_size, "sha256": digest(path),
                    "member": "railways.gpkg", "memberBytes": 9}
        registry = {"metadataSha256": hashlib.sha256(b"{}").hexdigest(),
                    "configSha256": hashlib.sha256(b"fixture").hexdigest()}
        return path, expected, registry

    def test_identity(self):
        with tempfile.TemporaryDirectory() as root:
            path, expected, registry = self.fixture(root)
            self.assertEqual(verify_archive(path, expected, registry)["identity"], "PASS")

    def test_changed_archive(self):
        with tempfile.TemporaryDirectory() as root:
            path, expected, registry = self.fixture(root)
            expected["sha256"] = "0" * 64
            with self.assertRaisesRegex(ValueError, "Archive identity"):
                verify_archive(path, expected, registry)

    def test_unexpected_member(self):
        with tempfile.TemporaryDirectory() as root:
            path, expected, registry = self.fixture(root, True)
            with self.assertRaisesRegex(ValueError, "archive members"):
                verify_archive(path, expected, registry)

    def test_changed_metadata(self):
        with tempfile.TemporaryDirectory() as root:
            path, expected, registry = self.fixture(root)
            registry["metadataSha256"] = "0" * 64
            with self.assertRaisesRegex(ValueError, "Metadata identity"):
                verify_archive(path, expected, registry)

if __name__ == "__main__":
    unittest.main()
