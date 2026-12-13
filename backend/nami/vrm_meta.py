"""Read the licence ("meta") block of a VRM avatar file, without loading the model.

A VRM file is a binary glTF (GLB): a 12-byte header, then a JSON chunk, then a binary chunk.
The avatar's terms of use live in the JSON chunk:

- VRM 1.0: `extensions.VRMC_vrm.meta` (avatarPermission, commercialUsage, allowRedistribution,
  modification, creditNotation, allowExcessivelyViolentUsage, ...).
- VRM 0.x: `extensions.VRM.meta` (allowedUserName, commercialUssageName [sic], licenseName,
  violentUssageName, sexualUssageName, ...).

Field names and values were checked against the installed @pixiv/types-vrmc-vrm-1.0 and
@pixiv/types-vrm-0.0 type definitions (see docs/RESEARCH.md). We only *read* the licence and
turn it into plain-language warnings: the person importing decides, NAMI never edits the file.
"""

from __future__ import annotations

import json
import struct
from typing import Any

GLB_MAGIC = b"glTF"
JSON_CHUNK = 0x4E4F534A  # "JSON" little-endian
MAX_JSON_CHUNK = 32 * 1024 * 1024


class VrmError(ValueError):
    pass


def read_glb_json(head: bytes) -> dict[str, Any]:
    """Parse the JSON chunk from the start of a GLB file (`head` must include all of it)."""
    if len(head) < 20 or head[:4] != GLB_MAGIC:
        raise VrmError("That isn't a VRM file (VRM files are binary glTF, starting with 'glTF').")
    version, _total = struct.unpack_from("<II", head, 4)
    if version != 2:
        raise VrmError(f"Unsupported glTF version {version} (VRM needs glTF 2).")
    chunk_len, chunk_type = struct.unpack_from("<II", head, 12)
    if chunk_type != JSON_CHUNK:
        raise VrmError("The file's first chunk isn't JSON, so it isn't a valid VRM.")
    if chunk_len > MAX_JSON_CHUNK:
        raise VrmError("The file's model description is too big to be a normal VRM.")
    if len(head) < 20 + chunk_len:
        raise VrmError("The file is cut short.")
    try:
        data = json.loads(head[20 : 20 + chunk_len].decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise VrmError("The file's model description is broken.") from e
    if not isinstance(data, dict):
        raise VrmError("The file's model description is broken.")
    return data


def json_chunk_length(head: bytes) -> int | None:
    """How many bytes from the start are needed to read the JSON chunk (None if not a GLB)."""
    if len(head) < 20 or head[:4] != GLB_MAGIC:
        return None
    chunk_len, _ = struct.unpack_from("<II", head, 12)
    return 20 + chunk_len


def _s(v: Any, n: int = 200) -> str | None:
    return str(v)[:n] if isinstance(v, (str, int, float)) and str(v).strip() else None


def license_summary(gltf: dict[str, Any]) -> dict[str, Any]:
    """Plain summary + warnings. Raises VrmError when the file has no VRM block at all."""
    ext = gltf.get("extensions") or {}
    warnings: list[str] = []
    if isinstance(ext.get("VRMC_vrm"), dict):
        meta = ext["VRMC_vrm"].get("meta") or {}
        authors = meta.get("authors") if isinstance(meta.get("authors"), list) else []
        permission = {"onlyAuthor": "author_only", "onlySeparatelyLicensedPerson": "licensed_only",
                      "everyone": "everyone"}.get(meta.get("avatarPermission"), "author_only")
        commercial = {"personalNonProfit": "personal_non_profit", "personalProfit": "personal_profit",
                      "corporation": "corporation"}.get(meta.get("commercialUsage"), "personal_non_profit")
        redistribution = meta.get("allowRedistribution") is True
        modification = meta.get("modification") in ("allowModification", "allowModificationRedistribution")
        credit = meta.get("creditNotation", "required") != "unnecessary"
        out = {"vrm_version": "1.0", "title": _s(meta.get("name")),
               "author": _s(", ".join(str(a) for a in authors[:5])) if authors else None,
               "license_url": _s(meta.get("licenseUrl"), 400),
               "other_license_url": _s(meta.get("otherLicenseUrl"), 400)}
        if meta.get("allowExcessivelySexualUsage") is not True:
            warnings.append("No sexual content with this model.")
        if meta.get("allowExcessivelyViolentUsage") is not True:
            warnings.append("No excessively violent content with this model.")
    elif isinstance(ext.get("VRM"), dict):
        meta = ext["VRM"].get("meta") or {}
        permission = {"OnlyAuthor": "author_only", "ExplicitlyLicensedPerson": "licensed_only",
                      "Everyone": "everyone"}.get(meta.get("allowedUserName"), "author_only")
        commercial = "personal_profit" if meta.get("commercialUssageName") == "Allow" else "personal_non_profit"
        lic = meta.get("licenseName") or "Other"
        redistribution = lic in ("CC0", "CC_BY", "CC_BY_NC", "CC_BY_SA", "CC_BY_NC_SA", "CC_BY_ND", "CC_BY_NC_ND")
        modification = lic in ("CC0", "CC_BY", "CC_BY_NC", "CC_BY_SA", "CC_BY_NC_SA")
        credit = lic != "CC0"
        out = {"vrm_version": "0.x", "title": _s(meta.get("title")), "author": _s(meta.get("author")),
               "license_url": _s(meta.get("otherLicenseUrl"), 400) or _s(meta.get("otherPermissionUrl"), 400),
               "license_name": _s(lic)}
        if meta.get("sexualUssageName") != "Allow":
            warnings.append("No sexual content with this model.")
        if meta.get("violentUssageName") != "Allow":
            warnings.append("No excessively violent content with this model.")
    else:
        raise VrmError("This glTF file has no VRM data. Export it from VRoid Studio (or another VRM tool) as .vrm.")

    if permission == "author_only":
        warnings.insert(0, "Only the model's author may use it as an avatar. Import it only if you made it.")
    elif permission == "licensed_only":
        warnings.insert(0, "Only people the author licensed separately may use it. Import it only if you have that licence.")
    if commercial == "personal_non_profit":
        warnings.append("Personal, non-profit use only: fine in your own NAMI, not in anything that earns money "
                        "(paid streams, sold content).")
    if not redistribution:
        warnings.append("Don't share or upload the model file. Sharing a companion from NAMI never includes it.")
    if not modification:
        warnings.append("Don't edit the model.")
    if credit:
        warnings.append("Credit the author if you show it publicly.")
    out.update({"avatar_permission": permission, "commercial": commercial,
                "allows_redistribution": redistribution, "allows_modification": modification,
                "credit_required": credit, "warnings": warnings,
                "needs_confirmation": permission != "everyone"})
    return out
