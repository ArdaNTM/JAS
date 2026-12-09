"""Portable, bounded proof of selected head/hair fitting status."""
from __future__ import annotations

STATE="aura_haircraft_attachment_status"
REASON="aura_haircraft_attachment_reason"
FIT="aura_haircraft_attachment"
PROFILE="saca-yapisan-kilavuz-1"
FALLBACK="Saç biçimi korundu; yeni yerleşim geometri sınırını aştı."


def hair_fit_receipt(rig) -> dict | None:
    status=rig.get(STATE)
    reason=rig.get(REASON)
    fit=rig.get(FIT)
    # Earlier archived faces have no status marker. The fitted geometry marker
    # already existed in a historical version; do not make those files unreadable.
    if status is None and reason is None:
        return None
    if status=="uygulandi" and fit==PROFILE and reason in (None,""):
        return {"surum":1,"durum":"uygulandi"}
    if status=="kaynak-korundu" and fit is None and reason=="geometri-siniri":
        return {"surum":1,"durum":"kaynak-korundu","neden":"geometri-siniri"}
    raise ValueError("Saç yerleşimi sonucu gerçek portre işaretiyle eşleşmiyor.")


def verify_hair_fit_receipt(row,rig) -> dict | None:
    actual=hair_fit_receipt(rig)
    if actual is None:
        if "local_hair_attachment" in row:
            raise ValueError("Saç yerleşimi kaydının gerçek ağ işareti eksik.")
        return None
    stored=row.get("local_hair_attachment")
    if ("local_face_craft" not in row or type(stored) is not dict or
        type(stored.get("surum")) is not int or stored!=actual):
        raise ValueError("Saç yerleşimi kaydı onaylı ayrıntılı portreyle eşleşmiyor.")
    return actual
