// Where the speedometer's speed and KM/H are on the screen, taken from what the game draws on its canvas, so a test can
// ask whether something covers them. Run watchDial in the page once, let a frame pass, then read window.__dial().
function watchDial() {
  const cv = /** @type {HTMLCanvasElement} */ (document.getElementById("speedo")),
    c = cv.getContext("2d"),
    draw = c.fillText.bind(c),
    seen = {};
  let last = null;
  const measure = (text, x, y) => {
    const m = c.measureText(text);
    return { x: x - m.actualBoundingBoxLeft, y: y - m.actualBoundingBoxAscent, w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent };
  };
  c.fillText = (text, x, y) => {
    // the speed is the text drawn just before its unit; measured as three figures, its widest
    if (text === "KM/H") { seen.unit = measure(text, x, y); seen.speed = last; }
    last = measure("888", x, y);
    draw(text, x, y);
  };
  window["__dial"] = () => {
    const r = cv.getBoundingClientRect();
    return Object.fromEntries(Object.entries(seen).map(([k, b]) => [k, { x: r.x + b.x, y: r.y + b.y, w: b.w, h: b.h }]));
  };
}
module.exports = { watchDial };
