// Starting-spot advisor: the board layout, and scoring the corners a settlement
// can go on. No DOM in this file.
//
// Nothing in the game log describes the board, so that comes off a screenshot
// (src/boardreader.js). The log does say when someone places a settlement. The
// panel then asks the player to click where it went, and the advice moves on
// to the next pick.
//
// 1v1 setup goes first player, second, second, first. For the first three
// picks the advice looks ahead at what the other player can take next.
(function (root) {
  'use strict';

  var NS = (root.ColonistAssist = root.ColonistAssist || {});

  var RESOURCES = ['lumber', 'brick', 'wool', 'grain', 'ore'];
  var PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
  var HEX_COUNT = 19;
  // what a normal base game board has, used to point out likely misreads
  var STANDARD_TILES = { lumber: 4, brick: 3, wool: 4, grain: 4, ore: 3, desert: 1 };
  var STANDARD_NUMBERS = { 2: 1, 3: 2, 4: 2, 5: 2, 6: 2, 8: 2, 9: 2, 10: 2, 11: 2, 12: 1 };

  // ---- board layout ----
  //
  // Pointy-top hexes in rows of 3, 4, 5, 4, 3, the way Colonist shows the
  // board. Axial coordinates (q, r). One unit is the distance from a hex's
  // centre to its corners, y points down.

  var SQRT3 = Math.sqrt(3);
  var HEXES = [];   // { q, r, x, y } row by row from the top, left to right
  var hexAt = {};   // "q,r" -> hex index
  for (var row = -2; row <= 2; row++) {
    for (var col = Math.max(-2, -2 - row); col <= Math.min(2, 2 - row); col++) {
      hexAt[col + ',' + row] = HEXES.length;
      HEXES.push({ q: col, r: row, x: SQRT3 * (col + row / 2), y: 1.5 * row });
    }
  }

  // corner k of a hex: 0 is the top one, then clockwise
  function cornerPoint(x, y, k) {
    var a = Math.PI / 180 * (60 * k - 90);
    return [x + Math.cos(a), y + Math.sin(a)];
  }

  function pointKey(p) {
    return Math.round(p[0] * 100) + ',' + Math.round(p[1] * 100);
  }

  var VERTICES = [];    // { x, y, hexes, adj } top to bottom, then left to right
  var HEX_CORNERS = []; // hex index -> its six vertex ids, clockwise from the top
  var EDGES = [];       // [a, b] vertex id pairs

  (function () {
    var byKey = {};
    var list = [];
    HEXES.forEach(function (h, hi) {
      for (var k = 0; k < 6; k++) {
        var p = cornerPoint(h.x, h.y, k);
        var key = pointKey(p);
        if (!byKey[key]) {
          byKey[key] = { key: key, x: p[0], y: p[1], hexes: [] };
          list.push(byKey[key]);
        }
        byKey[key].hexes.push(hi);
      }
    });
    list.sort(function (a, b) { return Math.abs(a.y - b.y) > 0.01 ? a.y - b.y : a.x - b.x; });
    var idOf = {};
    list.forEach(function (v, id) {
      idOf[v.key] = id;
      VERTICES.push({ x: v.x, y: v.y, hexes: v.hexes, adj: [] });
    });
    var seen = {};
    HEXES.forEach(function (h) {
      var ids = [];
      for (var k = 0; k < 6; k++) ids.push(idOf[pointKey(cornerPoint(h.x, h.y, k))]);
      HEX_CORNERS.push(ids);
      for (var e = 0; e < 6; e++) {
        var a = Math.min(ids[e], ids[(e + 1) % 6]);
        var b = Math.max(ids[e], ids[(e + 1) % 6]);
        if (seen[a + '-' + b]) continue;
        seen[a + '-' + b] = true;
        EDGES.push([a, b]);
        VERTICES[a].adj.push(b);
        VERTICES[b].adj.push(a);
      }
    });
  })();

  // Ports. The 18 sea hexes round the island, clockwise from the one off the
  // right-hand point. Ports sit on every other one, the way the base game frame
  // has them: three on sea hexes at a point of the island, six along the sides.
  // That spreads them 3 or 4 coast edges apart all the way round.
  var RING = [[3, 0], [2, 1], [1, 2], [0, 3], [-1, 3], [-2, 3], [-3, 3], [-3, 2], [-3, 1],
    [-3, 0], [-2, -1], [-1, -2], [0, -3], [1, -3], [2, -3], [3, -3], [3, -2], [3, -1]];
  // the ports in order: clockwise from the top left
  var PORT_RING = [12, 14, 16, 0, 2, 4, 6, 8, 10];
  var DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];

  var PORTS = [];          // { vertices: [a, b], x, y (where to draw it), hex }
  var VERTEX_PORT = [];    // vertex id -> port slot, or -1
  for (var vp = 0; vp < VERTICES.length; vp++) VERTEX_PORT.push(-1);

  PORT_RING.forEach(function (ringIndex, slot) {
    var w = RING[ringIndex];
    var wx = SQRT3 * (w[0] + w[1] / 2);
    var wy = 1.5 * w[1];
    var land = [];
    DIRS.forEach(function (d) {
      var hi = hexAt[(w[0] + d[0]) + ',' + (w[1] + d[1])];
      if (hi !== undefined) land.push(hi);
    });
    // sort the land hexes in the order you pass them going clockwise round
    // the coast (on screen, clockwise is increasing angle since y points down)
    var base = Math.atan2(wy, wx);
    var turn = function (hi) {
      var a = Math.atan2((wy + HEXES[hi].y) / 2, (wx + HEXES[hi].x) / 2) - base;
      while (a <= -Math.PI) a += 2 * Math.PI;
      while (a > Math.PI) a -= 2 * Math.PI;
      return a;
    };
    land.sort(function (a, b) { return turn(a) - turn(b); });
    var hex = land.length === 1 ? land[0] : (ringIndex % 6 === 2 ? land[0] : land[1]);
    var shared = HEX_CORNERS[hex].filter(function (v) {
      return Math.hypot(VERTICES[v].x - wx, VERTICES[v].y - wy) < 1.01;
    });
    var mx = (VERTICES[shared[0]].x + VERTICES[shared[1]].x) / 2;
    var my = (VERTICES[shared[0]].y + VERTICES[shared[1]].y) / 2;
    PORTS.push({
      vertices: shared, hex: hex,
      x: mx + 0.55 * (wx - mx), y: my + 0.55 * (wy - my), // where the map draws it
      sea: { x: wx, y: wy }                                 // centre of its sea hex
    });
    VERTEX_PORT[shared[0]] = slot;
    VERTEX_PORT[shared[1]] = slot;
  });

  // ---- checking the board ----

  // is every hex known? (the desert has no number)
  function isComplete(hexes) {
    return hexes.length === HEX_COUNT && hexes.every(function (h) {
      return h.res === 'desert' || (h.res != null && h.num != null);
    });
  }

  // things that look like misreads, compared with a normal base game board
  function checkBoard(hexes) {
    var warnings = [];
    if (hexes.length !== HEX_COUNT) return warnings;
    var tiles = {};
    var nums = {};
    hexes.forEach(function (h) {
      tiles[h.res] = (tiles[h.res] || 0) + 1;
      if (h.num != null) nums[h.num] = (nums[h.num] || 0) + 1;
    });
    Object.keys(STANDARD_TILES).forEach(function (res) {
      var n = tiles[res] || 0;
      if (n !== STANDARD_TILES[res]) {
        warnings.push(n + ' ' + res + ' hex' + (n === 1 ? '' : 'es') + ' on the map, a normal board has ' + STANDARD_TILES[res]);
      }
    });
    Object.keys(STANDARD_NUMBERS).forEach(function (num) {
      var n = nums[num] || 0;
      if (n > STANDARD_NUMBERS[num]) {
        warnings.push(num + ' is on the map ' + n + ' times, a normal board has ' + STANDARD_NUMBERS[num]);
      }
    });
    return warnings;
  }

  // ---- scoring ----
  //
  // A player's settlements are scored on what they produce: pips (how many of
  // the 36 dice rolls pay out) per resource, weighted by how much that
  // resource is worth and how scarce it is on this board. Each resource has
  // diminishing returns, so a spread beats piling onto one resource, and a
  // pair of settlements that misses a resource entirely loses a bit. Small
  // extras for covering different numbers, for ports, and for the starting
  // cards the second settlement hands out.

  var WEIGHT = { lumber: 1, brick: 1, wool: 0.85, grain: 1.05, ore: 1 };
  var MISSING = 1.5;          // per resource a pair doesn't produce at all
  var SPREAD = 0.08;          // per pip of distinct numbers covered
  var PORT3 = [0.4, 0.05];    // base, plus per pip of everything produced
  var PORT2 = [0.4, 0.3];     // base, plus per pip of that resource
  var START_EACH = 0.25;      // per kind of starting card
  var START_ROAD = 0.5;       // starting cards include lumber and brick
  var LOOK = 18;              // corners considered at each step of the look-ahead

  function diminishing(p) {
    if (p <= 6) return p;
    if (p <= 12) return 6 + 0.75 * (p - 6);
    return 10.5 + 0.5 * (p - 12);
  }

  function zeroes() {
    return { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
  }

  // board: { hexes: [{ res, num }] x19, ports: [type or null] }
  function analyze(board) {
    var onBoard = zeroes();
    var total = 0;
    board.hexes.forEach(function (h) {
      if (h.res !== 'desert' && PIPS[h.num]) {
        onBoard[h.res] += PIPS[h.num];
        total += PIPS[h.num];
      }
    });
    var weight = {};
    RESOURCES.forEach(function (res) {
      var scarcity = Math.sqrt((total / 5) / Math.max(onBoard[res], 1));
      weight[res] = WEIGHT[res] * Math.min(1.35, Math.max(0.8, scarcity));
    });

    var spots = VERTICES.map(function (vert, id) {
      var res = zeroes();
      var tiles = [];
      var pips = 0;
      vert.hexes.forEach(function (hi) {
        var h = board.hexes[hi];
        if (!h || h.res === 'desert' || !PIPS[h.num]) return;
        res[h.res] += PIPS[h.num];
        pips += PIPS[h.num];
        tiles.push({ hex: hi, res: h.res, num: h.num, pips: PIPS[h.num] });
      });
      tiles.sort(function (a, b) {
        return b.pips - a.pips || RESOURCES.indexOf(a.res) - RESOURCES.indexOf(b.res);
      });
      var slot = VERTEX_PORT[id];
      var port = slot >= 0 && board.ports ? (board.ports[slot] || null) : null;
      return { id: id, res: res, tiles: tiles, pips: pips, port: port };
    });

    var ctx = { board: board, weight: weight, onBoard: onBoard, spots: spots, order: [] };
    spots.forEach(function (s) { s.alone = playerValue(ctx, [s.id], -1); });
    ctx.order = spots.map(function (s) { return s.id; }).sort(function (a, b) {
      return spots[b].alone - spots[a].alone || a - b;
    });
    return ctx;
  }

  function startBonus(spot) {
    var kinds = {};
    for (var i = 0; i < spot.tiles.length; i++) kinds[spot.tiles[i].res] = true;
    var n = Object.keys(kinds).length;
    return START_EACH * n + (kinds.lumber && kinds.brick ? START_ROAD : 0);
  }

  // how good a set of settlements is for one player. `second` is the index in
  // `ids` of their second settlement (it gets starting cards), or -1
  function playerValue(ctx, ids, second) {
    var made = zeroes();
    var numbers = {};
    var spread = 0;
    var three = false;
    var two = {};
    for (var i = 0; i < ids.length; i++) {
      var spot = ctx.spots[ids[i]];
      for (var t = 0; t < spot.tiles.length; t++) {
        var tile = spot.tiles[t];
        made[tile.res] += tile.pips;
        if (!numbers[tile.num]) {
          numbers[tile.num] = true;
          spread += tile.pips;
        }
      }
      if (spot.port === '3') three = true;
      else if (spot.port) two[spot.port] = true;
    }
    var value = 0;
    var total = 0;
    for (var r = 0; r < RESOURCES.length; r++) {
      var res = RESOURCES[r];
      total += made[res];
      value += ctx.weight[res] * diminishing(made[res]);
      if (ids.length > 1 && made[res] === 0) value -= MISSING * ctx.weight[res];
    }
    value += SPREAD * spread;
    if (three) value += PORT3[0] + PORT3[1] * total;
    for (var p in two) value += PORT2[0] + PORT2[1] * made[p];
    if (second >= 0) value += startBonus(ctx.spots[ids[second]]);
    return value;
  }

  // can a settlement go on corner v, given the ones already placed?
  function isLegal(v, taken) {
    for (var i = 0; i < taken.length; i++) {
      var t = taken[i];
      if (t == null) continue;
      if (t === v || VERTICES[v].adj.indexOf(t) >= 0) return false;
    }
    return true;
  }

  // the best n open corners, going by how good they are on their own
  function openSpots(ctx, taken, n) {
    var out = [];
    for (var i = 0; i < ctx.order.length && out.length < n; i++) {
      if (isLegal(ctx.order[i], taken)) out.push(ctx.order[i]);
    }
    return out;
  }

  // best second settlement for a player whose first one is `first`
  function bestSecond(ctx, first, taken) {
    var spots = openSpots(ctx, taken, LOOK);
    var best = null;
    for (var i = 0; i < spots.length; i++) {
      var val = first == null ? playerValue(ctx, [spots[i]], 0) : playerValue(ctx, [first, spots[i]], 1);
      if (!best || val > best.value) best = { vertex: spots[i], value: val };
    }
    if (best) return best;
    return { vertex: null, value: first == null ? 0 : playerValue(ctx, [first], -1) };
  }

  // two settlements placed back to back. Whichever goes down second gets the
  // starting cards, so put the one with the better cards second
  function pairValue(ctx, a, b) {
    var base = playerValue(ctx, [a, b], -1);
    var sa = startBonus(ctx.spots[a]);
    var sb = startBonus(ctx.spots[b]);
    if (sa > sb) return { first: b, second: a, value: base + sa };
    return { first: a, second: b, value: base + sb };
  }

  function byScore(a, b) {
    return b.score - a.score || a.vertex - b.vertex;
  }

  function present(list) {
    return list.filter(function (v) { return v != null; });
  }

  // Suggestions for setup pick `pick` (0 to 3). slots[k] is the corner of the
  // k-th settlement placed, or null if not known. Picks 0 and 3 belong to the
  // player who went first, 1 and 2 to the other one.
  //
  // Each option has `vertex`, `partner` (pick 1 only: where the back-to-back
  // second settlement should go), `score`, and the likely end of setup if both
  // players keep taking the best spots: `mine` and `theirs`.
  function recommend(ctx, slots, pick, count) {
    count = count || 3;
    var taken = present(slots);
    var a1 = slots[0] == null ? null : slots[0];
    var b1 = slots[1] == null ? null : slots[1];
    var options = [];
    var spots, i, j, v;

    if (pick === 3) {
      // last pick of setup, nothing to look ahead at
      spots = openSpots(ctx, taken, VERTICES.length);
      for (i = 0; i < spots.length; i++) {
        v = spots[i];
        options.push({
          vertex: v, partner: null,
          score: a1 == null ? playerValue(ctx, [v], 0) : playerValue(ctx, [a1, v], 1),
          mine: present([a1, v]), theirs: present([b1, slots[2]])
        });
      }
    } else if (pick === 2) {
      spots = openSpots(ctx, taken, LOOK);
      for (i = 0; i < spots.length; i++) {
        v = spots[i];
        var reply = bestSecond(ctx, a1, taken.concat(v));
        var mine = b1 == null ? playerValue(ctx, [v], 0) : playerValue(ctx, [b1, v], 1);
        options.push({
          vertex: v, partner: null, score: mine - reply.value,
          mine: present([b1, v]), theirs: present([a1, reply.vertex])
        });
      }
    } else if (pick === 1) {
      // both of this player's settlements go down now, so choose them together
      spots = openSpots(ctx, taken, LOOK);
      var pairs = [];
      for (i = 0; i < spots.length; i++) {
        for (j = i + 1; j < spots.length; j++) {
          if (VERTICES[spots[i]].adj.indexOf(spots[j]) >= 0) continue;
          var pair = pairValue(ctx, spots[i], spots[j]);
          var back = bestSecond(ctx, a1, taken.concat(spots[i], spots[j]));
          pairs.push({
            vertex: pair.first, partner: pair.second, score: pair.value - back.value,
            mine: [pair.first, pair.second], theirs: present([a1, back.vertex])
          });
        }
      }
      pairs.sort(byScore);
      var used = {};
      for (i = 0; i < pairs.length && options.length < count; i++) {
        if (used[pairs[i].vertex]) continue;
        used[pairs[i].vertex] = true;
        used[pairs[i].partner] = true; // don't suggest it again as a first spot
        options.push(pairs[i]);
      }
    } else if (pick === 0) {
      // the other player answers with two settlements in a row, then this
      // player gets one more. score each first spot by its worst case
      spots = openSpots(ctx, taken, LOOK);
      for (i = 0; i < spots.length; i++) {
        var v1 = spots[i];
        var t1 = taken.concat(v1);
        var answers = openSpots(ctx, t1, LOOK);
        var worst = null;
        for (j = 0; j < answers.length; j++) {
          for (var k = j + 1; k < answers.length; k++) {
            if (VERTICES[answers[j]].adj.indexOf(answers[k]) >= 0) continue;
            var theirs = pairValue(ctx, answers[j], answers[k]);
            var last = bestSecond(ctx, v1, t1.concat(answers[j], answers[k]));
            var score = last.value - theirs.value;
            if (!worst || score < worst.score) {
              worst = { score: score, mine: present([v1, last.vertex]), theirs: [theirs.first, theirs.second] };
            }
          }
        }
        options.push({
          vertex: v1, partner: null,
          score: worst ? worst.score : playerValue(ctx, [v1], -1),
          mine: worst ? worst.mine : [v1], theirs: worst ? worst.theirs : []
        });
      }
    }

    options.sort(byScore);
    return { pick: pick, lookahead: pick < 3, options: options.slice(0, count) };
  }

  // what's at a corner, for showing it: total pips, the hexes best first, port
  function spotInfo(ctx, v) {
    var s = ctx.spots[v];
    return {
      pips: s.pips,
      tiles: s.tiles.map(function (t) { return { res: t.res, num: t.num }; }),
      port: s.port
    };
  }

  // resources a set of settlements doesn't produce at all
  function missing(ctx, ids) {
    var made = zeroes();
    ids.forEach(function (v) {
      ctx.spots[v].tiles.forEach(function (t) { made[t.res] += t.pips; });
    });
    return RESOURCES.filter(function (res) { return made[res] === 0; });
  }

  function totalPips(ctx, ids) {
    var n = 0;
    ids.forEach(function (v) { n += ctx.spots[v].pips; });
    return n;
  }

  // the cards a second settlement on corner v hands out, sorted
  function startingCards(hexes, v) {
    var out = [];
    VERTICES[v].hexes.forEach(function (hi) {
      var h = hexes[hi];
      if (h && h.res !== 'desert') out.push(h.res);
    });
    return out.sort();
  }

  NS.Advisor = {
    RESOURCES: RESOURCES,
    PIPS: PIPS,
    HEXES: HEXES,
    HEX_CORNERS: HEX_CORNERS,
    VERTICES: VERTICES,
    EDGES: EDGES,
    PORTS: PORTS,
    VERTEX_PORT: VERTEX_PORT,
    isComplete: isComplete,
    checkBoard: checkBoard,
    analyze: analyze,
    playerValue: playerValue,
    isLegal: isLegal,
    recommend: recommend,
    spotInfo: spotInfo,
    missing: missing,
    totalPips: totalPips,
    startingCards: startingCards
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
