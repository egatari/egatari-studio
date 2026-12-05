// m-noise: a test part for tools/test-render-compare.mjs. NOT a well-behaved part: once it has drawn its last step,
// it moves its circle by `amp` px through a constructed style sheet (document.adoptedStyleSheets), which is not in the DOM.
// So a later draw of the same (k, t) has the same DOM but other pixels: with a small circle and amp < 1 px only the
// anti-aliasing along the edge changes (like Chrome's renderer noise); with a big amp the circle visibly moves.
// With img="1" it draws a dense, text-like raster image scaled down (an SVG <image>, like m-focus on a screenshot) instead:
// after the last step, amp = 0 switches the image's sampling (image-rendering: pixelated, as Chrome's cached or mipmapped
// downscaling does; same DOM, same box, many pixels on the glyph edges change), and amp > 0 moves the image by amp px.
var sheet = new CSSStyleSheet(), shifts = {};
document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
DECK.define("m-noise", class extends DECK.MotionElement {
  static steps = 3;
  static props = {
    amp: {type: "number", default: 0.4, doc: "shift (px) after the last step has been drawn"},
    r: {type: "number", default: 10, doc: "circle radius (px)"},
    img: {type: "number", default: 0, doc: "1: a scaled-down text-like raster image instead of the circle"},
  };
  mount(){
    var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), c = document.createElementNS(ns, "circle");
    this.style.display = "block";
    svg.setAttribute("viewBox", "0 0 400 300"); svg.setAttribute("width", "400"); svg.setAttribute("height", "300");
    c.setAttribute("cx", "200"); c.setAttribute("cy", "150"); c.setAttribute("r", String(this.props.r)); c.setAttribute("fill", "var(--fg)");
    if (this.props.img) {
      // 1027 × 862 px of small text drawn once on a canvas (deterministic), shown at about half size
      var cv = document.createElement("canvas"), g, y, im = document.createElementNS(ns, "image");
      cv.width = 1027; cv.height = 862; g = cv.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = "#111"; g.font = "13px sans-serif";
      for (y = 16; y < cv.height; y += 17) g.fillText("Form 1-2 Income 3,456,789 yen Tax office e-Tax ID 0123-4567 Name Address Deduction Total amount 98,765 " + y, 4, y);
      im.setAttribute("href", cv.toDataURL("image/png")); im.setAttribute("x", "0"); im.setAttribute("y", "0");
      im.setAttribute("width", "1027"); im.setAttribute("height", "862");
      svg.setAttribute("viewBox", "0 0 1027 862"); svg.setAttribute("width", "500"); svg.setAttribute("height", "420");
      svg.appendChild(im); this.appendChild(svg); this.c = im;
      return;
    }
    svg.appendChild(c); this.appendChild(svg); this.c = c;
  }
  render(k){
    if (k >= 3 && !(this.id in shifts)) {
      shifts[this.id] = this.props.amp;
      sheet.replaceSync(Object.keys(shifts).map(function(id){ return "#" + id + " circle{transform:translate(" + shifts[id] + "px,0)}\n#" + id + " image{" + (shifts[id] ? "transform:translate(" + shifts[id] + "px,0)" : "image-rendering:pixelated") + "}"; }).join("\n"));
    }
    this.c.setAttribute("opacity", k >= 1 ? "1" : "0.5");
  }
});
