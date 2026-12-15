"""Write the ledger and its audit in the caller's stock transaction."""
from backend.models import StockAudit, StockMovement


def record_movement(db, uid, stock, delta, kind, notes, *, purchase=None, extraction=None, occurred_at=None):
    movement = StockMovement(
        stock_id=stock.id, quantity_changed=delta, action_type=kind, notes=notes[:255]
    )
    if occurred_at is not None:
        movement.created_at = occurred_at
    db.add(movement)
    db.flush()
    db.add(StockAudit(
        movement_id=movement.id, user_id=uid, purchase_key=purchase, extraction_id=extraction,
        before_g=stock.current_quantity - delta, after_g=stock.current_quantity,
        opened=stock.is_opened,
    ))
    return movement.id
