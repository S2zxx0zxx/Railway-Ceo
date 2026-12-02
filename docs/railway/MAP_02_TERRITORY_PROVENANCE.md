# MAP-02 territory provenance correction

The original DST self-certification evidence is recorded in MAP_02_DST_CERTIFICATE_EVIDENCE.json.
Owner supplied a Survey of India nationwide administrative boundary RAR (upload metadata:
202548037 bytes). Acquisition is recorded, not archive acceptance. No byte-level inspection,
license decision, inland territorial suitability or actual spatial output is claimed.

The extractor now requires `componentMembers` in the private territory manifest, mapping
each of .shp/.shx/.dbf/.prj to its exact member path in one original ZIP/RAR layer.
It verifies the original archive hash and streams each selected member, comparing its
size and SHA-256 against the extracted local component and the declared hash.
An existing output cannot be reused without matching archive identity and member mapping.
No extraction to disk is performed by this verifier. RAR support requires a locally
verified rarfile installation and configured decompression backend. Missing support blocks.
Test the full RAR integrity locally separately; selected-member validation is not a full
archive test. Review source rights, CRS, geometry, inland suitability and compliance
independently; do not set reviewed/rights flags from this check alone.

Execution is restricted to the approved private India workspace. No actual rail or
boundary geometry, source archive, certificate, personal identifiers or private manifest
may be committed or processed in hosted CI. Synthetic ZIP tests only.
MAP-02 through MAP-05 remain unaccepted until actual local evidence satisfies their gates.
