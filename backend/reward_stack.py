"""Build one server-owned stack from distinct, already authorized grants."""


import json
from pathlib import Path

RULES = json.loads((Path(__file__).resolve().parents[1] / 'frontend/case-rules.json').read_text())
# Keep existing equipment addresses even as storage grows.
SLOT_LIMIT = RULES['storage'] + 12
STORAGE = (*range(40), *range(52, SLOT_LIMIT))


def choice_tiers(opened):
    rules = RULES['choiceTiers']
    due = max((int(n) for n in rules if (opened + 1) % int(n) == 0), default=0)
    return rules.get(str(due), ())


def grant_copy(previous, item, grant_id, now):
    if not previous:
        return {"item": item, "claim": grant_id, "at": now, "copies": 1}
    if previous["item"] != item:
        raise ValueError("Different items must occupy different slots")
    grants = previous.get("extraGrants", {})
    if grant_id == previous["claim"] or grant_id in grants:
        return previous
    return {**previous, "extraGrants": {**grants, grant_id: True},
            "copies": previous.get("copies", 1) + 1}


def stacks(row):
    """The original starter remains at the root for backward compatibility."""
    return [row, *row.get("extras", {}).values()] if row else []


def grant_item(row, item, grant_id, now):
    """Apply a trusted grant exactly once, without changing equipped positions."""
    existing = stacks(row)
    if any(grant_id == x["claim"] or grant_id in x.get("extraGrants", {}) for x in existing):
        return row
    if not row or row["item"] == item:
        return grant_copy(row, item, grant_id, now)
    extras = dict(row.get("extras", {}))
    if item in extras:
        extras[item] = grant_copy(extras[item], item, grant_id, now)
    else:
        taken = {x.get("slot", 0) for x in existing}
        slot = next((i for i in STORAGE if i not in taken), None)
        if slot is None:
            raise ValueError("Chest full")
        extras[item] = dict(grant_copy(None, item, grant_id, now), slot=slot)
    return dict(row, extras=extras)


def move_stack(row, claim, slot):
    """Move or swap complete stacks in one write."""
    from copy import deepcopy
    if not row or not 0 <= slot < SLOT_LIMIT:
        return row
    updated = deepcopy(row)
    entries = stacks(updated)
    source = next((x for x in entries if x["claim"] == claim), None)
    if source is None or source.get("slot", 0) == slot:
        return row
    target = next((x for x in entries if x.get("slot", 0) == slot), None)
    if target:
        target["slot"] = source.get("slot", 0)
    source["slot"] = slot
    return updated
