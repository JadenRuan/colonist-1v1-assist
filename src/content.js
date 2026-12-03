// Glue: LogReader -> computeState -> Panel. Also keeps the saved prefs, and the
// board and settlements for the starting-spot advisor.
(function () {
  'use strict';

  var NS = globalThis.ColonistAssist;
  if (!NS || NS.started) return;
  NS.started = true;

  var VERSION = '0.2.0';
  var STORE_KEY = 'colonistAssist';

  // no chrome.storage when running outside the extension (tests), and it
  // throws after the extension gets reloaded
  var store = null;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) store = chrome.storage.local;
  } catch (err) { store = null; }

  var prefs = { myName: '', panel: null };

  function savePrefs() {
    if (!store) return;
    try {
      var data = {};
      data[STORE_KEY] = prefs;
      store.set(data);
    } catch (err) { /* extension got reloaded, ignore */ }
  }

  function loadPrefs(done) {
    if (!store) return done();
    try {
      store.get(STORE_KEY, function (data) {
        var saved = data && data[STORE_KEY];
        if (saved && typeof saved === 'object') {
          if (typeof saved.myName === 'string') prefs.myName = saved.myName;
          if (saved.panel && typeof saved.panel === 'object') prefs.panel = saved.panel;
        }
        done();
      });
    } catch (err) { done(); }
  }

  var reader = null;
  var panel = null;
  var lastState = null;
  var lastGood = null; // last view built from a complete log

  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  // ---- starting-spot advisor ----
  //
  // The board as it was read, and the corners the player clicked, for the
  // current game. Memory only: a new game starts it over (Rescan keeps it, see
  // onRescan below).
  var setup = null;
  var advice = { boardKey: '', ctx: null, recKey: '', recs: null };

  var RES_NAME = { lumber: 'Lumber', brick: 'Brick', wool: 'Wool', grain: 'Grain', ore: 'Ore' };
  // setup slot -> which of its owner's settlements it is. Slots 0 and 3 are the
  // first player's, 1 and 2 the second player's
  var ORDINAL = ['1st', '1st', '2nd', '2nd'];

  function setupFor(generation) {
    if (!setup || setup.game !== generation) {
      setup = { game: generation, board: null, readError: '', slots: [null, null, null, null], hidden: false };
    }
    return setup;
  }

  function currentSetup() {
    return reader ? setupFor(reader.generation) : null;
  }

  function otherPlayer(st, name) {
    for (var i = 0; i < st.players.length; i++) {
      if (st.players[i].name !== name && !st.players[i].placeholder) return st.players[i].name;
    }
    return null;
  }

  function portName(port) {
    return port === '3' ? '3:1 port' : '2:1 ' + RES_NAME[port] + ' port';
  }

  function nameList(list) {
    return list.map(function (r) { return RES_NAME[r] || r; }).join(', ');
  }

  function describeOption(A, ctx, opt, rank, ownFirst) {
    var info = A.spotInfo(ctx, opt.vertex);
    var notes = [];
    if (info.port) notes.push(portName(info.port));
    var pair = opt.partner != null ? [opt.vertex, opt.partner] : ownFirst != null ? [ownFirst, opt.vertex] : null;
    if (pair) {
      var miss = A.missing(ctx, pair);
      notes.push((opt.partner != null ? 'together: ' : 'with the 1st: ') +
        (miss.length ? 'no ' + nameList(miss) : 'all 5 resources'));
    }
    var then = null;
    if (opt.partner != null) {
      var p = A.spotInfo(ctx, opt.partner);
      then = { pips: p.pips, tiles: p.tiles, port: p.port ? portName(p.port) : '' };
    }
    return { rank: rank, vertex: opt.vertex, pips: info.pips, tiles: info.tiles, notes: notes, then: then };
  }

  // still placing the starting settlements?
  function setupActive(st) {
    return !!st && st.mode !== 'unsupported' && !st.setup.done && st.setup.settlements.length < 4;
  }

  // the starting-spot section of the panel, or null when it has nothing to do
  function buildSetupVm(st, snap) {
    var A = NS.Advisor;
    if (!A || !setupActive(st)) return null;
    var placed = st.setup.settlements;
    var s = setupFor(snap.generation);
    if (s.hidden) return { hidden: true };

    var first = placed[0] || null;
    var second = placed[1] || (first ? otherPlayer(st, first) : null);
    var owner = function (slot) { return slot === 0 || slot === 3 ? first : second; };
    var whose = function (name, slot, start) {
      if (name && name === st.me) return (start ? 'Your ' : 'your ') + ORDINAL[slot] + ' settlement';
      if (name) return name + '’s ' + ORDINAL[slot] + ' settlement';
      // the second player's name isn't in the log until they place
      if (st.me && first === st.me) return (start ? 'Your ' : 'your ') + 'opponent’s ' + ORDINAL[slot] + ' settlement';
      return 'Pick ' + (slot + 1) + ' of 4';
    };
    var who = function (name, slot) {
      if (name && name === st.me) return 'you';
      return name || (slot === 0 || slot === 3 ? 'first player' : 'second player');
    };

    var board = s.board;
    var complete = !!board && A.isComplete(board.hexes);
    var vm = {
      hidden: false,
      hexes: board ? board.hexes : [],
      ports: board ? board.ports : [],
      title: '',
      prompt: '',
      help: '',
      issues: board ? board.issues : [],
      warnings: [],
      marks: [],
      recs: [],
      partner: null,
      outlook: '',
      readNote: '',
      readFailed: false
    };

    // how the last try at reading the board went
    if (s.readError) {
      vm.readNote = s.readError;
      vm.readFailed = true;
    } else if (complete) {
      vm.readNote = 'Read off the screen. ' + (cutOff() ? 'Check the map against the board.'
        : 'If the map doesn’t match the board, ' + (shortcut ? 'press ' + shortcut : 'click the extension’s icon') + ' again.');
    } else if (board) {
      vm.readNote = 'Part of the board couldn’t be read, so there are no suggestions yet.';
      vm.readFailed = true;
    }
    if (!board) vm.help = howToRead('read the board off the screen');
    else if (!complete) vm.help = 'Make sure nothing covers the board. ' + howToRead('read it again');

    for (var k = 0; k < 4; k++) {
      if (s.slots[k] == null) continue;
      vm.marks.push({ vertex: s.slots[k], color: snap.colors[owner(k)] || '', label: whose(owner(k), k, true) });
    }
    // the log says a settlement went down, but not where
    for (var m = 0; m < placed.length; m++) {
      if (s.slots[m] == null) {
        vm.prompt = 'Click ' + whose(placed[m], m, false) + ' on the map';
        break;
      }
    }

    var filled = 0;
    while (filled < 4 && s.slots[filled] != null) filled++;
    var pick = Math.max(placed.length, filled);
    vm.title = pick < 4 ? whose(owner(pick), pick, true) : 'All four settlements are marked';

    if (!complete) return vm;
    vm.warnings = A.checkBoard(board.hexes).slice(0, 2);

    // the second settlement hands out its cards, which the log shows. if they
    // don't fit where it's marked, the board or the click is wrong
    [2, 3].forEach(function (slot) {
      var name = owner(slot);
      var got = name && st.setup.starting[name];
      if (s.slots[slot] == null || !got) return;
      var expected = A.startingCards(board.hexes, s.slots[slot]);
      var actual = got.slice().sort();
      if (expected.join() !== actual.join()) {
        vm.warnings.push(whose(name, slot, true) + ' is marked next to ' + (nameList(expected) || 'nothing') +
          ', but the log says it gave ' + (nameList(actual) || 'nothing') + '.');
      }
    });

    if (pick >= 4) return vm;
    var boardKey = JSON.stringify([board.hexes, board.ports]);
    if (advice.boardKey !== boardKey) {
      advice.boardKey = boardKey;
      advice.ctx = A.analyze({ hexes: board.hexes, ports: board.ports });
      advice.recKey = '';
    }
    var recKey = s.slots.join(',') + '|' + pick;
    if (advice.recKey !== recKey) {
      advice.recKey = recKey;
      advice.recs = A.recommend(advice.ctx, s.slots, pick, 3);
    }
    var ctx = advice.ctx;
    var res = advice.recs;
    var ownFirst = pick === 2 ? s.slots[1] : pick === 3 ? s.slots[0] : null;
    vm.recs = res.options.map(function (opt, i) { return describeOption(A, ctx, opt, i + 1, ownFirst); });
    var top = res.options[0];
    if (top && top.partner != null) vm.partner = top.partner;
    if (top && res.lookahead && top.mine.length === 2 && top.theirs.length === 2) {
      var other = pick === 0 || pick === 3 ? 1 : 0;
      vm.outlook = 'Likely end of setup: ' + who(owner(pick), pick) + ' ' + A.totalPips(ctx, top.mine) + ' pips, ' +
        who(owner(other), other) + ' ' + A.totalPips(ctx, top.theirs) + '.';
    }
    return vm;
  }

  // ---- reading the board off the screen ----
  //
  // src/background.js takes a screenshot when the icon or the shortcut is
  // used, and sends it here. The panel is hidden while it's taken, in case it
  // sits over the board.

  var BEFORE = 'colonist-assist:before-capture';
  var CAPTURED = 'colonist-assist:captured';
  var shortcut = '';

  function hasRuntime() {
    try {
      return typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.onMessage && !!chrome.runtime.id;
    } catch (err) {
      return false; // extension got reloaded
    }
  }

  // After the extension is reloaded or updated, this copy of the script keeps
  // running in tabs that were already open, but it's cut off: the screenshot
  // can't reach it any more. Only reloading the tab fixes that.
  var hadRuntime = hasRuntime();
  function cutOff() {
    return hadRuntime && !hasRuntime();
  }

  function howToRead(what) {
    if (cutOff()) return 'The extension was reloaded, so reload this tab to have it read the board.';
    return (shortcut ? 'Press ' + shortcut + ' or click' : 'Click') + ' the extension’s icon to ' + what + '.';
  }

  // after the page has repainted (with the panel hidden)
  function afterPaint(fn) {
    var done = false;
    var finish = function () { if (!done) { done = true; fn(); } };
    requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(finish, 20); }); });
    setTimeout(finish, 200);
  }

  // data: URL -> RGBA pixels. Decoded from bytes rather than loaded as an
  // image, so the page's content security policy has no say in it
  function decodeImage(dataUrl, done) {
    try {
      var bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      createImageBitmap(new Blob([bytes], { type: 'image/png' })).then(function (bmp) {
        var canvas = document.createElement('canvas');
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        var ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0);
        done(null, ctx.getImageData(0, 0, bmp.width, bmp.height));
      }, function (err) { done(err || new Error('decode failed')); });
    } catch (err) {
      done(err);
    }
  }

  function readScreenshot(pixels) {
    var scale = pixels.width / window.innerWidth;
    var region = null;
    // the board is drawn on this canvas; only look where it is
    var canvas = document.getElementById('game-canvas');
    if (canvas) {
      var r = canvas.getBoundingClientRect();
      if (r.width > 50 && r.height > 50) region = { x: r.left * scale, y: r.top * scale, w: r.width * scale, h: r.height * scale };
    }
    return NS.BoardReader.read(pixels, { region: region, scale: scale });
  }

  function boardRead(result) {
    var s = currentSetup();
    if (!s || !panel) return;
    if (!result.ok) {
      s.readError = result.error; // and keep the board from before, if there is one
      panel.flash('Couldn’t read the board');
    } else {
      s.board = {
        text: result.text, hexes: result.hexes, ports: result.ports,
        tokens: result.tokens, issues: result.issues.slice(0, 3)
      };
      s.readError = '';
      if (window.console) console.info('[Colonist 1v1 Assist] board read off the screen: ' + result.text);
      if (!setupActive(lastState) || s.hidden) panel.flash('Read the board (' + result.tokens + ' of 18 numbers)');
    }
    update();
  }

  // a screenshot (or why there isn't one) from the background worker
  function handleCapture(msg) {
    if (panel) panel.hideForCapture(false);
    if (!msg || msg.error || !msg.dataUrl) {
      boardRead({ ok: false, error: 'Couldn’t take a screenshot' + (msg && msg.error ? ': ' + msg.error : '.') });
      return;
    }
    decodeImage(msg.dataUrl, function (err, pixels) {
      if (err) {
        boardRead({ ok: false, error: 'Couldn’t open the screenshot.' });
        return;
      }
      var result;
      try {
        result = readScreenshot(pixels);
      } catch (e) {
        if (window.console) console.error('[Colonist 1v1 Assist]', e);
        result = { ok: false, error: 'Something went wrong reading the board.' };
      }
      boardRead(result);
    });
  }

  function listenForCaptures() {
    if (!hasRuntime()) return;
    try {
      chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
        if (!msg || sender.tab) return false; // only from our own background worker
        if (msg.type === BEFORE) {
          if (panel) panel.hideForCapture(true);
          afterPaint(function () { sendResponse({ ok: true }); });
          return true;
        }
        if (msg.type === CAPTURED) handleCapture(msg);
        return false;
      });
      chrome.runtime.sendMessage({ type: 'colonist-assist:shortcut' }, function (res) {
        if (chrome.runtime.lastError) return;
        if (res && typeof res.shortcut === 'string' && res.shortcut !== shortcut) {
          shortcut = res.shortcut;
          update();
        }
      });
    } catch (err) {
      // extension got reloaded underneath us
    }
  }

  // click on a corner of the map: mark the next settlement there, or unmark it
  function markSpot(vertex) {
    var s = currentSetup();
    if (!s || !NS.Advisor) return;
    var at = s.slots.indexOf(vertex);
    if (at >= 0) {
      s.slots[at] = null;
    } else if (!NS.Advisor.isLegal(vertex, s.slots)) {
      panel.flash('Too close to another settlement');
      return;
    } else if (s.slots.indexOf(null) < 0) {
      panel.flash('All four settlements are marked already');
      return;
    } else {
      s.slots[s.slots.indexOf(null)] = vertex;
    }
    update();
  }

  function clearSpots() {
    var s = currentSetup();
    if (!s) return;
    s.slots = [null, null, null, null];
    update();
  }

  function toggleSetup() {
    var s = currentSetup();
    if (!s) return;
    s.hidden = !s.hidden;
    update();
  }

  function playerVm(p, role, colors) {
    return {
      name: p.name,
      role: role,
      color: colors[p.name] || '',
      total: p.total,
      res: p.res,
      unknown: p.unknown,
      dev: { bought: p.dev.bought, unplayed: p.dev.unplayed, played: p.dev.played }
    };
  }

  function buildVm(snap) {
    if (snap.status === 'nolog') {
      lastGood = null;
      return { phase: 'idle' };
    }

    // while we're still catching up the log has holes in it. stale numbers
    // beat numbers computed from half a log
    if (snap.reading && snap.missing > 0) {
      if (lastGood && lastGood.game === snap.generation) {
        var stale = {};
        for (var k in lastGood) stale[k] = lastGood[k];
        stale.status = 'Catching up on the log…';
        // clicks and a newly read board still have to show up while we catch up
        stale.setup = buildSetupVm(lastState, snap);
        return stale;
      }
      return { phase: 'reading', status: '' };
    }

    var st = (lastState = NS.computeState(snap.lines, { myName: prefs.myName }));

    // the log told us who we are, remember the name for next time
    if (st.meSource === 'log' && st.me && st.me !== prefs.myName) {
      var mine = null;
      for (var i = 0; i < st.players.length; i++) if (st.players[i].name === st.me) mine = st.players[i];
      if (mine && !mine.placeholder) {
        prefs.myName = st.me;
        savePrefs();
      }
    }

    var warnings = [];
    if (snap.missing > 0) {
      warnings.push(plural(snap.missing, 'log line') + ' could not be read, so counts may be off. Try Rescan.');
    }
    if (st.unreadCardLines > 0) {
      warnings.push(plural(st.unreadCardLines, 'card line') + ' not understood. Colonist must be set to English.');
    } else if (st.recognized === 0 && snap.lines.length >= 8) {
      warnings.push('Cannot make sense of the log. Colonist must be set to English.');
    }
    if (st.desync) {
      warnings.push('The log contradicted the count ' + plural(st.issues.length, 'time') + ', so numbers may be off.');
    }

    var status = 'Live · ' + plural(snap.lines.length, 'log line');

    if (st.mode === 'unsupported') {
      lastGood = null;
      return { phase: 'unsupported', playerCount: st.playerCount, status: status };
    }
    if (st.mode === 'waiting') {
      return { phase: 'empty', game: snap.generation, status: status, warnings: warnings, setup: buildSetupVm(st, snap) };
    }

    var identified = !!(st.me && st.opp);
    var ordered = [];
    for (var a = 0; a < st.players.length; a++) if (st.players[a].name === st.opp) ordered.push(playerVm(st.players[a], 'opp', snap.colors));
    for (var b = 0; b < st.players.length; b++) {
      var p = st.players[b];
      if (p.name === st.opp) continue;
      ordered.push(playerVm(p, p.name === st.me ? 'me' : null, snap.colors));
    }

    var vm = {
      phase: 'tracking',
      game: snap.generation,
      players: ordered,
      identified: identified,
      // two players and we don't know which one is you yet
      canPick: !st.me && st.players.length === 2,
      // going off a saved name, so let them fix it if it's wrong
      canSwap: identified && st.meSource === 'saved',
      swapTo: st.opp,
      bank: st.bank,
      bankExact: st.bankExact,
      devDeckLeft: st.devDeckLeft,
      devUnseen: st.devUnseen,
      winner: st.winner,
      warnings: warnings,
      status: status,
      setup: buildSetupVm(st, snap)
    };
    if (snap.missing === 0) lastGood = vm;
    return vm;
  }

  function update() {
    if (!panel || !reader) return;
    panel.render(buildVm(reader.snapshot()));
  }

  function pickMe(name) {
    if (!name) return;
    prefs.myName = name;
    savePrefs();
    update();
  }

  function debugText() {
    var st = lastState;
    return JSON.stringify({
      extension: 'Colonist 1v1 Assist ' + VERSION,
      when: new Date().toISOString(),
      page: location.origin + location.pathname,
      language: document.documentElement.lang || navigator.language,
      window: [window.innerWidth, window.innerHeight],
      reader: reader ? reader.debugInfo() : null,
      state: st ? {
        mode: st.mode, me: st.me, opp: st.opp, meSource: st.meSource,
        turns: st.turns, lineCount: st.lineCount, recognized: st.recognized,
        unreadCardLines: st.unreadCardLines, desync: st.desync,
        issues: st.issues, unknownLines: st.unknownLines,
        players: st.players, bank: st.bank, devDeckLeft: st.devDeckLeft,
        setup: st.setup
      } : null,
      advisor: setup ? {
        board: setup.board ? setup.board.text : null, tokens: setup.board ? setup.board.tokens : 0,
        issues: setup.board ? setup.board.issues : [], readError: setup.readError,
        spots: setup.slots, hidden: setup.hidden
      } : null,
      screenshots: { shortcut: shortcut, connected: hasRuntime(), cutOff: cutOff() }
    }, null, 1);
  }

  function copyDebug() {
    var text = debugText();
    var ok = function () { panel.flash('Debug info copied'); };
    var toConsole = function () {
      // last resort, they can copy it out of the console
      console.log('[Colonist 1v1 Assist] debug info:\n' + text);
      panel.flash('Could not copy: see the console (F12)');
    };
    var fallback = function () {
      try {
        var area = document.createElement('textarea');
        area.value = text;
        area.style.cssText = 'position:fixed;left:-9999px;top:0;';
        document.body.appendChild(area);
        area.select();
        var done = document.execCommand('copy');
        area.remove();
        if (done) ok(); else toConsole();
      } catch (err) {
        toConsole();
      }
    };
    try {
      navigator.clipboard.writeText(text).then(ok, fallback);
    } catch (err) {
      fallback();
    }
  }

  function begin() {
    panel = new NS.Panel({
      prefs: prefs.panel,
      onPrefs: function (p) { prefs.panel = p; savePrefs(); },
      onPickMe: pickMe,
      onRescan: function () {
        lastGood = null;
        // Rescan is for log trouble, it shouldn't throw away the board
        var keep = currentSetup();
        reader.rescan(); // redraws straight away, with a fresh setup
        if (keep) {
          keep.game = reader.generation;
          setup = keep;
          update();
        }
      },
      onCopyDebug: copyDebug,
      onMarkSpot: markSpot,
      onClearSpots: clearSpots,
      onToggleSetup: toggleSetup
    });
    reader = new NS.LogReader({ onChange: update });
    reader.start();
    listenForCaptures();
    NS.reader = reader;
    NS.panel = panel;
    NS.debugText = debugText;
    NS.handleCapture = handleCapture; // the tests feed screenshots in here
  }

  loadPrefs(begin);
})();
