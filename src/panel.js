// The overlay panel. Sits in a shadow root so page CSS can't mess with it
// (and ours can't leak out). It's a dumb view, content.js hands it a view
// model and it draws that.
//
// Player names come straight from the page and other people pick them, so
// nothing in here uses innerHTML. Text always goes in as text.
(function (root) {
  'use strict';

  var NS = (root.ColonistAssist = root.ColonistAssist || {});

  var RES = ['lumber', 'brick', 'wool', 'grain', 'ore'];
  var RES_LABEL = { lumber: 'Lumber', brick: 'Brick', wool: 'Wool', grain: 'Grain', ore: 'Ore', desert: 'Desert' };
  var RES_COLOR = {
    lumber: '#3f9142', brick: '#cf6037', wool: '#9bcf52', grain: '#e6b82e', ore: '#8a97a6', desert: '#d9c58f'
  };
  var SVGNS = 'http://www.w3.org/2000/svg';
  // svg units per board unit (hex centre to corner). Big numbers so the
  // browser's minimum font size doesn't blow up the map's small text
  var MAP_SCALE = 100;
  var DEV_PLAYABLE = ['knight', 'roadbuilding', 'yearofplenty', 'monopoly'];
  var DEV_ALL = ['knight', 'vp', 'roadbuilding', 'yearofplenty', 'monopoly'];
  var DEV_SHORT = { knight: 'Knight', vp: 'VP', roadbuilding: 'Roads', yearofplenty: 'Plenty', monopoly: 'Monopoly' };
  var DEV_FULL = {
    knight: 'Knight', vp: 'Victory Point', roadbuilding: 'Road Building',
    yearofplenty: 'Year of Plenty', monopoly: 'Monopoly'
  };

  var CSS = [
    ':host { all: initial; }',
    '.panel { width: 272px; box-sizing: border-box; color: #e9eef4; background: rgba(17, 24, 34, .96);',
    '  border: 1px solid rgba(255, 255, 255, .14); border-radius: 10px; box-shadow: 0 8px 28px rgba(0, 0, 0, .45);',
    '  font: 12px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; overflow: hidden;',
    '  -webkit-user-select: none; user-select: none; }',
    '.head { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 10px; cursor: grab;',
    '  background: rgba(255, 255, 255, .07); touch-action: none; }',
    '.head.dragging { cursor: grabbing; }',
    '.title { font-weight: 700; letter-spacing: .02em; flex: none; }',
    '.summary { flex: 1; min-width: 0; text-align: right; color: #9fb0c3; white-space: nowrap;',
    '  overflow: hidden; text-overflow: ellipsis; }',
    '.iconbtn { all: unset; box-sizing: border-box; cursor: pointer; width: 22px; height: 22px; flex: none;',
    '  display: grid; place-items: center; border-radius: 5px; color: #c9d4e0; font-size: 12px; }',
    '.iconbtn:hover { background: rgba(255, 255, 255, .14); }',
    '.iconbtn:focus-visible, .link:focus-visible { outline: 2px solid #8fc1ff; outline-offset: 1px; }',
    '.scroll { overflow-y: auto; overscroll-behavior: contain; }',
    '.body { padding: 9px 10px; display: grid; gap: 9px; }',
    '.compact .scroll { display: none; }',
    '.setup { display: grid; gap: 6px; padding: 9px 10px; min-width: 0; border-bottom: 1px solid rgba(255, 255, 255, .1); }',
    '.setup-msg { display: grid; gap: 2px; }',
    '.pick { font-weight: 700; color: #fff; }',
    '.prompt { color: #ffcf7a; font-weight: 600; }',
    '.board { display: block; width: 100%; height: auto; }',
    '.board .hex polygon { stroke: rgba(0, 0, 0, .35); stroke-width: 4; }',
    '.board text { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-weight: 700;',
    '  text-anchor: middle; dominant-baseline: central; pointer-events: none; }',
    '.board .tok { fill: #f4ead0; stroke: rgba(0, 0, 0, .4); stroke-width: 3; }',
    '.board .num { font-size: 40px; fill: #2a2a2a; }',
    '.board .num.hot { fill: #c62828; }',
    '.board .port line { stroke: #b08d57; stroke-width: 7; }',
    '.board .port circle { stroke: rgba(0, 0, 0, .45); stroke-width: 3; }',
    '.board .port text { font-size: 26px; fill: #2a2a2a; }',
    '.board .port.empty { opacity: .4; }',
    '.board .mark { stroke: #fff; stroke-width: 7; }',
    '.board .rec { fill: #ffd54a; stroke: #3a2a00; stroke-width: 5; }',
    '.board .rec-n { font-size: 36px; fill: #3a2a00; }',
    '.board .partner { fill: none; stroke: #ffd54a; stroke-width: 7; stroke-dasharray: 12 8; }',
    '.board .spot { fill: transparent; cursor: pointer; }',
    '.board .spot:hover { stroke: #fff; stroke-width: 6; }',
    '.recs { display: grid; gap: 6px; }',
    '.recs:empty { display: none; }',
    '.rec-row { display: grid; grid-template-columns: 16px 1fr; gap: 6px; align-items: start; }',
    '.rank { width: 16px; height: 16px; border-radius: 50%; background: #ffd54a; color: #3a2a00; font-weight: 700;',
    '  font-size: 10px; line-height: 16px; text-align: center; margin-top: 1px; }',
    '.rec-main { display: grid; gap: 1px; min-width: 0; }',
    '.tile { white-space: nowrap; }',
    '.tile::before { content: ""; display: inline-block; width: 7px; height: 7px; border-radius: 2px; margin-right: 3px;',
    '  background: var(--c, #8a97a6); }',
    '.tile.lumber { --c: #3f9142; } .tile.brick { --c: #cf6037; } .tile.wool { --c: #9bcf52; }',
    '.tile.grain { --c: #e6b82e; } .tile.ore { --c: #8a97a6; }',
    '.sec { display: grid; gap: 5px; min-width: 0; }',
    '.sec + .sec { border-top: 1px solid rgba(255, 255, 255, .1); padding-top: 9px; }',
    '.row { display: flex; align-items: baseline; gap: 6px; min-width: 0; }',
    '.dot { width: 9px; height: 9px; border-radius: 50%; flex: none; align-self: center;',
    '  background: #8a97a6; box-shadow: 0 0 0 1.5px rgba(255, 255, 255, .8); }',
    '.name { font-weight: 700; font-size: 13px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.tag { flex: none; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: #9fb0c3; }',
    '.tag.opp { color: #ffb38a; }',
    '.spacer { flex: 1; }',
    '.count { flex: none; color: #c9d4e0; font-variant-numeric: tabular-nums; }',
    '.count b { color: #fff; font-size: 13px; }',
    '.res { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; }',
    '.chip { border-radius: 6px; padding: 3px 0 4px; text-align: center; background: rgba(255, 255, 255, .07);',
    '  border-top: 3px solid var(--c, #8a97a6); }',
    '.chip b { display: block; font-size: 18px; line-height: 1.15; font-variant-numeric: tabular-nums; }',
    '.chip span { display: block; font-size: 9px; letter-spacing: .04em; text-transform: uppercase; color: #a9b8c8; }',
    '.chip.zero b { color: #6f8094; }',
    '.small .chip b { font-size: 14px; }',
    '.chip.lumber { --c: #3f9142; } .chip.brick { --c: #cf6037; } .chip.wool { --c: #9bcf52; }',
    '.chip.grain { --c: #e6b82e; } .chip.ore { --c: #8a97a6; }',
    '@keyframes ca-up { from { background: rgba(80, 200, 120, .6); } to { background: rgba(255, 255, 255, .07); } }',
    '@keyframes ca-down { from { background: rgba(235, 90, 80, .6); } to { background: rgba(255, 255, 255, .07); } }',
    '.chip.up { animation: ca-up 1.4s ease-out; }',
    '.chip.down { animation: ca-down 1.4s ease-out; }',
    '@media (prefers-reduced-motion: reduce) { .chip.up, .chip.down { animation: none; } }',
    '.line { color: #c9d4e0; }',
    '.line b { color: #fff; font-variant-numeric: tabular-nums; }',
    '.pills { display: flex; flex-wrap: wrap; gap: 4px; }',
    '.pill { padding: 1px 6px; border-radius: 9px; background: rgba(255, 255, 255, .1); white-space: nowrap; }',
    '.pill b { margin-left: 4px; font-variant-numeric: tabular-nums; }',
    '.pill.zero { color: #6f8094; background: rgba(255, 255, 255, .04); }',
    '.muted { color: #9fb0c3; }',
    '.warn { color: #ffcf7a; }',
    '.msg { color: #c9d4e0; }',
    '.foot { display: flex; align-items: center; gap: 10px; color: #9fb0c3; font-size: 11px; min-width: 0; }',
    '.foot .status { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.link { all: unset; cursor: pointer; color: #8fc1ff; font-size: 11px; flex: none; }',
    '.link:hover { text-decoration: underline; }'
  ].join('\n');

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function add(parent) {
    for (var i = 1; i < arguments.length; i++) {
      if (arguments[i]) parent.appendChild(arguments[i]);
    }
    return parent;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function svgEl(tag, attrs, text) {
    var node = document.createElementNS(SVGNS, tag);
    if (attrs) for (var k in attrs) node.setAttribute(k, String(attrs[k]));
    if (text != null) node.textContent = String(text);
    return node;
  }

  function tileSpan(t) {
    return el('span', 'tile ' + t.res, RES_LABEL[t.res] + ' ' + t.num);
  }

  // what hovering a hex on the map says
  function hexTitle(t, i) {
    if (!t) return 'Hex ' + (i + 1) + ', not read yet';
    if (t.res === 'desert') return RES_LABEL.desert;
    return (RES_LABEL[t.res] || 'Hex ' + (i + 1) + ', couldn’t tell what it is') + (t.num ? ' ' + t.num : ', couldn’t read the number');
  }

  // builds lines like "<b>3</b> bought, <b>1</b> unplayed" without innerHTML
  function mixed(cls, parts) {
    var node = el('div', cls);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      node.appendChild(typeof p === 'number' ? el('b', '', p) : document.createTextNode(p));
    }
    return node;
  }

  function Panel(opts) {
    opts = opts || {};
    this.opts = opts;
    this.prefs = { left: 12, top: 72, collapsed: false };
    if (opts.prefs) {
      if (typeof opts.prefs.left === 'number') this.prefs.left = opts.prefs.left;
      if (typeof opts.prefs.top === 'number') this.prefs.top = opts.prefs.top;
      this.prefs.collapsed = !!opts.prefs.collapsed;
    }
    this.vm = { phase: 'idle' };
    this.lastKey = '';
    this.prev = {};        // last counts, for the flash on change
    this.prevGame = null;
    this.flashNote = '';
    this.flashTimer = 0;
    this._build();
  }

  Panel.prototype._build = function () {
    var self = this;
    var host = (this.host = document.createElement('div'));
    host.id = 'colonist-assist-host';
    host.style.cssText = 'position:fixed;z-index:2147483000;margin:0;padding:0;border:0;';
    var shadow = (this.shadow = host.attachShadow({ mode: 'open' }));
    add(shadow, el('style', '', CSS));

    var panel = (this.panel = el('div', 'panel'));
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Colonist 1v1 Assist');
    var head = (this.head = el('div', 'head'));
    this.summary = el('span', 'summary');
    var toggle = (this.toggle = el('button', 'iconbtn'));
    toggle.type = 'button';
    add(head, el('span', 'title', '1v1 Assist'), this.summary, toggle);
    this._buildSetup();
    this.body = el('div', 'body');
    this.scroll = el('div', 'scroll');
    add(this.scroll, this.setup, this.body);
    add(panel, head, this.scroll);
    add(shadow, panel);

    toggle.addEventListener('click', function () {
      self.prefs.collapsed = !self.prefs.collapsed;
      self._savePrefs();
      self._draw();
    });

    // drag by the header
    var drag = null;
    head.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || (e.target.closest && e.target.closest('button'))) return;
      drag = { dx: e.clientX - self.prefs.left, dy: e.clientY - self.prefs.top, id: e.pointerId };
      try { head.setPointerCapture(e.pointerId); } catch (err) { /* not fatal */ }
      head.classList.add('dragging');
      e.preventDefault();
    });
    head.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      self._place(e.clientX - drag.dx, e.clientY - drag.dy);
    });
    var endDrag = function (e) {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      drag = null;
      head.classList.remove('dragging');
      self._savePrefs();
    };
    head.addEventListener('pointerup', endDrag);
    head.addEventListener('pointercancel', endDrag);

    window.addEventListener('resize', function () { self._place(self.prefs.left, self.prefs.top); });

    (document.body || document.documentElement).appendChild(host);
    this._place(this.prefs.left, this.prefs.top);
    this._draw();
  };

  Panel.prototype._place = function (left, top) {
    var maxLeft = Math.max(0, window.innerWidth - 60);
    var maxTop = Math.max(0, window.innerHeight - 30);
    this.prefs.left = Math.round(Math.min(Math.max(0, left), maxLeft));
    this.prefs.top = Math.round(Math.min(Math.max(0, top), maxTop));
    this.host.style.left = this.prefs.left + 'px';
    this.host.style.top = this.prefs.top + 'px';
    // the starting-spot map makes the panel tall, keep it on screen
    this.scroll.style.maxHeight = Math.max(160, window.innerHeight - this.prefs.top - 44) + 'px';
  };

  Panel.prototype._savePrefs = function () {
    if (this.opts.onPrefs) {
      this.opts.onPrefs({ left: this.prefs.left, top: this.prefs.top, collapsed: this.prefs.collapsed });
    }
  };

  // out of sight while a screenshot of the board is taken. Comes back on its
  // own if the screenshot never arrives
  Panel.prototype.hideForCapture = function (hidden) {
    var self = this;
    this.host.style.visibility = hidden ? 'hidden' : '';
    if (this.captureTimer) clearTimeout(this.captureTimer);
    this.captureTimer = hidden ? setTimeout(function () { self.host.style.visibility = ''; }, 4000) : 0;
  };

  // show a message in the footer for a couple of seconds ("Copied" etc)
  Panel.prototype.flash = function (text) {
    var self = this;
    this.flashNote = text;
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(function () {
      self.flashNote = '';
      self.flashTimer = 0;
      self._draw();
    }, 2500);
    this._draw();
  };

  Panel.prototype.render = function (vm) {
    this.vm = vm || { phase: 'idle' };
    var key = JSON.stringify(this.vm);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this._draw();
  };

  Panel.prototype._draw = function () {
    var vm = this.vm;
    // re-attach if the page removed our element
    if (!this.host.isConnected) (document.body || document.documentElement).appendChild(this.host);

    // no game log on the page (lobby, menus), so hide completely
    var idle = vm.phase === 'idle';
    this.host.style.display = idle ? 'none' : '';
    var compact = idle || this.prefs.collapsed;
    this.panel.classList.toggle('compact', compact);
    this.toggle.textContent = this.prefs.collapsed ? '▸' : '▾';
    this.toggle.title = this.prefs.collapsed ? 'Expand' : 'Collapse';
    this.toggle.setAttribute('aria-label', this.toggle.title);
    this.toggle.setAttribute('aria-expanded', String(!this.prefs.collapsed));
    this.summary.textContent = this._summary(vm);
    this._drawSetup(compact ? null : vm.setup);

    var body = this.body;
    clear(body);
    if (compact) return;

    if (vm.phase === 'tracking') this._drawGame(body, vm);
    else add(body, add(el('div', 'sec'), el('div', 'msg', this._message(vm))));

    if (vm.warnings) {
      for (var i = 0; i < vm.warnings.length; i++) add(body, el('div', 'warn', vm.warnings[i]));
    }
    add(body, this._footer(vm));
  };

  Panel.prototype._summary = function (vm) {
    if (vm.phase === 'idle') return '';
    if (vm.phase === 'reading') return 'reading the log…';
    if (vm.phase === 'unsupported') return 'not a 1v1 game';
    if (this.prefs.collapsed && vm.setup && !vm.setup.hidden) return 'starting spots';
    if (vm.phase === 'empty') return 'game found';
    if (!this.prefs.collapsed) return '';
    var ps = vm.players || [];
    if (vm.identified && ps[0]) return ps[0].name + ' · ' + ps[0].total + (ps[0].total === 1 ? ' card' : ' cards');
    var bits = [];
    for (var i = 0; i < ps.length; i++) bits.push(ps[i].name + ' ' + ps[i].total);
    return bits.join(' · ');
  };

  Panel.prototype._message = function (vm) {
    if (vm.phase === 'reading') return 'Reading the game log…';
    if (vm.phase === 'unsupported') {
      return 'This game has ' + (vm.playerCount || 'more than two') + ' players. Card tracking only works in 1v1.';
    }
    if (vm.phase === 'empty') return 'Game found. Waiting for the first moves…';
    return '';
  };

  Panel.prototype._chips = function (res, flashKey) {
    var wrap = el('div', 'res');
    for (var i = 0; i < RES.length; i++) {
      var r = RES[i];
      var n = res[r] || 0;
      var chip = el('div', 'chip ' + r + (n === 0 ? ' zero' : ''));
      chip.title = RES_LABEL[r];
      if (flashKey) {
        var k = flashKey + '|' + r;
        var before = this.prev[k];
        if (before !== undefined && before !== n) chip.classList.add(n > before ? 'up' : 'down');
        this.prev[k] = n;
      }
      add(chip, el('b', '', n), el('span', '', RES_LABEL[r]));
      wrap.appendChild(chip);
    }
    return wrap;
  };

  Panel.prototype._drawPlayer = function (vm, p) {
    var self = this;
    var sec = el('div', 'sec player' + (p.role === 'me' ? ' small' : ''));

    var row = el('div', 'row');
    var dot = el('span', 'dot');
    if (p.color) dot.style.background = p.color;
    var name = el('span', 'name', p.name);
    name.title = p.name;
    add(row, dot, name);
    if (p.role === 'opp') add(row, el('span', 'tag opp', 'Opponent'));
    if (p.role === 'me') add(row, el('span', 'tag', 'You'));
    add(row, el('span', 'spacer'));
    add(row, mixed('count', [p.total, p.total === 1 ? ' card' : ' cards']));
    add(sec, row);

    add(sec, this._chips(p.res, 'p|' + p.name));
    if (p.unknown) {
      add(sec, el('div', 'muted', (p.unknown > 0 ? '+' : '−') + Math.abs(p.unknown) +
        (Math.abs(p.unknown) === 1 ? ' card' : ' cards') + ' of unknown type'));
    }

    add(sec, mixed('line', ['Dev cards: ', p.dev.bought, ' bought · ', p.dev.unplayed, ' unplayed']));
    var pills = el('div', 'pills');
    for (var i = 0; i < DEV_PLAYABLE.length; i++) {
      var d = DEV_PLAYABLE[i];
      var n = p.dev.played[d] || 0;
      var pill = el('span', 'pill' + (n ? '' : ' zero'), DEV_SHORT[d]);
      pill.title = DEV_FULL[d] + ' played: ' + n;
      add(pill, el('b', '', n));
      pills.appendChild(pill);
    }
    add(sec, pills);

    if (vm.canPick) {
      var pick = el('button', 'link', 'This is me');
      pick.type = 'button';
      pick.addEventListener('click', function () { if (self.opts.onPickMe) self.opts.onPickMe(p.name); });
      add(sec, pick);
    } else if (vm.canSwap && p.role === 'me') {
      var swap = el('button', 'link', 'Not you? Swap players');
      swap.type = 'button';
      swap.addEventListener('click', function () { if (self.opts.onPickMe) self.opts.onPickMe(vm.swapTo); });
      add(sec, swap);
    }
    return sec;
  };

  Panel.prototype._drawGame = function (body, vm) {
    // don't flash counts left over from the previous game
    if (this.prevGame !== vm.game) { this.prev = {}; this.prevGame = vm.game; }

    for (var i = 0; i < vm.players.length; i++) add(body, this._drawPlayer(vm, vm.players[i]));

    var bank = el('div', 'sec small');
    var row = el('div', 'row');
    add(row, el('span', 'name', 'Bank'));
    if (!vm.bankExact) add(row, el('span', 'tag', 'approx.'));
    add(row, el('span', 'spacer'), mixed('count', ['Dev deck ', vm.devDeckLeft]));
    add(bank, row, this._chips(vm.bank, 'bank'));

    var unseen = el('div', 'pills');
    unseen.title = 'Development cards that have not been played yet (still in the deck or in a hand)';
    for (var d = 0; d < DEV_ALL.length; d++) {
      var key = DEV_ALL[d];
      var n = vm.devUnseen[key];
      var pill = el('span', 'pill' + (n ? '' : ' zero'), DEV_SHORT[key]);
      pill.title = DEV_FULL[key] + ' not played yet: ' + n;
      add(pill, el('b', '', n));
      unseen.appendChild(pill);
    }
    add(bank, el('div', 'muted', 'Not played yet'), unseen);
    add(body, bank);

    if (vm.winner) add(body, el('div', 'line', 'Game over — ' + vm.winner + ' won.'));
  };

  // ---- starting spots ----

  Panel.prototype._link = function (text, title, fn) {
    var b = el('button', 'link', text);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', function () { if (fn) fn(); });
    return b;
  };

  // built once, then refilled on every draw
  Panel.prototype._buildSetup = function () {
    var self = this;
    this.setup = el('div', 'setup');
    this.setupHead = el('div', 'row');
    this.setupMsg = el('div', 'setup-msg');
    this.setupMap = el('div', 'map');
    this.setupMap.addEventListener('click', function (e) {
      var spot = e.target && e.target.closest ? e.target.closest('[data-vertex]') : null;
      if (spot && self.opts.onMarkSpot) self.opts.onMarkSpot(Number(spot.getAttribute('data-vertex')));
    });
    this.setupList = el('div', 'recs');
    this.setupNotes = el('div', 'setup-msg');
    add(this.setup, this.setupHead, this.setupMsg, this.setupMap, this.setupList, this.setupNotes);
  };

  Panel.prototype._drawSetup = function (s) {
    this.setup.style.display = s ? '' : 'none';
    if (!s) return;
    clear(this.setupHead);
    clear(this.setupMsg);
    clear(this.setupMap);
    clear(this.setupList);
    clear(this.setupNotes);

    add(this.setupHead, el('span', 'name', 'Starting spots'), el('span', 'spacer'));
    var open = !s.hidden;
    this.setupMsg.style.display = this.setupMap.style.display = this.setupNotes.style.display = open ? '' : 'none';
    if (!open) {
      add(this.setupHead, this._link('Show', 'Show the starting-spot helper', this.opts.onToggleSetup));
      return;
    }
    add(this.setupHead, this._link('Hide', 'Hide the starting-spot helper for this game', this.opts.onToggleSetup));

    if (s.title) add(this.setupMsg, el('div', 'pick', s.title));
    if (s.prompt) add(this.setupMsg, el('div', 'prompt', s.prompt));
    if (s.readNote) add(this.setupMsg, el('div', s.readFailed ? 'warn' : 'muted', s.readNote));
    if (s.help) add(this.setupMsg, el('div', 'muted', s.help));

    add(this.setupMap, this._drawMap(s));
    this._drawRecs(s);

    var i;
    for (i = 0; i < s.issues.length; i++) add(this.setupNotes, el('div', 'warn', s.issues[i]));
    for (i = 0; i < s.warnings.length; i++) add(this.setupNotes, el('div', 'warn', s.warnings[i]));
    if (s.marks.length) {
      add(this.setupNotes, this._link('Clear marked spots', 'Remove every settlement marked on the map', this.opts.onClearSpots));
    } else if (s.recs.length) {
      add(this.setupNotes, el('div', 'muted', 'When a settlement goes down, click its corner on the map.'));
    }
  };

  Panel.prototype._drawMap = function (s) {
    var A = NS.Advisor;
    var S = MAP_SCALE;
    var root = svgEl('svg', {
      viewBox: [-5.3 * S, -4.75 * S, 10.6 * S, 9.5 * S].join(' '),
      'class': 'board',
      role: 'img',
      'aria-label': 'Map of the board. Click a corner to mark a settlement there.'
    });
    var at = function (p) { return { cx: (p.x * S).toFixed(1), cy: (p.y * S).toFixed(1) }; };

    // ports first so the hexes cover the ends of the jetties
    A.PORTS.forEach(function (p, i) {
      var type = s.ports[i];
      var g = svgEl('g', { 'class': 'port' + (type ? '' : ' empty') });
      p.vertices.forEach(function (v) {
        var c = A.VERTICES[v];
        g.appendChild(svgEl('line', { x1: p.x * S, y1: p.y * S, x2: c.x * S, y2: c.y * S }));
      });
      var pos = at(p);
      g.appendChild(svgEl('circle', { cx: pos.cx, cy: pos.cy, r: 36, fill: type && type !== '3' ? RES_COLOR[type] : '#f4ead0' }));
      g.appendChild(svgEl('text', { x: pos.cx, y: pos.cy }, type === '3' ? '3:1' : type ? '2:1' : '?'));
      g.appendChild(svgEl('title', null, type === '3' ? '3:1 port' : type ? '2:1 ' + RES_LABEL[type] + ' port' :
        'Port ' + (i + 1) + (i < s.ports.length ? ', couldn’t be read' : ', not read yet')));
      root.appendChild(g);
    });

    A.HEXES.forEach(function (h, i) {
      var t = s.hexes[i]; // nothing here until the board has been read
      var pts = [];
      for (var k = 0; k < 6; k++) {
        var a = Math.PI / 180 * (60 * k - 90);
        pts.push(((h.x + 0.95 * Math.cos(a)) * S).toFixed(1) + ',' + ((h.y + 0.95 * Math.sin(a)) * S).toFixed(1));
      }
      var g = svgEl('g', { 'class': 'hex' });
      g.appendChild(svgEl('polygon', { points: pts.join(' '), fill: (t && RES_COLOR[t.res]) || '#2c3646' }));
      var pos = at(h);
      if (t && t.res !== 'desert') {
        g.appendChild(svgEl('circle', { 'class': 'tok', cx: pos.cx, cy: pos.cy, r: 34 }));
        g.appendChild(svgEl('text', { 'class': 'num' + (t.num === 6 || t.num === 8 ? ' hot' : ''), x: pos.cx, y: pos.cy }, t.num || '?'));
      }
      g.appendChild(svgEl('title', null, hexTitle(t, i)));
      root.appendChild(g);
    });

    var labels = {};
    s.marks.forEach(function (m) {
      labels[m.vertex] = m.label + ' (click to remove)';
      var pos = at(A.VERTICES[m.vertex]);
      root.appendChild(svgEl('circle', { 'class': 'mark', cx: pos.cx, cy: pos.cy, r: 25, fill: m.color || '#c9d4e0' }));
    });

    if (s.partner != null) {
      var pp = at(A.VERTICES[s.partner]);
      root.appendChild(svgEl('circle', { 'class': 'partner', cx: pp.cx, cy: pp.cy, r: 30 }));
      labels[s.partner] = 'Then the 2nd settlement here';
    }
    // best one last, so it's on top
    s.recs.slice().reverse().forEach(function (r) {
      var pos = at(A.VERTICES[r.vertex]);
      root.appendChild(svgEl('circle', { 'class': 'rec', cx: pos.cx, cy: pos.cy, r: 30 }));
      root.appendChild(svgEl('text', { 'class': 'rec-n', x: pos.cx, y: pos.cy }, r.rank));
      labels[r.vertex] = 'Suggestion ' + r.rank;
    });

    // click targets on every corner, over everything else
    A.VERTICES.forEach(function (c, v) {
      var pos = at(c);
      var spot = svgEl('circle', { 'class': 'spot', cx: pos.cx, cy: pos.cy, r: 30, 'data-vertex': v });
      spot.appendChild(svgEl('title', null, labels[v] || 'Click to mark a settlement here'));
      root.appendChild(spot);
    });
    return root;
  };

  Panel.prototype._drawRecs = function (s) {
    var list = this.setupList;
    s.recs.forEach(function (r) {
      var row = el('div', 'rec-row');
      var main = el('div', 'rec-main');
      var line = el('div', 'rec-line');
      add(line, el('b', '', r.pips + ' pips'));
      r.tiles.forEach(function (t) { add(line, document.createTextNode(' '), tileSpan(t)); });
      add(main, line);
      if (r.then) {
        var then = el('div', 'rec-line muted');
        add(then, document.createTextNode('then '), el('b', '', r.then.pips + ' pips'));
        r.then.tiles.forEach(function (t) { add(then, document.createTextNode(' '), tileSpan(t)); });
        if (r.then.port) add(then, document.createTextNode(' · ' + r.then.port));
        add(main, then);
      }
      if (r.notes.length) add(main, el('div', 'muted', r.notes.join(' · ')));
      add(row, el('span', 'rank', r.rank), main);
      add(list, row);
    });
    if (s.outlook) add(list, el('div', 'muted', s.outlook));
  };

  Panel.prototype._footer = function (vm) {
    var self = this;
    var foot = el('div', 'foot');
    var status = el('span', 'status', this.flashNote || vm.status || '');
    status.title = status.textContent;
    add(foot, status);

    var rescan = el('button', 'link', 'Rescan');
    rescan.type = 'button';
    rescan.title = 'Forget everything and read the game log again from the top';
    rescan.addEventListener('click', function () { if (self.opts.onRescan) self.opts.onRescan(); });

    var debug = el('button', 'link', 'Copy debug info');
    debug.type = 'button';
    debug.title = 'Copy what the tracker has read, for troubleshooting';
    debug.addEventListener('click', function () { if (self.opts.onCopyDebug) self.opts.onCopyDebug(); });

    return add(foot, rescan, debug);
  };

  NS.Panel = Panel;
})(typeof globalThis !== 'undefined' ? globalThis : this);
