// Reads the board off a screenshot of the game. No DOM in this file: it gets
// the screenshot as RGBA pixels and works out each hex's resource and number,
// and what the ports are.
//
// Colonist draws the board on a WebGL canvas, and the page can't read that
// back, so a screenshot is the only way to see it. The extension takes one
// when you press its shortcut or click its icon (src/background.js).
//
// How it goes: find the number tokens (white squares with a number and dots
// on them), fit the hex grid to where they are, then read the colour around
// each token, the dots and digits on it, and the colour of each port's drum.
// Colours and positions were measured off real screenshots in Nov 2026, so a
// redesign on Colonist's side means measuring again.
(function (root) {
  'use strict';

  var NS = (root.ColonistAssist = root.ColonistAssist || {});
  var SQRT3 = Math.sqrt(3);

  var TILE_COLORS = {
    grain: [239, 182, 36], ore: [159, 165, 162], lumber: [20, 147, 57],
    wool: [143, 181, 16], brick: [224, 96, 38], desert: [204, 195, 133]
  };
  // the coloured top of a port's drum: blue with a "?" for 3:1, otherwise the
  // resource colour with a white picture on it
  var PORT_COLORS = {
    '3': [50, 113, 235], ore: [174, 177, 172], lumber: [33, 147, 52],
    grain: [228, 179, 35], wool: [138, 177, 18], brick: [204, 104, 56]
  };
  var LETTER = { lumber: 'l', brick: 'b', wool: 'w', grain: 'g', ore: 'o', desert: 'd' };

  // Positions in hex units (centre to corner), measured from the middle of a
  // number token. The token sits a little below the middle of its hex, with
  // the resource picture above it, so these stay clear of the picture and of
  // the corners where pieces go.
  var TILE_SAMPLES = [[-0.52, 0.05], [0.52, 0.05], [-0.40, 0.28], [0.40, 0.28],
    [-0.18, 0.48], [0.18, 0.48], [-0.50, -0.20], [0.50, -0.20]];
  var PORT_LABEL = [-0.03, -0.36];   // white "3:1" label, from the centre of the port's sea hex
  var PORT_LABEL_HALF = [0.2, 0.1];  // half its width and height
  var PORT_TOP = [-0.40, -0.22];     // coloured top of the drum, above the label (y range)
  var PORT_HALF_WIDTH = 0.22;

  // ---- pixels ----

  function Pixels(img) {
    this.w = img.width;
    this.h = img.height;
    this.d = img.data;
  }
  Pixels.prototype.at = function (x, y) {
    var i = ((y | 0) * this.w + (x | 0)) * 4;
    return [this.d[i], this.d[i + 1], this.d[i + 2]];
  };

  function isWhite(r, g, b) {
    var hi = Math.max(r, g, b);
    var lo = Math.min(r, g, b);
    return lo >= 200 && hi - lo <= 40;
  }
  // the very dark green the numbers and dots are printed in
  function isDarkInk(r, g, b) {
    return r < 95 && g < 125 && b < 95 && r + g + b < 260;
  }
  // 6 and 8 are printed in red
  function isRedInk(r, g, b) {
    return r > 120 && g < 75 && b < 85 && r > 2 * g;
  }

  function nearest(colors, r, g, b, limit) {
    var best = null;
    var bestD = limit * limit;
    for (var k in colors) {
      var c = colors[k];
      var d = (r - c[0]) * (r - c[0]) + (g - c[1]) * (g - c[1]) + (b - c[2]) * (b - c[2]);
      if (d < bestD) { bestD = d; best = k; }
    }
    return best;
  }

  // connected areas of a mask: [{ x0, y0, x1, y1, n, sx, sy }], plus the label grid
  function blobs(mask, w, h, diagonal) {
    var label = new Int32Array(w * h);
    var out = [];
    var stack = [];
    for (var start = 0; start < w * h; start++) {
      if (!mask[start] || label[start]) continue;
      var id = out.length + 1;
      var b = { x0: w, y0: h, x1: -1, y1: -1, n: 0, sx: 0, sy: 0, id: id };
      label[start] = id;
      stack.push(start);
      while (stack.length) {
        var i = stack.pop();
        var x = i % w;
        var y = (i - x) / w;
        b.n++;
        b.sx += x;
        b.sy += y;
        if (x < b.x0) b.x0 = x;
        if (x > b.x1) b.x1 = x;
        if (y < b.y0) b.y0 = y;
        if (y > b.y1) b.y1 = y;
        for (var dy = -1; dy <= 1; dy++) {
          for (var dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            if (!diagonal && dx && dy) continue;
            var nx = x + dx;
            var ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            var j = ny * w + nx;
            if (mask[j] && !label[j]) {
              label[j] = id;
              stack.push(j);
            }
          }
        }
      }
      out.push(b);
    }
    return { list: out, label: label };
  }

  function median(list) {
    var s = list.slice().sort(function (a, b) { return a - b; });
    return s.length ? s[s.length >> 1] : 0;
  }

  // ---- 1. number tokens ----

  function findTokens(px, region, step) {
    var gw = Math.floor(region.w / step);
    var gh = Math.floor(region.h / step);
    var mask = new Uint8Array(gw * gh);
    for (var y = 0; y < gh; y++) {
      for (var x = 0; x < gw; x++) {
        var c = px.at(region.x + x * step, region.y + y * step);
        if (isWhite(c[0], c[1], c[2])) mask[y * gw + x] = 1;
      }
    }
    var found = blobs(mask, gw, gh, false).list;
    var candidates = [];
    for (var i = 0; i < found.length; i++) {
      var b = found[i];
      var bw = b.x1 - b.x0 + 1;
      var bh = b.y1 - b.y0 + 1;
      if (Math.max(bw, bh) < 8) continue;
      var aspect = bw / bh;
      if (aspect < 0.8 || aspect > 1.25) continue;
      var fill = b.n / (bw * bh);
      if (fill < 0.45 || fill > 0.93) continue;
      var box = {
        x0: region.x + b.x0 * step, y0: region.y + b.y0 * step,
        x1: region.x + (b.x1 + 1) * step - 1, y1: region.y + (b.y1 + 1) * step - 1
      };
      // a token has a number printed on it
      var ink = 0;
      var all = 0;
      for (var yy = box.y0; yy <= box.y1; yy += step) {
        for (var xx = box.x0; xx <= box.x1; xx += step) {
          var p = px.at(xx, yy);
          all++;
          if (isDarkInk(p[0], p[1], p[2]) || isRedInk(p[0], p[1], p[2])) ink++;
        }
      }
      if (ink / all < 0.05) continue;
      box.size = Math.max(box.x1 - box.x0, box.y1 - box.y0) + 1;
      box.cx = (box.x0 + box.x1) / 2;
      box.cy = (box.y0 + box.y1) / 2;
      candidates.push(box);
    }
    // they're all the same size, so anything much bigger or smaller isn't one
    var typical = median(candidates.map(function (c) { return c.size; }));
    return candidates.filter(function (c) { return c.size >= 0.82 * typical && c.size <= 1.22 * typical; });
  }

  // ---- 2. the hex grid ----

  // where hex (q, r) sits, in hex units from the middle hex
  function hexPos(q, r) {
    return [SQRT3 * (q + r / 2), 1.5 * r];
  }

  function fitGrid(tokens, hexAt) {
    if (tokens.length < 10) return null;
    // neighbouring hexes are sqrt(3) hex units apart
    var gaps = tokens.map(function (t) {
      var best = Infinity;
      tokens.forEach(function (o) {
        if (o !== t) best = Math.min(best, Math.hypot(o.cx - t.cx, o.cy - t.cy));
      });
      return best;
    });
    var grid = {
      s: median(gaps) / SQRT3,
      x: median(tokens.map(function (t) { return t.cx; })),
      y: median(tokens.map(function (t) { return t.cy; }))
    };
    var placed = null;
    for (var round = 0; round < 4; round++) {
      // which hex is each token on?
      var byHex = {};
      tokens.forEach(function (t) {
        var ux = (t.cx - grid.x) / grid.s;
        var uy = (t.cy - grid.y) / grid.s;
        var r = Math.round(uy / 1.5);
        var q = Math.round(ux / SQRT3 - r / 2);
        var hi = hexAt[q + ',' + r];
        if (hi === undefined) return;
        var at = hexPos(q, r);
        var off = Math.hypot(ux - at[0], uy - at[1]);
        if (off > 0.4) return;
        if (!byHex[hi] || byHex[hi].off > off) byHex[hi] = { token: t, hex: hi, at: at, off: off };
      });
      placed = Object.keys(byHex).map(function (k) { return byHex[k]; });
      if (placed.length < 10) return null;
      // least squares for the middle and the size
      var n = placed.length;
      var px = 0, py = 0, ax = 0, ay = 0;
      placed.forEach(function (m) { px += m.token.cx; py += m.token.cy; ax += m.at[0]; ay += m.at[1]; });
      px /= n; py /= n; ax /= n; ay /= n;
      var num = 0, den = 0;
      placed.forEach(function (m) {
        num += (m.token.cx - px) * (m.at[0] - ax) + (m.token.cy - py) * (m.at[1] - ay);
        den += (m.at[0] - ax) * (m.at[0] - ax) + (m.at[1] - ay) * (m.at[1] - ay);
      });
      if (!(den > 0)) return null;
      grid.s = num / den;
      grid.x = px - grid.s * ax;
      grid.y = py - grid.s * ay;
    }
    grid.placed = placed;
    return grid;
  }

  // ---- 3. what each hex is ----

  function readTile(px, grid, at) {
    var votes = {};
    var counted = 0;
    var k = Math.max(1, Math.round(grid.s * 0.03));
    TILE_SAMPLES.forEach(function (o) {
      var cx = grid.x + grid.s * (at[0] + o[0]);
      var cy = grid.y + grid.s * (at[1] + o[1]);
      for (var dy = -k; dy <= k; dy++) {
        for (var dx = -k; dx <= k; dx++) {
          var x = Math.round(cx + dx);
          var y = Math.round(cy + dy);
          if (x < 0 || y < 0 || x >= px.w || y >= px.h) continue;
          var c = px.at(x, y);
          var res = nearest(TILE_COLORS, c[0], c[1], c[2], 60);
          if (!res) continue;
          votes[res] = (votes[res] || 0) + 1;
          counted++;
        }
      }
    });
    var ranked = Object.keys(votes).sort(function (a, b) { return votes[b] - votes[a]; });
    return { ranked: ranked, share: ranked.length ? votes[ranked[0]] / counted : 0 };
  }

  // ---- 4. the number on a token ----
  //
  // The dots under the number say how often it rolls (1 to 5), which is what
  // matters. That leaves pairs to tell apart: 2/12, 3/11 and 4/10 by how many
  // digits there are, 5/9 and 6/8 by the holes in the digit (9 has one, 5
  // none; 8 has two, 6 one). 6 and 8 are also the only red ones.

  // The dots sit in a row near the bottom of the token, each about 0.075 of
  // its width across and 0.14 apart. Going across that row, every dot is a
  // bump of ink. On a small board two dots can blur into one wide bump, so a
  // bump counts as however many dots fit its width.
  var PIP_ROW = [0.75, 0.83];
  var PIP_SIZE = 0.075;
  var PIP_PITCH = 0.14;
  var DIGIT_ROWS = [0.1, 0.73];
  var TOKEN_WHITE = 232; // brightness of a token

  // how much like ink a pixel is, 0 (token white) to 1
  function inkScore(c) {
    var dark = 1 - (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / TOKEN_WHITE;
    var redness = (c[0] - (c[1] + c[2]) / 2) / 150;
    return Math.max(0, Math.min(1, Math.max(dark, redness)));
  }

  function countPips(px, box, W, H) {
    var y0 = box.y0 + Math.round(PIP_ROW[0] * H);
    var y1 = box.y0 + Math.round(PIP_ROW[1] * H);
    var x0 = box.x0 + Math.round(0.1 * W);
    var x1 = box.x1 - Math.round(0.1 * W);
    // how inky each column of the row is
    var profile = [];
    for (var x = x0; x <= x1; x++) {
      var most = 0;
      for (var y = y0; y <= y1; y++) most = Math.max(most, inkScore(px.at(x, y)));
      profile.push(most);
    }
    var top = Math.max.apply(null, profile);
    if (top < 0.2) return 0;
    var n = 0;
    var start = -1;
    for (var i = 0; i <= profile.length; i++) {
      var on = i < profile.length && profile[i] >= top / 2;
      if (on && start < 0) start = i;
      if (!on && start >= 0) {
        var width = i - start;
        n += Math.max(1, Math.round((width - PIP_SIZE * W) / (PIP_PITCH * W)) + 1);
        start = -1;
      }
    }
    return n;
  }

  function readNumber(px, box) {
    var W = box.x1 - box.x0 + 1;
    var H = box.y1 - box.y0 + 1;
    var info = { pips: countPips(px, box, W, H), digits: 0, red: false, holes: 0 };

    // the digits, above the dots
    var ix0 = box.x0 + Math.round(W * 0.1);
    var iy0 = box.y0 + Math.round(H * DIGIT_ROWS[0]);
    var iw = W - 2 * Math.round(W * 0.1);
    var ih = Math.round(H * (DIGIT_ROWS[1] - DIGIT_ROWS[0]));
    var mask = new Uint8Array(iw * ih);
    var red = new Uint8Array(iw * ih);
    for (var y = 0; y < ih; y++) {
      for (var x = 0; x < iw; x++) {
        var c = px.at(ix0 + x, iy0 + y);
        if (isRedInk(c[0], c[1], c[2])) { mask[y * iw + x] = 1; red[y * iw + x] = 1; }
        else if (isDarkInk(c[0], c[1], c[2])) mask[y * iw + x] = 1;
      }
    }
    var found = blobs(mask, iw, ih, true);
    var digits = found.list.filter(function (b) { return b.y1 - b.y0 + 1 >= 0.25 * H; });
    if (!digits.length) return { num: null, info: info };
    var inkCount = 0;
    var redCount = 0;
    digits.forEach(function (b) {
      for (var yy = b.y0; yy <= b.y1; yy++) {
        for (var xx = b.x0; xx <= b.x1; xx++) {
          if (found.label[yy * iw + xx] !== b.id) continue;
          inkCount++;
          if (red[yy * iw + xx]) redCount++;
        }
      }
    });
    info.red = redCount > inkCount / 2;
    info.digits = digits.length >= 2 || twoDigits(found.label, iw, digits[0], W) ? 2 : 1;
    if (info.digits === 1) info.holes = holes(found.label, iw, digits[0]);

    var n = info.pips;
    var num = null;
    if (info.red) {
      num = info.holes >= 2 ? 8 : 6;
    } else if (info.digits === 2) {
      num = { 1: 12, 2: 11, 3: 10 }[n] || null;
    } else if (n === 4 || n === 5) {
      // five dots but not red: a 5 or 9 with a dot miscounted
      num = info.holes >= 1 ? 9 : 5;
    } else {
      num = { 1: 2, 2: 3, 3: 4 }[n] || null;
    }
    return { num: num, info: info };
  }

  // one blob, but two digits that ran into each other (small boards)
  function twoDigits(label, w, b, W) {
    var width = b.x1 - b.x0 + 1;
    if (width > 0.52 * W) return true;
    // or a column with no ink running down the middle of it
    var cols = [];
    for (var x = b.x0; x <= b.x1; x++) {
      var any = false;
      for (var y = b.y0; y <= b.y1 && !any; y++) any = label[y * w + x] === b.id;
      cols.push(any);
    }
    var minSide = Math.max(1, Math.round(0.1 * W));
    for (var i = minSide; i < cols.length - minSide; i++) if (!cols[i]) return true;
    return false;
  }

  // closed loops inside a digit
  function holes(label, w, b) {
    var bw = b.x1 - b.x0 + 3;
    var bh = b.y1 - b.y0 + 3;
    var open = new Uint8Array(bw * bh);
    for (var y = 0; y < bh; y++) {
      for (var x = 0; x < bw; x++) {
        var sx = b.x0 - 1 + x;
        var sy = b.y0 - 1 + y;
        var inside = sx >= b.x0 && sx <= b.x1 && sy >= b.y0 && sy <= b.y1;
        open[y * bw + x] = inside && label[sy * w + sx] === b.id ? 0 : 1;
      }
    }
    // everything reachable from the edge is outside the digit
    var gaps = blobs(open, bw, bh, false);
    var minHole = Math.max(1, Math.round(b.n * 0.008));
    var outer = gaps.label[0];
    return gaps.list.filter(function (g) { return g.id !== outer && g.n >= minHole; }).length;
  }

  // ---- 5. ports ----

  function readPort(px, grid, sea) {
    var lx = grid.x + grid.s * (sea.x + PORT_LABEL[0]);
    var ly = grid.y + grid.s * (sea.y + PORT_LABEL[1]);
    // is the white label there? (the "3:1" printed on it takes up some of it)
    var hx = grid.s * PORT_LABEL_HALF[0];
    var hy = grid.s * PORT_LABEL_HALF[1];
    var white = 0;
    var all = 0;
    for (var y = Math.round(ly - hy); y <= Math.round(ly + hy); y++) {
      for (var x = Math.round(lx - hx); x <= Math.round(lx + hx); x++) {
        if (x < 0 || y < 0 || x >= px.w || y >= px.h) continue;
        var c = px.at(x, y);
        all++;
        if (isWhite(c[0], c[1], c[2])) white++;
      }
    }
    if (!all || white / all < 0.3) return { type: null, seen: false };
    var votes = {};
    var x0 = Math.round(lx - grid.s * PORT_HALF_WIDTH);
    var x1 = Math.round(lx + grid.s * PORT_HALF_WIDTH);
    var y0 = Math.round(ly + grid.s * PORT_TOP[0]);
    var y1 = Math.round(ly + grid.s * PORT_TOP[1]);
    for (var yy = Math.max(0, y0); yy <= Math.min(px.h - 1, y1); yy++) {
      for (var xx = Math.max(0, x0); xx <= Math.min(px.w - 1, x1); xx++) {
        var p = px.at(xx, yy);
        if (isWhite(p[0], p[1], p[2])) continue; // the picture or "?" on the drum
        var t = nearest(PORT_COLORS, p[0], p[1], p[2], 60);
        if (t) votes[t] = (votes[t] || 0) + 1;
      }
    }
    var ranked = Object.keys(votes).sort(function (a, b) { return votes[b] - votes[a]; });
    return { type: ranked.length ? ranked[0] : null, seen: true };
  }

  // ---- putting it together ----

  // img: { width, height, data } with RGBA pixels.
  // opts.region: { x, y, w, h } in image pixels, where to look (the game canvas)
  // opts.scale: image pixels per CSS pixel (2 on a retina screen), for speed
  function read(img, opts) {
    opts = opts || {};
    var A = NS.Advisor;
    var px = new Pixels(img);
    var region = opts.region || { x: 0, y: 0, w: img.width, h: img.height };
    region = {
      x: Math.max(0, Math.round(region.x)), y: Math.max(0, Math.round(region.y)),
      w: Math.round(Math.min(region.w, img.width - region.x)), h: Math.round(Math.min(region.h, img.height - region.y))
    };
    var step = Math.max(1, Math.round(opts.scale || 1));

    var hexAt = {};
    A.HEXES.forEach(function (h, i) { hexAt[h.q + ',' + h.r] = i; });

    var tokens = findTokens(px, region, step);
    var grid = fitGrid(tokens, hexAt);
    if (!grid) {
      return {
        ok: false, tokens: tokens.length,
        error: tokens.length ? 'Found only ' + tokens.length + ' number tokens, so the board is probably covered or off screen.'
          : 'No board on screen.'
      };
    }

    var issues = [];
    var tokenOn = {};
    grid.placed.forEach(function (m) { tokenOn[m.hex] = m.token; });
    var debug = [];
    var untokened = A.HEXES.filter(function (h, i) { return !tokenOn[i]; }).length;
    var hexes = A.HEXES.map(function (h, i) {
      var at = hexPos(h.q, h.r);
      var tile = readTile(px, grid, at);
      var token = tokenOn[i];
      var res;
      if (token) {
        // a hex with a number on it isn't the desert
        res = tile.ranked.filter(function (r) { return r !== 'desert'; })[0] || null;
      } else if (untokened === 1) {
        res = 'desert'; // the one hex without a number
      } else {
        res = tile.ranked[0] || null; // a number is hidden somewhere, go by colour
      }
      var hex = { res: res, num: null };
      var d = { hex: i, res: res, share: Math.round(tile.share * 100) / 100 };
      if (token && res !== 'desert') {
        var n = readNumber(px, token);
        hex.num = n.num;
        d.number = n.info;
        if (n.num == null) issues.push('Couldn’t read the number on hex ' + (i + 1) + '.');
      } else if (!token && res !== 'desert') {
        issues.push('Hex ' + (i + 1) + '’s number is hidden.');
      }
      if (!res) issues.push('Couldn’t tell what hex ' + (i + 1) + ' is.');
      else if (tile.share < 0.5) issues.push('Not sure hex ' + (i + 1) + ' is ' + res + '.');
      debug.push(d);
      return hex;
    });

    var ports = A.PORTS.map(function (p, i) {
      var r = readPort(px, grid, p.sea);
      if (!r.seen) issues.push('Couldn’t see port ' + (i + 1) + '.');
      else if (!r.type) issues.push('Couldn’t tell what port ' + (i + 1) + ' is.');
      return r.type;
    });

    var text = hexes.map(function (h) {
      if (!h.res) return '?';
      return LETTER[h.res] + (h.res === 'desert' || h.num == null ? '' : h.num);
    }).join(' ') + ' ' + ports.map(function (p) { return p == null ? '-' : p === '3' ? '3' : LETTER[p]; }).join(' ');

    return {
      ok: true,
      text: text,
      hexes: hexes,
      ports: ports,
      tokens: grid.placed.length,
      issues: issues,
      grid: { x: Math.round(grid.x), y: Math.round(grid.y), s: Math.round(grid.s * 10) / 10 },
      debug: debug
    };
  }

  NS.BoardReader = {
    read: read,
    TILE_COLORS: TILE_COLORS,
    PORT_COLORS: PORT_COLORS,
    // the steps, for tests and tools/read-board.js
    internals: { Pixels: Pixels, findTokens: findTokens, fitGrid: fitGrid, countPips: countPips, readNumber: readNumber }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
