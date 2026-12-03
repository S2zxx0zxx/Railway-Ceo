# RC-04 / PZ-12: owner premium artwork identity check

**Status: VERIFIED artifact identity for the recovered WEBP copies; BLOCKED catalog integration, exact original PNG provenance, engineering specifications, and release acceptance.** This is a private source-intake result, not an authorization to edit the roster or ship these files.

## Recovered artwork bytes

The owner selected all four as the highest-tier set, to sit at the bottom of the price-ascending catalog, and explicitly locked `95558` as the Horizon X master background. The identifiers below are artwork identifiers only. No model, internal revision, order among the four, price, traction, performance or physical operating spec has been inferred.

| Owner artwork identifier | Decoded image | Bytes | SHA-256 |
|---|---:|---:|---|
| `97533` | WEBP RGB, 1536 × 864 | 333,672 | `d1ad7df7e79ffd117dcc32db5825da52a4a2883a3c473f523fdfe369851ad415` |
| `97530` | WEBP RGB, 1536 × 864 | 302,848 | `30cc3bdebd96e03665ec9977c719d213e09cf8b5571e375e0c8305118ecd4840` |
| `95558` (locked Horizon X master) | WEBP RGB, 1536 × 874 | 304,814 | `0cb2a6592113f7c8be0b3ef318aad5e97a17a008df45aab3f9af5d7abcc82964` |
| `97532` | WEBP RGB, 1536 × 874 | 340,228 | `d3f945d25e78d5ca584428572116b0126fc4492f78594b2aefffcbfc94cce7cd` |

All six copies examined decoded fully. The four selected files are distinct by actual bytes; the base-name `95558.webp` and the other two recovered `95558` filename variations are exact byte aliases of the same WEBP. No resampling, retouching, conversion or deduplication of the user's originals was performed. A readback of the two exact attachments used to lock the Horizon X master identifies them as `95558(2).webp` and `95558(3).webp`, both the byte-identical uploads already hashed above, even though the chat called the image `95558.png`. The other three numbered selections also resolve to the matching same-conversation WEBP uploads. The received WEBPs, not an assumed PNG, are the authoritative reference bytes. A separately named PNG would be a different source until its derivation is verified. No upstream PNG-to-WEBP transformation was proved.

## Comparison and remaining gate

The private artifact manifest built for exact V6 source `7b67dd1c3a7213d1348c0b208e59ed4712f3b490` is byte-identical to the staged private manifest, SHA-256 `036fea1104f00563f71a733ec2c5f87f8cb84091f1886b070f52a82dc1c781cc`. Across 18 versioned catalog art entries, none of the four recovered hashes matches any of the 54 source, primary or fallback digests. This proves no exact match in that manifest; it does not rule out a visually similar independently transformed image, or other artifacts outside this manifest.

Existing tooling builds each manifest entry from an exact catalog model reference and indexed asset/source variants (`tools/private-play/finalize_manifest.mjs:21–45`). Its current staged rights are private-owner-play only (`tools/private-play/finalize_manifest.mjs:33–37`), not proof of release clearance for these four images; see `docs/railway/R46_ART_PROVENANCE.md`. The existing fictional roster in `src/rail/catalog/fictional-indian-roster.ts` is not evidence that one of these artwork files identifies or accurately represents any of its models.

Before catalog inclusion: bind each verified artwork identity to a named stable model ID and revision, reviewed source/license/use scope and original derivative provenance, owner-confirmed tier order, and an authoritative, separately reviewed specs/pricing contract. Preserve the locked `95558` scene, framing and lighting intention independently of catalog engineering. Do not replace existing catalog art, invent model bindings, quote external locomotive engineering data as fact, or mark RC-04 / PZ-12 accepted until these checks are satisfied.

No private media, Library references, raw files, or owner data are included in this document. No catalog source, game assets, or package changed.
