const test = require("node:test");
const assert = require("node:assert");
const { isCursorInsideNotch, shouldCloseOnLeave } = require("../src/notch-watch");

const winBounds = { x: 624, y: 0, width: 672, height: 270 };
const shapeBox = { x: 16, y: 0, width: 640, height: 156 };

test("cursor inside shaped notch bounds stays open", () => {
  assert.strictEqual(isCursorInsideNotch({ x: 960, y: 80 }, winBounds, shapeBox), true);
  assert.strictEqual(isCursorInsideNotch({ x: 640, y: 0 }, winBounds, shapeBox), true);
});

test("cursor outside shaped notch bounds triggers leave", () => {
  assert.strictEqual(isCursorInsideNotch({ x: 500, y: 80 }, winBounds, shapeBox), false);
  assert.strictEqual(isCursorInsideNotch({ x: 960, y: 200 }, winBounds, shapeBox), false);
});

test("cursor inside open notification drawer counts as inside", () => {
  const drawer = { x: 1292, y: 6, width: 320, height: 310 };
  assert.strictEqual(isCursorInsideNotch({ x: 1400, y: 120 }, winBounds, shapeBox, drawer, false), true);
  assert.strictEqual(isCursorInsideNotch({ x: 1700, y: 120 }, winBounds, shapeBox, drawer, true), false);
  assert.strictEqual(isCursorInsideNotch({ x: 1700, y: 120 }, winBounds, shapeBox, drawer, false), false);
});

test("shouldCloseOnLeave blocks only when permission pending or actively editing input", () => {
  assert.strictEqual(shouldCloseOnLeave({ permsCount: 0, hasFocus: false, isEditable: false }), true);
  assert.strictEqual(shouldCloseOnLeave({ permsCount: 0, hasFocus: true, isEditable: false }), true);
  assert.strictEqual(shouldCloseOnLeave({ permsCount: 0, hasFocus: true, isEditable: true }), false);
  assert.strictEqual(shouldCloseOnLeave({ permsCount: 1, hasFocus: false, isEditable: false }), false);
});
