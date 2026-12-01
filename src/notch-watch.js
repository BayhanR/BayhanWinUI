// Pure helpers for keeping the shaped top notch from staying stuck open when the
// pointer leaves or focus is elsewhere.

function isCursorInsideNotch(cursor, winBounds, shapeBox, drawerBounds = null, drawerHovered = false, pad = 4) {
  if (!cursor || !winBounds) return false;
  const box = shapeBox && Number.isFinite(shapeBox.width) && Number.isFinite(shapeBox.height)
    ? shapeBox
    : { x: 0, y: 0, width: winBounds.width, height: winBounds.height };
  const left = winBounds.x + box.x - pad;
  const top = winBounds.y + (box.y || 0) - pad;
  const right = winBounds.x + box.x + box.width + pad;
  const bottom = winBounds.y + (box.y || 0) + box.height + pad;
  if (cursor.x >= left && cursor.x <= right && cursor.y >= top && cursor.y <= bottom) return true;
  if (drawerBounds && Number.isFinite(drawerBounds.width) && Number.isFinite(drawerBounds.height)) {
    if (drawerHovered) return true;
    if (cursor.x >= drawerBounds.x - pad && cursor.x <= drawerBounds.x + drawerBounds.width + pad &&
        cursor.y >= drawerBounds.y - pad && cursor.y <= drawerBounds.y + drawerBounds.height + pad) {
      return true;
    }
  }
  return false;
}

function shouldCloseOnLeave({ permsCount = 0, hasFocus = false, isEditable = false } = {}) {
  return !permsCount && !(hasFocus && isEditable);
}

module.exports = { isCursorInsideNotch, shouldCloseOnLeave };
