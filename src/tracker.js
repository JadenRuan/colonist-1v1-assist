// Tracker core: log lines in, game state out. No DOM in this file.
//
// Lines come from logreader.js as plain text with icons swapped for tokens,
// e.g. "Bob got [lumber] [brick]". We just replay the whole log every time
// something changes. It's a few hundred lines at most, and it means the
// numbers can't drift.
(function (root) {
  'use strict';

  var NS = (root.ColonistAssist = root.ColonistAssist || {});

  var RESOURCES = ['lumber', 'brick', 'wool', 'grain', 'ore'];
  var DEV_TYPES = ['knight', 'roadbuilding', 'yearofplenty', 'monopoly', 'vp'];
  var DEV_DECK = { knight: 14, vp: 5, roadbuilding: 2, yearofplenty: 2, monopoly: 2 };
  var DEV_DECK_TOTAL = 25;
  var BANK_PER_RESOURCE = 19;

  var COST = {
    road: ['lumber', 'brick'],
    settlement: ['lumber', 'brick', 'wool', 'grain'],
    city: ['grain', 'grain', 'ore', 'ore', 'ore'],
    devcard: ['wool', 'grain', 'ore']
  };

  // placeholder for "You" / "you" in steal lines, swapped for a real name later
  var YOU = '\u0001you';

  // ---- parsing ----

  var RES = 'lumber|brick|wool|grain|ore';
  var CARD = '\\[(?:' + RES + '|rescard)\\]';
  // one or more card tokens. eats the trailing space too, so whatever comes
  // next in a pattern must not start with a space
  var CARDS = '((?:' + CARD + '\\s*)+)';
  var WHO = '(.+?)';
  var END = '\\s*$';

  function rx(source, flags) {
    return new RegExp(source, flags || '');
  }

  function cardList(text) {
    var out = [];
    var re = /\[([a-z]+)\]/g;
    var m;
    while ((m = re.exec(text))) out.push(m[1]);
    return out;
  }

  function pieceFrom(text) {
    var m = /\[(road|settlement|city)\]/.exec(text) || /\b(road|settlement|city)\b/i.exec(text);
    return m ? m[1].toLowerCase() : null;
  }

  function devFrom(text) {
    var m = /\[(knight|vp|monopoly|roadbuilding|yearofplenty)\]/.exec(text);
    if (m) return m[1];
    if (/year of plenty/i.test(text)) return 'yearofplenty';
    if (/road building/i.test(text)) return 'roadbuilding';
    if (/monopoly/i.test(text)) return 'monopoly';
    if (/knight/i.test(text)) return 'knight';
    return null;
  }

  // first match wins, so order matters
  var RULES = [
    // monopoly looks like "Bob stole 3 [lumber]": a number and no "from"
    {
      type: 'monopoly',
      re: rx('^' + WHO + ' stole (\\d+) \\[(' + RES + ')\\]' + END),
      make: function (m) { return { player: m[1], amount: Number(m[2]), resource: m[3] }; }
    },
    {
      type: 'steal',
      re: rx('^you stole ' + CARDS + 'from ' + WHO + END, 'i'),
      make: function (m) { return { thief: YOU, victim: m[2], cards: cardList(m[1]) }; }
    },
    {
      type: 'steal',
      re: rx('^' + WHO + ' stole ' + CARDS + 'from you' + END, 'i'),
      make: function (m) { return { thief: m[1], victim: YOU, cards: cardList(m[2]) }; }
    },
    {
      type: 'steal',
      re: rx('^' + WHO + ' stole ' + CARDS + 'from ' + WHO + END),
      make: function (m) { return { thief: m[1], victim: m[3], cards: cardList(m[2]) }; }
    },
    {
      type: 'starting',
      re: rx('^' + WHO + ' received starting resources ' + CARDS + '$'),
      make: function (m) { return { player: m[1], cards: cardList(m[2]) }; }
    },
    {
      type: 'got',
      re: rx('^' + WHO + ' got ' + CARDS + '$'),
      make: function (m) { return { player: m[1], cards: cardList(m[2]) }; }
    },
    {
      type: 'yop',
      re: rx('^' + WHO + ' took from bank ' + CARDS + '$'),
      make: function (m) { return { player: m[1], cards: cardList(m[2]) }; }
    },
    {
      type: 'discard',
      re: rx('^' + WHO + ' discarded ' + CARDS + '$'),
      make: function (m) { return { player: m[1], cards: cardList(m[2]) }; }
    },
    {
      type: 'bankTrade',
      re: rx('^' + WHO + ' gave bank ' + CARDS + 'and took ' + CARDS + '$'),
      make: function (m) { return { player: m[1], gave: cardList(m[2]), took: cardList(m[3]) }; }
    },
    {
      type: 'playerTrade',
      re: rx('^' + WHO + ' gave ' + CARDS + 'and got ' + CARDS + 'from ' + WHO + END),
      make: function (m) { return { player: m[1], gave: cardList(m[2]), got: cardList(m[3]), other: m[4] }; }
    },
    {
      type: 'bought',
      re: rx('^' + WHO + ' bought\\b'),
      make: function (m) { return { player: m[1] }; }
    },
    {
      type: 'used',
      re: rx('^' + WHO + ' used (.*)$'),
      make: function (m) {
        var card = devFrom(m[2]);
        return card ? { player: m[1], card: card } : null;
      }
    },
    {
      type: 'built',
      re: rx('^' + WHO + ' built an? (.*)$'),
      make: function (m) {
        var piece = pieceFrom(m[2]);
        return piece ? { player: m[1], piece: piece } : null;
      }
    },
    {
      type: 'placed',
      re: rx('^' + WHO + ' placed an? (.*)$'),
      make: function (m) {
        var piece = pieceFrom(m[2]);
        return piece ? { player: m[1], piece: piece } : null;
      }
    },
    {
      // timer ran out, game rolled for them
      type: 'roll',
      re: rx('^Dice rolled \\[dice:(\\d)\\]\\s*\\[dice:(\\d)\\]'),
      make: function (m) { return { player: null, dice: [Number(m[1]), Number(m[2])] }; }
    },
    {
      type: 'roll',
      re: rx('^' + WHO + ' rolled \\[dice:(\\d)\\]\\s*\\[dice:(\\d)\\]'),
      make: function (m) { return { player: m[1], dice: [Number(m[2]), Number(m[3])] }; }
    },
    {
      type: 'win',
      re: rx('^(?:trophy\\s*)?' + WHO + ' won the game'),
      make: function (m) { return { player: m[1] }; }
    }
  ];

  // Lines we know about and don't care about. Anything that isn't a rule and
  // isn't in here gets reported as unknown, so we notice if colonist rewords
  // something.
  var IGNORED = [
    /^$/,
    / moved /, / automatically moved/, /\bis blocked by the Robber/i,
    / wants to give /, / proposed counter offer /, / blocked trading /, / unblocked trading /,
    / could not steal /, /^No player to steal from/, /^Players? (has no|don't have any) cards/i,
    / received .*\((?:\+\d+ VPs?)\)/, / passed from /, / lost /,
    /^Insufficient /, /^Not enough /, /^No resources left/, / can select \d+ of \d+ resource/,
    / has (reconnected|disconnected|left the game|started spectating|stopped spectating)/,
    / is inactive /, / has been permanently kicked/, / Resigned$/i,
    /^Bot /, /^Game (Paused|Resumed)/, /Karma/, /\bvote\b/i, / rematch /,
    /^Friendly Robber/i, /Friendly Robber is active/i, / Robber disabled /i,
    /^You (have reached|are the last player|cannot|can only|do not have|have no|need)/,
    /^(Cannot|Can only) /, /^Reconnecting/, /^Chat/, /^Welcome/i, /^Hello/i, /^=+$/,
    /^The game ended/, /^Game crashed/, /^Game ID:/, /^Please /, /^Half or more/
  ];

  // if a line has one of these words and we still couldn't parse it, the
  // counts are probably off, so it gets flagged
  var CARD_MOVING = /\b(got|discarded|gave|took from bank|stole|received starting resources)\b/;

  function clean(text) {
    return String(text == null ? '' : text)
      // drop any icon stuck on the front (avatar etc)
      .replace(/^(?:\s*\[other:[^\]]*\])+/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // One log line -> an event.
  // { type: 'ignored' } for noise, { type: 'unknown', critical } if we don't
  // recognise it.
  function parseLine(rawText) {
    var text = clean(rawText);
    for (var i = 0; i < RULES.length; i++) {
      var rule = RULES[i];
      var m = rule.re.exec(text);
      if (!m) continue;
      var ev = rule.make(m);
      if (!ev) continue;
      ev.type = rule.type;
      return ev;
    }
    for (var j = 0; j < IGNORED.length; j++) {
      if (IGNORED[j].test(text)) return { type: 'ignored' };
    }
    return { type: 'unknown', critical: CARD_MOVING.test(text), text: text };
  }

  // ---- working out the state ----

  function zeroes(keys) {
    var o = {};
    for (var i = 0; i < keys.length; i++) o[keys[i]] = 0;
    return o;
  }

  function newPlayer(name) {
    return {
      name: name,
      placeholder: false,
      res: zeroes(RESOURCES),
      // cards we know they have but not which ones (only outside 1v1).
      // goes negative when they lose a card we couldn't see
      unknown: 0,
      total: 0,
      dev: { bought: 0, played: zeroes(DEV_TYPES), unplayed: 0 },
      built: { road: 0, settlement: 0, city: 0 },
      freeRoads: 0
    };
  }

  function eventNames(ev) {
    var out = [];
    var fields = ['player', 'thief', 'victim', 'other'];
    for (var i = 0; i < fields.length; i++) {
      var v = ev[fields[i]];
      if (typeof v === 'string' && v !== YOU && v !== '') out.push(v);
    }
    return out;
  }

  // lines: [{ index, text }] in log order
  // opts.myName: your username, if we already know it
  function computeState(lines, opts) {
    opts = opts || {};
    lines = lines || [];

    var st = {
      mode: 'waiting',          // waiting | tracking | unsupported
      players: [],              // in order of first appearance
      me: null,
      opp: null,
      meSource: null,           // 'log' | 'saved'
      turns: 0,
      lastRoll: null,
      winner: null,
      lineCount: lines.length,
      recognized: 0,
      unknownLines: [],
      unreadCardLines: 0,       // card lines we couldn't parse
      desync: false,            // log disagreed with our count somewhere
      issues: [],
      bank: zeroes(RESOURCES),
      bankExact: true,
      devDeckLeft: DEV_DECK_TOTAL,
      devUnseen: {},
      // the placement phase before the first roll, for the starting-spot advisor
      setup: {
        settlements: [],        // who placed each setup settlement, in order
        starting: {},           // name -> cards from their second settlement
        done: false             // the game proper has started
      }
    };

    // pass 1: parse everything, collect names, figure out who "you" is
    var events = [];
    var names = [];
    var oppFromLog = null;
    var sawYou = false;
    for (var i = 0; i < lines.length; i++) {
      var ev = parseLine(lines[i].text);
      if (ev.type === 'ignored') continue;
      if (ev.type === 'unknown') {
        if (ev.critical) st.unreadCardLines++;
        if (ev.text && st.unknownLines.length < 40 && st.unknownLines.indexOf(ev.text) < 0) {
          st.unknownLines.push(ev.text);
        }
        continue;
      }
      ev.index = lines[i].index;
      events.push(ev);
      var found = eventNames(ev);
      for (var n = 0; n < found.length; n++) {
        if (names.indexOf(found[n]) < 0) names.push(found[n]);
      }
      if (ev.type === 'steal') {
        if (ev.thief === YOU) { oppFromLog = ev.victim; sawYou = true; }
        else if (ev.victim === YOU) { oppFromLog = ev.thief; sawYou = true; }
      }
    }
    st.recognized = events.length;

    if (names.length > 2) {
      st.mode = 'unsupported';
      st.playerCount = names.length;
      return st;
    }

    var others = function (name) {
      for (var k = 0; k < names.length; k++) if (names[k] !== name) return names[k];
      return null;
    };

    if (oppFromLog) {
      st.opp = oppFromLog;
      st.me = others(oppFromLog);
      st.meSource = 'log';
    } else if (opts.myName && names.indexOf(opts.myName) >= 0) {
      st.me = opts.myName;
      st.opp = others(opts.myName);
      st.meSource = 'saved';
    }

    var byName = {};
    var player = function (name) {
      if (!byName[name]) {
        byName[name] = newPlayer(name);
        st.players.push(byName[name]);
      }
      return byName[name];
    };
    for (var p = 0; p < names.length; p++) player(names[p]);

    // got a "You" line but never saw your name (top of the log is missing).
    // park the cards on a stand-in player so they aren't lost
    if (sawYou && !st.me) {
      st.me = 'You';
      player('You').placeholder = true;
    }
    var resolve = function (name) { return name === YOU ? st.me : name; };

    st.mode = st.players.length ? 'tracking' : 'waiting';

    var issue = function (ev, text) {
      st.desync = true;
      if (st.issues.length < 20) st.issues.push({ index: ev.index, text: text });
    };

    var give = function (pl, cards) {
      for (var c = 0; c < cards.length; c++) {
        if (pl.res[cards[c]] !== undefined) pl.res[cards[c]]++;
        else pl.unknown++;
      }
    };

    var take = function (pl, cards, ev, why) {
      for (var c = 0; c < cards.length; c++) {
        var card = cards[c];
        if (pl.res[card] === undefined) {
          // face-down card, no idea which one they lost
          pl.unknown--;
        } else if (pl.res[card] > 0) {
          pl.res[card]--;
        } else if (pl.unknown > 0) {
          // must have been one of the cards we couldn't see
          pl.unknown--;
        } else {
          issue(ev, pl.name + ' ' + why + ' ' + card + ' they were not known to hold');
        }
      }
    };

    // pass 2: apply the events in order
    for (var e = 0; e < events.length; e++) {
      var x = events[e];
      var pl = x.player ? player(x.player) : null;
      // anything other than placing pieces and handing out starting cards
      // means setup is over (or happened before the part of the log we have)
      if (x.type !== 'placed' && x.type !== 'starting' && x.type !== 'win') st.setup.done = true;
      switch (x.type) {
        case 'starting':
          if (!st.setup.done) st.setup.starting[x.player] = x.cards.slice();
          give(pl, x.cards);
          break;

        case 'got':
        case 'yop':
          give(pl, x.cards);
          break;

        case 'discard':
          take(pl, x.cards, x, 'discarded');
          break;

        case 'bankTrade':
          take(pl, x.gave, x, 'traded away');
          give(pl, x.took);
          break;

        case 'playerTrade': {
          var partner = player(x.other);
          take(pl, x.gave, x, 'traded away');
          give(partner, x.gave);
          take(partner, x.got, x, 'traded away');
          give(pl, x.got);
          break;
        }

        case 'steal': {
          var thiefName = resolve(x.thief);
          var victimName = resolve(x.victim);
          if (!thiefName || !victimName) break;
          var thief = player(thiefName);
          var victim = player(victimName);
          take(victim, x.cards, x, 'was robbed of');
          give(thief, x.cards);
          break;
        }

        case 'monopoly': {
          // monopoly takes all of that resource from everyone else, so they end
          // up at zero whatever we thought they had
          var known = 0;
          for (var q = 0; q < st.players.length; q++) {
            var o = st.players[q];
            if (o === pl) continue;
            known += o.res[x.resource];
            o.res[x.resource] = 0;
          }
          var extra = x.amount - known;
          if (extra > 0) {
            for (var r = 0; r < st.players.length && extra > 0; r++) {
              var o2 = st.players[r];
              if (o2 === pl || o2.unknown <= 0) continue;
              var use = Math.min(o2.unknown, extra);
              o2.unknown -= use;
              extra -= use;
            }
          }
          if (extra !== 0) {
            issue(x, 'Monopoly took ' + x.amount + ' ' + x.resource + ' but ' + known + ' were tracked');
          }
          pl.res[x.resource] += x.amount;
          break;
        }

        case 'bought':
          take(pl, COST.devcard, x, 'paid');
          pl.dev.bought++;
          break;

        case 'used':
          pl.dev.played[x.card]++;
          if (x.card === 'roadbuilding') pl.freeRoads = 2;
          break;

        case 'placed':
          // setup pieces are free. so are road building roads if colonist logs
          // them as "placed" (not sure it does, "built" is handled below too)
          pl.built[x.piece]++;
          if (x.piece === 'settlement' && !st.setup.done) st.setup.settlements.push(x.player);
          if (x.piece === 'road' && pl.freeRoads > 0) pl.freeRoads--;
          break;

        case 'built':
          pl.built[x.piece]++;
          if (x.piece === 'road' && pl.freeRoads > 0) {
            pl.freeRoads--; // free, from road building
          } else {
            take(pl, COST[x.piece], x, 'paid');
          }
          break;

        case 'roll':
          st.turns++;
          st.lastRoll = { player: x.player, sum: x.dice[0] + x.dice[1] };
          for (var f = 0; f < st.players.length; f++) st.players[f].freeRoads = 0;
          break;

        case 'win':
          st.winner = x.player;
          break;
      }
    }

    // totals
    var boughtTotal = 0;
    var playedTotals = zeroes(DEV_TYPES);
    for (var t = 0; t < st.players.length; t++) {
      var pp = st.players[t];
      var sum = pp.unknown;
      for (var u = 0; u < RESOURCES.length; u++) sum += pp.res[RESOURCES[u]];
      pp.total = Math.max(0, sum);
      if (pp.unknown !== 0) st.bankExact = false;

      var played = 0;
      for (var d = 0; d < DEV_TYPES.length; d++) {
        played += pp.dev.played[DEV_TYPES[d]];
        playedTotals[DEV_TYPES[d]] += pp.dev.played[DEV_TYPES[d]];
      }
      // played a card we never saw them buy (missed log line)
      if (played > pp.dev.bought) pp.dev.bought = played;
      pp.dev.unplayed = pp.dev.bought - played;
      boughtTotal += pp.dev.bought;
      delete pp.freeRoads;
    }
    for (var b = 0; b < RESOURCES.length; b++) {
      var held = 0;
      for (var h = 0; h < st.players.length; h++) held += st.players[h].res[RESOURCES[b]];
      st.bank[RESOURCES[b]] = Math.max(0, BANK_PER_RESOURCE - held);
    }
    if (st.desync || st.unreadCardLines) st.bankExact = false;
    st.devDeckLeft = Math.max(0, DEV_DECK_TOTAL - boughtTotal);
    for (var v = 0; v < DEV_TYPES.length; v++) {
      st.devUnseen[DEV_TYPES[v]] = Math.max(0, DEV_DECK[DEV_TYPES[v]] - playedTotals[DEV_TYPES[v]]);
    }

    return st;
  }

  NS.RESOURCES = RESOURCES;
  NS.DEV_TYPES = DEV_TYPES;
  NS.DEV_DECK = DEV_DECK;
  NS.YOU = YOU;
  NS.parseLine = parseLine;
  NS.computeState = computeState;
})(typeof globalThis !== 'undefined' ? globalThis : this);
