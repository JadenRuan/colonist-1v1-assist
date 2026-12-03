// Reads colonist's game log off the page and hands tracker.js one line of
// text per row, with icons replaced by tokens ("Bob got [lumber] [brick]").
//
// Only looks at what's actually rendered. The catch is that the log is a
// virtual list: rows scrolled out of view aren't in the DOM at all. Each row
// has a data-index, so we can tell when some are missing. When that happens
// we scroll the log to the missing rows, read them, and scroll back.
//
// NOTE: selectors and icon names match colonist as of Nov 2026 (worked in a
// real game then). They'll change at some point.
(function (root) {
  'use strict';

  var NS = (root.ColonistAssist = root.ColonistAssist || {});

  // icon filename (minus the build hash) -> token
  var SRC_TOKENS = {
    card_lumber: 'lumber',
    card_brick: 'brick',
    card_wool: 'wool',
    card_grain: 'grain',
    card_ore: 'ore',
    card_rescardback: 'rescard',
    card_devcardback: 'devcard',
    card_knight: 'knight',
    card_vp: 'vp',
    card_monopoly: 'monopoly',
    card_roadbuilding: 'roadbuilding',
    card_yearofplenty: 'yearofplenty'
  };

  // fallback: go by the alt text
  var ALT_TOKENS = {
    'lumber': 'lumber', 'wood': 'lumber',
    'brick': 'brick',
    'wool': 'wool', 'sheep': 'wool',
    'grain': 'grain', 'wheat': 'grain',
    'ore': 'ore',
    'resource card': 'rescard',
    'development card': 'devcard',
    'knight': 'knight',
    'point': 'vp', 'victory point': 'vp',
    'monopoly': 'monopoly',
    'road building': 'roadbuilding',
    'year of plenty': 'yearofplenty',
    'road': 'road',
    'settlement': 'settlement',
    'city': 'city',
    'robber': 'robber'
  };

  var MAX_FILL_STEPS = 400;
  var MAX_FILL_MS = 12000;
  var MAX_ROW_ATTEMPTS = 3;

  function baseName(src) {
    if (!src) return '';
    var path = String(src).split(/[?#]/)[0];
    return path.slice(path.lastIndexOf('/') + 1).toLowerCase().split('.')[0];
  }

  function classifyImg(img) {
    var base = baseName(img.getAttribute('src'));
    if (SRC_TOKENS[base]) return SRC_TOKENS[base];
    var alt = (img.getAttribute('alt') || '').trim().toLowerCase();
    if (ALT_TOKENS[alt]) return ALT_TOKENS[alt];
    var dice = /^dice_(\d)$/.exec(alt) || /^dice_(\d)$/.exec(base);
    if (dice) return 'dice:' + dice[1];
    if (/^road_/.test(base)) return 'road';
    if (/^settlement_/.test(base)) return 'settlement';
    if (/^city_(?!wall)/.test(base)) return 'city';
    return 'other:' + (alt || base || 'icon').replace(/[\[\]]/g, '');
  }

  // names are rendered as <span style="font-weight:600;color:...">
  function isNameSpan(el) {
    if (el.tagName !== 'SPAN' || !el.style) return false;
    return !!el.style.color && /^(600|700|bold)$/.test(el.style.fontWeight);
  }

  function tidy(text) {
    // colonist wraps usernames in U+E000 / U+E001, strip those
    return text.replace(/[\uE000\uE001]/g, '').replace(/\s+/g, ' ').trim();
  }

  // one log row -> { text, names: [{ name, color }] }
  function serializeMessage(msgEl) {
    var parts = [];
    var names = [];
    (function walk(node) {
      for (var child = node.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3) {
          parts.push(child.nodeValue);
        } else if (child.nodeType === 1) {
          if (child.tagName === 'IMG') {
            parts.push(' [' + classifyImg(child) + '] ');
            continue;
          }
          var cls = typeof child.className === 'string' ? child.className : '';
          if (/avatar/i.test(cls)) continue; // player icon at the start of the row
          if (isNameSpan(child)) {
            var name = tidy(child.textContent || '');
            if (name) names.push({ name: name, color: child.style.color });
          }
          walk(child);
        }
      }
    })(msgEl);
    return { text: tidy(parts.join('')), names: names };
  }

  function messageOf(item) {
    return item.querySelector('[class*="feedMessage"]') || item.firstElementChild;
  }

  // Chat rows use the same component but start with "username:". Never read
  // those as log lines, anyone can type "got lumber" into chat.
  function isChatMessage(msg) {
    return !!msg.querySelector('[class*="username-"]');
  }

  function isVisible(sc) {
    return sc.clientHeight > 0 && sc.isConnected;
  }

  function isAtBottom(sc, slack) {
    return sc.scrollHeight - sc.scrollTop - sc.clientHeight <= (slack == null ? 3 : slack);
  }

  function rowTop(item) {
    var m = /translateY\((-?[\d.]+)px\)/.exec((item.style && item.style.transform) || '');
    return m ? parseFloat(m[1]) : item.offsetTop;
  }

  // first + last rendered row, cheap way to tell if the list redrew
  function edgeKeys(sc) {
    var all = sc.querySelectorAll('[data-index]');
    return {
      lo: all.length ? all[0].getAttribute('data-index') : '',
      hi: all.length ? all[all.length - 1].getAttribute('data-index') : ''
    };
  }

  // the log's scroll container, or null if there's no log on the page
  function findLogScroller(doc) {
    var candidates = Array.prototype.slice.call(doc.querySelectorAll('[class*="virtualContainer"]'));
    if (!candidates.length) {
      // class names changed? fall back on structure: rows have data-index and
      // sit two levels under the scroller
      var icon = doc.querySelector('[data-index] img[class*="lobbyChatTextIcon"]');
      var item = icon && icon.closest('[data-index]');
      if (item && item.parentElement && item.parentElement.parentElement) {
        candidates.push(item.parentElement.parentElement);
      }
    }
    // prefer a list with real log rows, then anything row-like (in case the
    // row class got renamed), then an empty list (game just started)
    var loose = null;
    var empty = null;
    for (var i = 0; i < candidates.length; i++) {
      var sc = candidates[i];
      var wrapper = sc.parentElement;
      if (wrapper && wrapper.querySelector('input, textarea')) continue; // that's the chat
      var items = sc.querySelectorAll('[data-index]');
      if (!items.length) {
        if (!empty) empty = sc;
        continue;
      }
      var chat = false;
      for (var j = 0; j < items.length; j++) {
        var msg = messageOf(items[j]);
        if (msg && isChatMessage(msg)) { chat = true; break; }
      }
      if (chat) continue;
      if (sc.querySelector('[data-index] [class*="feedMessage"]')) return sc;
      if (!loose) loose = sc;
    }
    return loose || empty;
  }

  function LogReader(opts) {
    opts = opts || {};
    this.doc = opts.doc || document;
    this.win = opts.win || window;
    this.onChange = opts.onChange || function () {};

    this.rows = new Map();       // index -> line text
    this.colors = {};            // name -> colour colonist uses for them
    this.maxIndex = -1;
    this.contig = 0;             // everything below this index is read
    this.attempts = new Map();   // index -> failed attempts
    this.unreadable = new Set(); // rows we gave up on
    this.generation = 0;         // goes up when we notice a different log

    this.scroller = null;
    this.observer = null;
    this.pointerInside = false;
    this.endTotal = 0;           // list height last time we saw the final row
    this.tailDirty = false;      // list has grown since
    this.filling = false;
    this.fillTimer = 0;
    this.fillFailures = 0;
    this.lastFillAt = 0;
    this.scanTimer = 0;
    this.interval = 0;
    this.emptySince = 0;         // when the log was first seen empty
    this.lastEmitKey = '';
    this.trace = [];             // recent activity, shows up in "Copy debug info"

    var self = this;
    this._onEnter = function () { self.pointerInside = true; };
    this._onLeave = function () {
      self.pointerInside = false;
      if (self._needsFill()) self._scheduleFill(true);
    };
    this._onVisible = function () { self._queueScan(); };
  }

  LogReader.prototype.start = function () {
    var self = this;
    this.stop();
    this.interval = this.win.setInterval(function () { self._scan(); }, 1000);
    this.doc.addEventListener('visibilitychange', this._onVisible);
    this._scan();
  };

  LogReader.prototype.stop = function () {
    if (this.interval) this.win.clearInterval(this.interval);
    if (this.fillTimer) this.win.clearTimeout(this.fillTimer);
    if (this.scanTimer) this.win.clearTimeout(this.scanTimer);
    this.interval = this.fillTimer = this.scanTimer = 0;
    this.doc.removeEventListener('visibilitychange', this._onVisible);
    this._attach(null);
  };

  // throw everything away and read the log again
  LogReader.prototype.rescan = function () {
    this._reset();
    this._scan();
    this._emit(true);
  };

  LogReader.prototype.snapshot = function () {
    var lines = [];
    for (var i = 0; i <= this.maxIndex; i++) {
      var text = this.rows.get(i);
      if (text !== undefined) lines.push({ index: i, text: text });
    }
    return {
      status: this.scroller ? 'log' : 'nolog',
      lines: lines,
      missing: this._missingCount(),
      // true while we're scrolling the log to catch up (or about to)
      reading: this.filling || (!!this.fillTimer && !this.fillFailures),
      colors: this.colors,
      generation: this.generation
    };
  };

  LogReader.prototype.debugInfo = function () {
    var snap = this.snapshot();
    var sc = this.scroller;
    return {
      status: snap.status,
      rows: this.rows.size,
      maxIndex: this.maxIndex,
      missing: snap.missing,
      unreadable: Array.from(this.unreadable).slice(0, 20),
      generation: this.generation,
      tailDirty: this.tailDirty,
      fillFailures: this.fillFailures,
      trace: this.trace.slice(),
      scroller: sc ? {
        className: String(sc.className),
        parentClass: sc.parentElement ? String(sc.parentElement.className) : null,
        scrollTop: Math.round(sc.scrollTop),
        scrollHeight: sc.scrollHeight,
        clientHeight: sc.clientHeight,
        rendered: sc.querySelectorAll('[data-index]').length
      } : null,
      virtualContainers: this.doc.querySelectorAll('[class*="virtualContainer"]').length,
      feedMessages: this.doc.querySelectorAll('[class*="feedMessage"]').length,
      lastLines: snap.lines.slice(-80)
    };
  };

  // ---- internals ----

  LogReader.prototype._note = function (what, data) {
    var entry = { t: Date.now() % 10000000, what: what };
    if (data) for (var k in data) entry[k] = data[k];
    this.trace.push(entry);
    if (this.trace.length > 80) this.trace.shift();
  };

  LogReader.prototype._reset = function () {
    this.rows.clear();
    this.colors = {};
    this.maxIndex = -1;
    this.contig = 0;
    this.attempts.clear();
    this.unreadable.clear();
    this.generation++;
    this.endTotal = 0;
    this.tailDirty = false;
    this.fillFailures = 0;
  };

  LogReader.prototype._attach = function (sc) {
    if (sc === this.scroller) return;
    if (this.observer) this.observer.disconnect();
    this.observer = null;
    if (this.scroller) {
      this.scroller.removeEventListener('pointerenter', this._onEnter);
      this.scroller.removeEventListener('pointerleave', this._onLeave);
    }
    this.scroller = sc;
    this._note(sc ? 'log found' : 'log gone');
    this.pointerInside = false;
    this.endTotal = 0;
    this.tailDirty = false;
    if (!sc) return;
    var self = this;
    sc.addEventListener('pointerenter', this._onEnter);
    sc.addEventListener('pointerleave', this._onLeave);
    if (typeof this.win.MutationObserver === 'function') {
      this.observer = new this.win.MutationObserver(function () { self._queueScan(); });
      this.observer.observe(sc, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    }
  };

  LogReader.prototype._queueScan = function () {
    if (this.scanTimer) return;
    var self = this;
    this.scanTimer = this.win.setTimeout(function () {
      self.scanTimer = 0;
      self._scan();
    }, 40);
  };

  // What's rendered right now.
  //
  // The list redraws a while after a scroll and we can't know how long that
  // takes, so these two are worked out from positions instead of timing:
  //   endSeen: the last rendered row touches the bottom of the list, so it
  //            really is the last row of the log
  //   covers:  the rendered rows span the visible area, i.e. the list has
  //            caught up with the scroll position
  LogReader.prototype._readView = function (sc) {
    var items = sc.querySelectorAll('[data-index]');
    var rows = [];
    var lo = -1, hi = -1, loTop = 0, hiTop = 0, hiHeight = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var index = parseInt(item.getAttribute('data-index'), 10);
      if (!(index >= 0)) continue;
      var msg = messageOf(item);
      if (!msg) continue;
      var ser = isChatMessage(msg) ? { text: '', names: [] } : serializeMessage(msg);
      var top = rowTop(item);
      rows.push({ index: index, text: ser.text, names: ser.names });
      if (lo < 0 || index < lo) { lo = index; loTop = top; }
      if (index > hi) { hi = index; hiTop = top; hiHeight = item.offsetHeight; }
    }
    var avg = hi > lo ? (hiTop - loTop) / (hi - lo) : 0;
    if (!(avg > 4)) avg = 28;

    var inner = items.length ? items[0].parentElement : sc.firstElementChild;
    var total = inner ? (parseFloat(inner.style && inner.style.height) || inner.offsetHeight || 0) : 0;
    if (!total) total = sc.scrollHeight;

    var visible = isVisible(sc);
    var hiBottom = hiTop + hiHeight;
    var endSeen = visible && rows.length > 0 && hiBottom >= total - 3;
    var covers = visible && rows.length > 0 &&
      (lo === 0 || loTop <= sc.scrollTop + 2) &&
      (endSeen || hiBottom >= sc.scrollTop + sc.clientHeight - 2);
    return {
      rows: rows, lo: lo, hi: hi, loTop: loTop, hiTop: hiTop, avg: avg,
      visible: visible, total: total, endSeen: endSeen, covers: covers
    };
  };

  // merge what's on screen into what we know. returns true if anything changed
  LogReader.prototype._merge = function (view) {
    var rows = view.rows;
    var reset = false;
    var i;

    // same index, different text: not the log we were reading
    for (i = 0; i < rows.length; i++) {
      var known = this.rows.get(rows[i].index);
      if (known !== undefined && known !== rows[i].text) {
        reset = true;
        this._note('reset:conflict', { index: rows[i].index, was: known.slice(0, 60), now: rows[i].text.slice(0, 60) });
        break;
      }
    }
    // the log ends before rows we remember, so it got shorter: new game
    if (!reset && view.endSeen && this.maxIndex > view.hi) {
      reset = true;
      this._note('reset:shorter', { had: this.maxIndex, end: view.hi });
    }
    if (reset) this._reset();

    var changed = reset;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!this.rows.has(row.index)) {
        this.rows.set(row.index, row.text);
        changed = true;
      }
      for (var n = 0; n < row.names.length; n++) {
        var nm = row.names[n];
        if (nm.color && this.colors[nm.name] !== nm.color) {
          this.colors[nm.name] = nm.color;
          changed = true;
        }
      }
    }
    if (view.hi > this.maxIndex) this.maxIndex = view.hi;

    if (rows.length && view.visible) {
      if (view.endSeen) {
        this.endTotal = view.total;
        this.tailDirty = false;
      } else if (view.total > this.endTotal + 4) {
        this.tailDirty = true; // new rows below the ones we've seen
      }
    }
    return changed;
  };

  // The log is on screen with no rows in it, but we remember rows: a new game
  // has started and its log is still empty. Nothing else would tell us before
  // the first row shows up, and the starting-spot advisor is needed before
  // that. The list can be empty for a moment while it redraws, so it has to
  // stay empty for a bit first.
  LogReader.prototype._logCleared = function (view) {
    if (view.rows.length || !view.visible || this.maxIndex < 0 || this.filling) {
      this.emptySince = 0;
      return false;
    }
    var now = Date.now();
    if (!this.emptySince) {
      this.emptySince = now;
      return false;
    }
    if (now - this.emptySince < 400) return false;
    this.emptySince = 0;
    return true;
  };

  // lowest index we haven't read (and haven't given up on)
  LogReader.prototype._firstMissing = function (skip) {
    while (this.contig <= this.maxIndex && this.rows.has(this.contig)) this.contig++;
    for (var i = this.contig; i <= this.maxIndex; i++) {
      if (this.rows.has(i) || this.unreadable.has(i)) continue;
      if (skip && skip.has(i)) continue;
      return i;
    }
    return null;
  };

  LogReader.prototype._missingCount = function () {
    return Math.max(0, this.maxIndex + 1 - this.rows.size);
  };

  LogReader.prototype._needsFill = function () {
    return this.tailDirty || this._firstMissing() != null;
  };

  LogReader.prototype._emit = function (force) {
    var key = [this.scroller ? 1 : 0, this.generation, this.rows.size, this.maxIndex,
      this.filling ? 1 : 0, this.fillTimer ? 1 : 0, this.fillFailures,
      Object.keys(this.colors).length].join('|');
    if (!force && key === this.lastEmitKey) return;
    this.lastEmitKey = key;
    try {
      this.onChange(this);
    } catch (err) {
      if (this.win.console) this.win.console.error('[Colonist 1v1 Assist]', err);
    }
  };

  LogReader.prototype._scan = function () {
    var sc = findLogScroller(this.doc);
    if (sc !== this.scroller) this._attach(sc);
    if (!sc) {
      this._emit();
      return;
    }
    var view = this._readView(sc);
    var cleared = this._logCleared(view);
    if (cleared) {
      this._note('reset:empty', { had: this.maxIndex });
      this._reset();
    }
    var changed = this._merge(view) || cleared;
    if (this.filling) return; // fill loop emits when it finishes
    if (this._needsFill()) this._scheduleFill();
    this._emit(changed);
  };

  LogReader.prototype._scheduleFill = function (soon) {
    if (this.filling || !this.scroller) return;
    if (this.fillTimer) {
      if (!soon) return;
      this.win.clearTimeout(this.fillTimer);
      this.fillTimer = 0;
    }
    var delay = 250; // give colonist's own auto-scroll a chance first
    if (!soon) {
      if (this.pointerInside && !isAtBottom(this.scroller)) {
        // they're reading the log, don't yank it around more than we have to
        delay = Math.max(delay, 2500 - (Date.now() - this.lastFillAt));
      }
      if (this.fillFailures) {
        delay = Math.max(delay, Math.min(60000, 1500 * Math.pow(2, this.fillFailures - 1)));
      }
    }
    var self = this;
    this.fillTimer = this.win.setTimeout(function () {
      self.fillTimer = 0;
      self._fill();
    }, delay);
  };

  LogReader.prototype._frame = function () {
    var win = this.win;
    return new Promise(function (resolve) {
      var done = false;
      var finish = function () { if (!done) { done = true; resolve(); } };
      if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(finish);
      win.setTimeout(finish, 60); // rAF doesn't fire in background tabs
    });
  };

  // Wait for the list to redraw after a scroll. Resolves true once the
  // first/last row changes, false if nothing happened within maxMs.
  LogReader.prototype._settle = async function (sc, before, maxMs) {
    var started = Date.now();
    for (;;) {
      await this._frame();
      var now = edgeKeys(sc);
      if (now.lo !== before.lo || now.hi !== before.hi) return true;
      if (Date.now() - started > maxMs) return false;
    }
  };

  LogReader.prototype._giveUpOn = function (index, skip, why) {
    var tries = (this.attempts.get(index) || 0) + 1;
    this._note('skip', { index: index, why: why, tries: tries });
    this.attempts.set(index, tries);
    if (tries >= MAX_ROW_ATTEMPTS) this.unreadable.add(index);
    skip.add(index);
  };

  // scroll to the rows we haven't read, read them, scroll back
  LogReader.prototype._fill = async function () {
    var sc = this.scroller;
    if (this.filling || !sc) return;
    // can't do anything while the tab or the log is hidden. the next scan
    // after it comes back will try again
    if (this.doc.visibilityState === 'hidden' || !isVisible(sc)) return;
    if (!this._needsFill()) { this._emit(); return; }

    this.filling = true;
    this._emit();
    this._note('fill', {
      missing: this._missingCount(), first: this._firstMissing(), tail: this.tailDirty,
      top: Math.round(sc.scrollTop), height: sc.scrollHeight, view: sc.clientHeight
    });

    var self = this;
    var gen = this.generation;
    var alive = function () { return self.scroller === sc && sc.isConnected && self.generation === gen; };
    var startTop = sc.scrollTop;
    var startedAtBottom = isAtBottom(sc);
    var started = Date.now();
    var moved = false;
    var steps = 0;
    var skip = new Set();
    // only count it as a failure if this pass couldn't do its job. rows that
    // show up while we're busy are just more work for next time
    var failed = false;

    try {
      // 1. the end of the log, if it grew out of view
      if (this.tailDirty) {
        var sawEnd = false;
        for (var t = 0; t < 12 && alive(); t++) {
          var tailView = this._readView(sc);
          this._merge(tailView);
          if (!alive()) break;
          if (tailView.endSeen) { sawEnd = true; break; }
          var beforeTail = edgeKeys(sc);
          sc.scrollTop = sc.scrollHeight;
          moved = true;
          await this._settle(sc, beforeTail, 600);
        }
        if (alive() && !sawEnd) { failed = true; this._note('end not reached'); }
      }

      // 2. holes, lowest first. everything below the target is already read,
      //    so jumping straight to it can't skip anything
      var lastTarget = null, lastDir = 0, flips = 0, stalls = 0;
      while (alive()) {
        if (steps >= MAX_FILL_STEPS || Date.now() - started > MAX_FILL_MS) {
          // huge log or slow page. keep what we have and carry on next pass
          this._note('pausing', { steps: steps });
          break;
        }
        var view = this._readView(sc);
        this._merge(view);
        if (!alive()) break;
        var target = this._firstMissing(skip);
        if (target == null) break;

        if (!view.covers) {
          // list hasn't caught up with the scroll yet. going by a half-drawn
          // view would send us the wrong way, so wait
          if (++stalls > 10) {
            failed = true;
            this._note('stalled', { lo: view.lo, hi: view.hi, top: Math.round(sc.scrollTop) });
            break;
          }
          await this._settle(sc, edgeKeys(sc), 400);
          continue;
        }
        stalls = 0;

        var dir = target < view.lo ? -1 : target > view.hi ? 1 : 0;
        if (dir === 0) { failed = true; this._giveUpOn(target, skip, 'in view but absent'); continue; }

        if (target !== lastTarget) { lastTarget = target; lastDir = 0; flips = 0; }
        if (lastDir && dir !== lastDir) flips++;
        lastDir = dir;

        var vh = sc.clientHeight || 200;
        var next;
        if (flips >= 2) {
          next = sc.scrollTop + dir * vh * 0.5; // estimates keep overshooting, creep instead
        } else if (dir < 0) {
          next = view.loTop - (view.lo - target) * view.avg - vh * 0.3;
          next = Math.min(next, sc.scrollTop - vh * 0.5);
        } else {
          next = view.hiTop + (target - view.hi) * view.avg - vh * 0.3;
          next = Math.max(next, sc.scrollTop + vh * 0.5);
        }
        next = Math.max(0, Math.min(next, sc.scrollHeight - sc.clientHeight));
        if (Math.abs(next - sc.scrollTop) < 1) {
          failed = true;
          this._giveUpOn(target, skip, 'cannot scroll further');
          continue;
        }

        if (steps < 30) {
          this._note('step', { want: target, lo: view.lo, hi: view.hi, from: Math.round(sc.scrollTop), to: Math.round(next) });
        }
        steps++;
        var before = edgeKeys(sc);
        sc.scrollTop = next;
        moved = true;
        await this._settle(sc, before, 1200);
      }
    } catch (err) {
      failed = true;
      if (this.win.console) this.win.console.error('[Colonist 1v1 Assist]', err);
    } finally {
      if (moved && sc.isConnected) {
        // put the log back where they had it
        for (var r = 0; r < 4; r++) {
          var beforeRestore = edgeKeys(sc);
          var topBefore = sc.scrollTop;
          sc.scrollTop = startedAtBottom ? sc.scrollHeight : startTop;
          if (Math.abs(sc.scrollTop - topBefore) >= 1) await this._settle(sc, beforeRestore, 400);
          if (!startedAtBottom || isAtBottom(sc)) break;
        }
        if (this.scroller === sc && this.generation === gen) this._merge(this._readView(sc));
      }
      this.filling = false;
      this.lastFillAt = Date.now();
      // stopped early because a different log showed up. not a failure, just
      // start over on the new one
      var restarted = this.generation !== gen;
      this.fillFailures = failed && !restarted ? this.fillFailures + 1 : 0;
      this._note('fill done', {
        steps: steps, ms: Date.now() - started, missing: this._missingCount(),
        top: Math.round(sc.scrollTop), wasAtEnd: startedAtBottom, failures: this.fillFailures
      });
      if (this.scroller && this._needsFill()) this._scheduleFill();
      this._emit(true);
    }
  };

  NS.LogReader = LogReader;
  NS.findLogScroller = findLogScroller;
  NS.serializeMessage = serializeMessage;
  NS.classifyImg = classifyImg;
})(typeof globalThis !== 'undefined' ? globalThis : this);
