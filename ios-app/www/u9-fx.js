// ══════════════════════════════════════════════════════
//  u9-fx.js — Animations du plateau U9
//  Compare deux états de la partie et fait voler les cartes entre
//  la pioche, la défausse, la main et les adversaires.
//  Uniquement transform / opacity (composés par le GPU).
//  À charger après React et avant le code du jeu.
// ══════════════════════════════════════════════════════
(function () {
  "use strict";
  var SYMS = { spades: "♠", hearts: "♥", diamonds: "♦", clubs: "♣", joker: "✦" };
  var EASE = "cubic-bezier(.22,.75,.25,1)";
  var PLAY_MS = 340, DRAW_MS = 380, DRAW_AFTER_PLAY_MS = 280, SEAT_CARD_W = 16;

  function enabled() {
    return !!Element.prototype.animate &&
      !(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  // ── Calque des cartes en vol ──
  var layer = null;
  function getLayer() {
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "u9-fx";
      document.body.appendChild(layer);
    }
    return layer;
  }

  function div(cls, text) {
    var d = document.createElement("div");
    d.className = cls;
    if (text) d.textContent = text;
    return d;
  }
  // Même structure que le composant React Card
  function faceEl(card) {
    var joker = card.rank === "JOKER", sym = SYMS[card.suit];
    var c = div("u9c" + (joker ? " joker" : ""));
    c.style.color = window.u9SuitColor ? window.u9SuitColor(card) : "#1e3a5f";
    var tl = div("u9c-tl", joker ? sym : card.rank), br = div("u9c-br", joker ? sym : card.rank);
    if (!joker) { tl.appendChild(div("u9c-s", sym)); br.appendChild(div("u9c-s", sym)); }
    c.appendChild(tl);
    c.appendChild(div("u9c-pip", sym));
    if (joker) c.appendChild(div("u9c-jk", window.u9T ? window.u9T("JOKER") : "JOKER"));
    c.appendChild(br);
    return c;
  }
  function backEl() { return div("u9c back"); }

  // ── Suivi des animations en cours ──
  var running = [];
  function track(anim, node) {
    var item = { anim: anim, node: node };
    running.push(item);
    return item;
  }
  function release(item) {
    var i = running.indexOf(item);
    if (i >= 0) running.splice(i, 1);
    if (item.node) item.node.remove();
  }
  function finishAll() {
    var all = running;
    running = [];
    all.forEach(function (it) { it.anim.cancel(); if (it.node) it.node.remove(); });
  }
  function hideUntil(el, ms) {
    var item = track(el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: ms }), null);
    item.anim.onfinish = function () { release(item); };
  }

  // ── Mesures : centre, largeur réelle et rotation ──
  function pose(el) {
    var c = el.classList.contains("u9c") ? el : el.querySelector(".u9c") || el;
    var r = c.getBoundingClientRect();
    return {
      x: r.left + r.width / 2, y: r.top + r.height / 2,
      w: c.offsetWidth, rot: parseFloat(el.dataset.rot || 0), el: el
    };
  }
  function measure(root) {
    var map = {}, els = root.querySelectorAll("[data-cid]");
    for (var i = 0; i < els.length; i++) map[els[i].dataset.cid] = pose(els[i]);
    return map;
  }
  function anchor(root, sel) {
    var el = root.querySelector(sel);
    return el ? pose(el) : null;
  }
  function seatPose(root, seat) {
    var p = anchor(root, '[data-seat="' + seat + '"]');
    return p && { x: p.x, y: p.y, w: SEAT_CARD_W, rot: 0 };
  }

  function seatPoses(root, snap) {
    return snap.seats.map(function (_, seat) { return seat === snap.me ? null : seatPose(root, seat); });
  }

  // Fait voler une carte. o : card, from, to, delay, dur, back (dos), flip (se retourne), fade, hold
  function fly(o) {
    var w = Math.max(o.from.w, o.to.w), hgt = w * 1.45;
    var node = div("fx-card"), lift = div("fx-lift"), turn = div("fx-turn");
    node.style.setProperty("--cw", w + "px");
    if (!o.back || o.flip) turn.appendChild(faceEl(o.card));
    if (o.back) {
      var b = backEl();
      if (o.flip) b.classList.add("fx-rear");
      turn.appendChild(b);
    }
    lift.appendChild(turn);
    node.appendChild(lift);
    getLayer().appendChild(node);

    function tf(p) {
      return "translate3d(" + (p.x - w / 2) + "px," + (p.y - hgt / 2) + "px,0) rotate(" +
        (p.rot || 0) + "deg) scale(" + p.w / w + ")";
    }
    var opt = { duration: o.dur, delay: o.delay || 0, easing: EASE, fill: "both" };
    var frames = [{ transform: tf(o.from), opacity: 1 }, { transform: tf(o.to), opacity: 1 }];
    if (o.fade) {
      frames.splice(1, 0, { opacity: 1, offset: 0.75 });
      frames[2].opacity = 0;
    }
    var item = track(node.animate(frames, opt), node);
    lift.animate([{ transform: "scale(1)" }, { transform: "scale(1.14)" }, { transform: "scale(1)" }],
      { duration: o.dur, delay: o.delay || 0, easing: "ease-in-out" });
    if (o.flip) {
      turn.animate([{ transform: "rotateY(180deg)" }, { transform: "rotateY(0deg)" }],
        { duration: o.dur * 0.8, delay: (o.delay || 0) + o.dur * 0.1, easing: "ease-in-out", fill: "both" });
    }
    // hold : la carte posée reste au-dessus jusqu'à la fin du tour animé
    if (!o.hold) item.anim.onfinish = function () { release(item); };
    else setTimeout(function () { release(item); }, o.hold);
  }

  function ids(cards) {
    var m = {};
    cards.forEach(function (c) { m[c.id] = true; });
    return m;
  }

  // ── Distribution ──
  function deal(root, snap) {
    finishAll();
    if (!enabled()) return;
    var deck = anchor(root, "[data-deck]");
    if (!deck) return;
    // Toutes les mesures avant la moindre écriture dans le DOM (un seul calcul de mise en page)
    var after = measure(root), homes = seatPoses(root, snap), step = 65;
    var mine = root.querySelectorAll(".u9-hand [data-cid]");
    for (var i = 0; i < mine.length; i++) {
      var id = mine[i].dataset.cid;
      var card = snap.seats[snap.me].find(function (c) { return String(c.id) === id; });
      if (!card) continue;
      fly({ card: card, from: deck, to: after[id], delay: i * step, dur: 420, back: true, flip: true });
      hideUntil(mine[i], i * step + 420);
    }
    snap.seats.forEach(function (cards, seat) {
      if (seat === snap.me || !cards.length) return;
      var to = homes[seat];
      if (!to) return;
      for (var r = 0; r < 3; r++) {
        fly({ from: deck, to: to, delay: r * step * 2 + seat * 25, dur: 360, back: true, fade: true });
      }
    });
  }

  // ── Coup joué : différence entre deux états ──
  function move(root, prev, next, before) {
    finishAll();
    if (!enabled()) return;
    var mineNow = next.seats[next.me] || [], mineBefore = ids(prev.seats[prev.me] || []);
    if (mineNow.filter(function (c) { return !mineBefore[c.id]; }).length > 1) return deal(root, next);

    var after = measure(root), deck = anchor(root, "[data-deck]"), pile = anchor(root, "[data-pile]");
    var homes = seatPoses(root, next);
    if (!deck || !pile) return;
    var wasDiscard = ids(prev.discard), handled = {};

    next.seats.forEach(function (cards, seat) {
      var old = prev.seats[seat] || [], me = seat === next.me;
      var has = ids(cards), had = ids(old);
      var played = old.filter(function (c) { return !has[c.id]; });
      var drawn = cards.filter(function (c) { return !had[c.id]; });
      if (!played.length && !drawn.length) return;
      var home = me ? null : homes[seat];
      if (!me && !home) return;
      var wait = played.length ? DRAW_AFTER_PLAY_MS : 0;

      // Pioche d'abord dans le calque : la carte posée passe au-dessus
      drawn.forEach(function (c) {
        var open = !!wasDiscard[c.id];
        var from = open ? before[c.id] || pile : deck, to = me ? after[c.id] : home;
        if (!to) return;
        handled[c.id] = true;
        fly({ card: c, from: from, to: to, delay: wait, dur: DRAW_MS, back: !open, flip: me && !open, fade: !me });
        if (me) hideUntil(to.el, wait + DRAW_MS);
      });
      played.forEach(function (c, i) {
        var from = me ? before[c.id] : home, to = after[c.id] || pile, delay = i * 45;
        if (!from) return;
        handled[c.id] = true;
        fly({
          card: c, from: from, to: to, delay: delay, dur: PLAY_MS, fade: !after[c.id],
          hold: drawn.length && after[c.id] ? wait + DRAW_MS : 0
        });
        if (after[c.id]) hideUntil(after[c.id].el, delay + PLAY_MS);
      });
    });

    // Les cartes restantes glissent vers leur nouvelle place
    Object.keys(after).forEach(function (id) {
      var a = before[id], b = after[id];
      if (!a || handled[id]) return;
      var dx = a.x - b.x, dy = a.y - b.y;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      var item = track(b.el.animate([
        { transform: "translate(" + dx + "px," + dy + "px) rotate(" + (a.rot - b.rot) + "deg)" },
        { transform: "none" }
      ], { duration: 320, easing: EASE }), null);
      item.anim.onfinish = function () { release(item); };
    });
  }

  // Enveloppe React : mesure le plateau juste avant chaque coup, anime juste après.
  // snap = { me, seats: [[cartes]], discard: [cartes] }
  function sig(s) {
    return s.seats.map(function (c) { return c.map(function (x) { return x.id; }).join(); }).join("|");
  }
  class U9Motion extends React.Component {
    constructor(p) { super(p); this.root = React.createRef(); }
    componentDidMount() {
      document.body.classList.add("u9-in-board");
      deal(this.root.current, this.props.snap);
    }
    getSnapshotBeforeUpdate(prev) {
      return sig(prev.snap) === sig(this.props.snap) ? null : measure(this.root.current);
    }
    componentDidUpdate(prev, _state, before) {
      if (before) move(this.root.current, prev.snap, this.props.snap, before);
    }
    componentWillUnmount() {
      document.body.classList.remove("u9-in-board");
      finishAll();
    }
    render() {
      return React.createElement("div", { ref: this.root, className: "u9-board" }, this.props.children);
    }
  }
  window.U9Motion = U9Motion;

  // Nombre qui défile de `from` à `to`
  window.U9Count = function U9Count(p) {
    var st = React.useState(enabled() ? p.from : p.to);
    React.useEffect(function () {
      if (!enabled() || p.from === p.to) { st[1](p.to); return; }
      var raf, t0 = performance.now() + (p.delay || 0);
      function tick(t) {
        var k = Math.min(1, Math.max(0, (t - t0) / 700));
        st[1](Math.round(p.from + (p.to - p.from) * (1 - Math.pow(1 - k, 3))));
        if (k < 1) raf = requestAnimationFrame(tick);
      }
      raf = requestAnimationFrame(tick);
      return function () { cancelAnimationFrame(raf); };
    }, [p.from, p.to]);
    return st[0];
  };

  // ── Confettis de fin de partie (un seul canvas, ~3 s) ──
  window.u9Confetti = function () {
    if (!enabled()) return function () {};
    var cv = document.createElement("canvas"), g = cv.getContext("2d");
    var W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, 2), raf;
    cv.className = "u9-confetti";
    cv.width = W * d; cv.height = H * d;
    g.scale(d, d);
    document.body.appendChild(cv);
    var cols = ["#e8c84a", "#f5d76e", "#ffffff", "#10b981", "#3b82f6", "#ef4444"], ps = [];
    for (var i = 0; i < 90; i++) ps.push({
      x: W * Math.random(), y: -20 - Math.random() * H * 0.5, vx: (Math.random() - 0.5) * 60,
      vy: 160 + Math.random() * 180, s: 5 + Math.random() * 5, a: Math.random() * 6,
      va: (Math.random() - 0.5) * 9, c: cols[i % cols.length]
    });
    var t0 = performance.now(), last = t0;
    function stop() { cancelAnimationFrame(raf); cv.remove(); }
    function tick(t) {
      var dt = Math.min(0.05, Math.max(0, (t - last) / 1000)), age = (t - t0) / 1000;
      last = t;
      if (age > 3.4) return stop();
      g.clearRect(0, 0, W, H);
      g.globalAlpha = Math.max(0, Math.min(1, (3.4 - age) / 0.8));
      ps.forEach(function (p) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.va * dt;
        g.save();
        g.translate(p.x, p.y); g.rotate(p.a); g.scale(1, Math.cos(p.a * 1.7));
        g.fillStyle = p.c;
        g.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.66);
        g.restore();
      });
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return stop;
  };
})();
