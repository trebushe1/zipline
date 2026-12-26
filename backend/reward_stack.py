"""Build one server-owned stack from distinct, already authorized grants."""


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
