/* Mock host for the web demo: a pretend desktop with a pretend Documents folder.
   Same tokenizer and ranking as the Windows build; only the files are made up. */
(function () {
  'use strict';
  const DAY = 86400000;
  const corpus = [
    { name: 'LANTERN_KEEPER_design.md', dir: 'Documents › Games', days: 3, text: 'LANTERN//KEEPER design notes. A moody puzzle game about a lighthouse keeper who restores old lenses. The player grinds lenses and refracts light onto shipwrecks; each rescue leaves a lens behind as the next level. Art direction: deep teal, brass, sea fog, the 2024 sketch series as the reference book.' },
    { name: 'LANTERN_palette_and_shader_notes.txt', dir: 'Documents › Games › Art', days: 9, text: 'Palette for LANTERN: teal 0f3b40, brass highlights, warm amber beam used sparingly. Fog shader with slight bloom. Sketches are imported at 2k and quantized to 32 colors so the pencil texture survives.' },
    { name: 'harvest_market_pitch.txt', dir: 'Documents › Projects', days: 4, text: 'Harvest Night Market pitch — one night only, 32 vendor stalls, two stages, four sets per night. Sponsorship targets: Juniper & Rye bakery, Tidewater Credit Union. Stage plan: two hosts, one MC, live music between sets. Stall map and layout live in harvest_market_deck.pptx.' },
    { name: 'harvest_market_deck.pptx', dir: 'Documents › Projects', days: 2, text: 'Harvest Night Market. One night, thirty-two stalls. Sponsors: Juniper & Rye as bakery partner, Tidewater Credit Union as community partner. Format: 32 vendor stalls, two stages, four sets per night. Run time: 6 hours, two hosts, one MC.' },
    { name: 'market_budget.xlsx', dir: 'Documents › Projects', days: 6, text: 'Budget. Vendors. Musician fees. Juniper & Rye activation. Venue. Lighting package. Stage hire. Contingency 10 percent.' },
    { name: 'card_game_rules.txt', dir: 'Documents › Games', days: 15, text: 'Card combination game. Draw five cards, combine suits into runs, play the probabilities. Runs beat pairs; a full set is worth triple. The risk ladder: every redraw costs one card.' },
    { name: 'tiny_kingdoms_format.md', dir: 'Documents › Games', days: 10, text: 'Tiny Kingdoms: an abbreviated strategy board game format in the spirit of a draft. Sessions run 15 to 60 minutes. Players draft pieces from a shared pool before the game. Presentation: a 3D wooden table, felt and brass.' },
    { name: 'asteroid_td_roguelike.pdf', dir: 'Documents › Games', days: 48, text: 'Asteroid tower defense roguelike. Waves descend; the towers are the old satellites turned around. Art direction: arcade CRT bloom, pixel sprites. Runs reset with new tower unlocks.' },
    { name: 'tidal_steps_notes.txt', dir: 'Documents › Writing', days: 17, text: 'Tidal Steps model: the sea retreats in discrete steps, not smoothly. Essay draft two. Tertiary idea: the steps as a metaphor for level design, where each step is a recovered lens, which ties straight back to LANTERN.' },
    { name: 'essay_outline_shipwrecks.md', dir: 'Documents › Essays', days: 58, text: 'Video essay outline: why shipwreck stories are really about the people on shore. Thesis first, then three sequences. Pair with the lighthouse essay on duty as a debt you inherit.' },
    { name: 'podcast_prep_notes.txt', dir: 'Documents › Projects', days: 30, text: 'Podcast prep. Guest list, segment notes, storylines for the episode, vendor logistics talking points, and how to keep the interview on time.' },
    { name: 'sea_shanty_reference_tracks.txt', dir: 'Documents › Games › Art', days: 21, text: 'Reference tracks for the LANTERN soundtrack: slow concertina, foghorn swells, a brass bell. Tempo 70 to 80. Keep the lens cues wordless.' }
  ];
  const docs = corpus.map((c, i) => {
    const ext = c.name.slice(c.name.lastIndexOf('.'));
    const base = c.name.slice(0, -ext.length);
    const toks = Tokenize.tokenize(c.text);
    return { path: c.dir + '/' + c.name, name: c.name, ext, dir: c.dir, dirLabel: c.dir, mtime: Date.now() - c.days * DAY, size: c.text.length, len: toks.length, tf: Tokenize.termFreq(toks), ntf: Tokenize.termFreq(Tokenize.tokenize(base + ' ' + c.dir)), text: c.text, id: i };
  });
  const df = new Map(); let total = 0;
  for (const d of docs) { total += d.len; const seen = new Set([...Object.keys(d.tf), ...Object.keys(d.ntf)]); for (const t of seen) df.set(t, (df.get(t) || 0) + 1); }
  const index = { docs, df, avgLen: total / docs.length };

  const listeners = {};
  const state = { title: '', context: '', tally: { seen: 0, kept: 0, unseen: 0, total: 0 }, proposals: new Map(), verdicts: new Map(), shelf: [], set: null, coming: null, shown: new Set(), live: false, lastFetch: 0, offered: false,
    keys: { listenKey: { name: 'Ctrl+Alt+B', ok: true }, liveKey: { name: 'Ctrl+Alt+L', ok: true } }, folders: ['Documents', 'Desktop', 'Downloads'].map((n, i) => ({ name: n, path: 'C:\\Users\\You\\' + n, count: [corpus.length, 0, 0][i] })), never: [], out: false,
    on: { carry: true, sets: true, hideFull: true, hideCapture: false, hum: false, talk: false, semantic: true, autoMode: false, live: false, searchLog: false, autostart: false }, pace: 'moderate' };
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const toast = (msg, ms) => { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms || 2600); };

  const isYes = (v) => v === 'accept' || v === 'reveal' || v === 'carry';
  function refused() { return [...state.verdicts].filter(([id, v]) => (v === 'dismiss' || v === 'retry') && state.proposals.get(id).p.mode !== 'task' && state.proposals.get(id).p.doc === state.title).map(([id]) => state.proposals.get(id).d.path); }
  const eggOf = (p) => ({ id: p.id, name: p.name, ext: p.ext, reason: p.reason, path: p.path });
  function pushShelf() { window.gofer.emit('shelf', { set: state.set ? { id: state.set.id, title: state.set.title, items: state.set.items.map(eggOf) } : null, live: state.shelf.map(eggOf) }); }
  function lift(ids) { const all = state.shelf.concat(state.set ? state.set.items : []).filter((p) => ids.includes(p.id)), keep = (p) => !ids.includes(p.id); state.shelf = state.shelf.filter(keep); if (state.set) { state.set.items = state.set.items.filter(keep); if (!state.set.items.length) state.set = null; } return all; }
  const sheetName = () => ({ carry: !!state.on.carry, sets: !!state.on.sets, hum: !!state.on.hum, talk: false, pace: state.pace, key: state.keys.listenKey.name });
  // files you'd usually have open together, which the real app learns from your history
  const TOGETHER = [/lantern|shanty|tidal/i, /market|harvest|sponsor|podcast/i];
  function toNest(p) { state.shelf.unshift(p); state.shelf.splice(3).forEach((x) => state.verdicts.set(x.id, 'unseen')); pushShelf(); tally(); }
  function tally() {
    const t = { seen: 0, kept: 0, unseen: 0 };
    for (const [id, v] of state.verdicts) { const p = state.proposals.get(id).p; if (p.mode === 'task' || p.mode === 'set' || p.invited) continue; if (v === 'unseen') t.unseen++; else { t.seen++; if (isYes(v)) t.kept++; } }
    window.gofer.emit('tally', t);
  }

  function panelState() { let kept = 0, total = 0, u = { seen: 0, kept: 0 }; for (const [id, v] of state.verdicts) { if (v === 'unseen') continue; total++; if (isYes(v)) kept++; const p = state.proposals.get(id).p; if (p.mode !== 'task' && p.mode !== 'set' && !p.invited) { u.seen++; if (isYes(v)) u.kept++; } }
    return { on: Object.assign({}, state.on), pace: state.pace, key: state.keys.listenKey.name, keys: state.keys, out: state.out, can: { talk: true, autostart: true, hide: true }, folders: state.folders, never: state.never, folderNote: '', kept, total, uninvited: u, version: 'demo' }; }
  function panelSet(key, on) {
    if (key === 'pace') state.pace = on; else state.on[key] = on;
    if (key === 'live') window.gofer.setLive(on); if (key === 'talk' && on) toast('This demo plays his hearing back. On Windows he really listens, on your PC.', 3800);
    window.gofer.emit('settings', sheetName()); window.gofer.emit('panel', panelState()); window.gofer.emit('switched', { key, on });
  }
  const SAYS = { erase: 'On Windows this erases his history for good, after asking.', report: 'On Windows this copies a short report of what went wrong, without file names.', log: 'On Windows this opens a plain text record of his searches.', 'folder-add': 'On Windows you choose which folders he may read.', 'never-add': 'On Windows he forgets that folder and never looks in it again.' };
  function panelDo(what, arg) {
    if (what === 'close') return window.gofer.emit('close-panel', {});
    if (what === 'key') { state.keys[arg.which].name = arg.name; window.gofer.emit('settings', sheetName()); window.gofer.emit('panel', panelState()); return; }
    if (what === 'folder-remove') { state.folders = state.folders.filter((f) => f.path !== arg); window.gofer.emit('panel', panelState()); return; }
    if (what === 'step-out') { if (state.out) return comeBack(); state.out = true; window.gofer.emit('panel', panelState()); window.gofer.emit('close-panel', {}); window.gofer.emit('leave', {}); clearTimeout(state.home); state.home = setTimeout(comeBack, 7000); toast('On Windows he\u2019d be gone for an hour. Here he\u2019s back in a few seconds.', 4200); return; }
    if (SAYS[what]) toast(SAYS[what], 3600);
  }
  function comeBack() { clearTimeout(state.home); if (!state.out) return; state.out = false; window.gofer.emit('gone', { on: false }); window.gofer.emit('panel', panelState()); }

  window.gofer = {
    platform: 'web',
    setInteractive(on) { document.getElementById('stage').classList.toggle('live', !!on); },
    muted() { window.gofer.emit('muted', {}); },
    focus() {}, mode() {}, saveUi() {}, past() {},
    menu() { window.gofer.emit('open-panel', {}); },
    getState: async () => ({ ready: true, count: docs.length, presentTimeoutSec: 14, eyelineFrac: 0.2, firstRun: true, ...sheetName() }),
    panelGet: async () => panelState(), panelSet, panelDo, panelStateNow: panelState, left() { if (state.out) window.gofer.emit('gone', { on: true }); },
    on(ch, fn) { (listeners[ch] = listeners[ch] || []).push(fn); return () => { listeners[ch] = (listeners[ch] || []).filter((f) => f !== fn); }; },
    emit(ch, data) { (listeners[ch] || []).forEach((fn) => fn(data)); },
    async fetch(req) {
      await delay(300 + Math.random() * 500);
      const mode = req.mode || 'task';
      const q = mode === 'task'
        ? Search.buildQuery([{ text: req.task || '', weight: 1.6 }, { text: state.context, weight: 0.3 }])
        : Search.buildQuery([{ text: state.context, weight: 2 }]);
      const cands = Search.rank(index, q.terms, { exclude: (req.exclude || []).concat(mode === 'task' ? [] : refused()), currentTitle: state.title, limit: 6 });
      state.lastFetch = Date.now();
      if (!cands.length || (mode === 'auto' && !req.invited && cands[0].coverage < 0.35)) return { found: false, query: q.display };
      const pick = cands[0]; const d = pick.doc;
      const p = { id: 'p' + Date.now() + Math.random().toString(36).slice(2, 6), ts: Date.now(), mode, query: q.display, path: d.path, name: d.name, ext: d.ext, dir: d.dir, dirLabel: d.dirLabel, mtime: d.mtime,
        matched: pick.matched.map((t) => q.words[t] || t), snippet: Search.bestPassage(d.text, q.terms, q.words, 260), forDoc: mode === 'task' ? null : state.title.split(' - ')[0], doc: state.title, invited: !!req.invited };
      const words = p.matched.slice(0, 3); p.reason = words.length ? 'Mentions ' + words.join(', ') : null;
      state.proposals.set(p.id, { p, d });
      if (mode === 'task' || req.invited) { p.others = cands.slice(1).filter((x) => x.coverage >= cands[0].coverage * 0.4).slice(0, 3).map((x, i) => ({ id: p.id + '~' + (i + 1), ts: p.ts, mode, path: x.doc.path, name: x.doc.name, ext: x.doc.ext, dir: x.doc.dir, dirLabel: x.doc.dirLabel, mtime: x.doc.mtime, invited: true })); p.others.forEach((o, i) => state.proposals.set(o.id, { p: o, d: cands.slice(1).filter((x) => x.coverage >= cands[0].coverage * 0.4)[i].doc })); }
      return { found: true, proposal: p, alternativesLeft: cands.length - 1 };
    },
    async preview() { return null; },
    async gather(req) {
      await delay(400 + Math.random() * 400); const s = req.subject, q = Search.buildQuery([{ text: s, weight: 1.6 }]);
      const first = Search.rank(index, q.terms, { limit: 6 }).filter((x) => x.coverage > 0); if (!first.length) return { found: false };
      const named = (d) => q.terms && [].concat(q.terms.map ? q.terms.map((t) => t.t || t[0] || t) : Object.keys(q.terms)).some((t) => d.ntf[t]);
      const club = TOGETHER.find((re) => re.test(first[0].doc.name)), seen = new Set(), pick = [];
      const add = (d, why) => { if (d && !seen.has(d.path) && pick.length < 5) { seen.add(d.path); pick.push([d, why]); } };
      for (const x of first) if (named(x.doc)) add(x.doc, 'Named for it'); add(first[0].doc, 'Mentions ' + s); for (const d of docs) if (club && club.test(d.name)) add(d, 'You open this with ' + first[0].doc.name);
      const items = pick.map(([d, why], i) => { const p = { id: 's' + Date.now() + '-' + i, ts: Date.now(), mode: 'set', path: d.path, name: d.name, ext: d.ext, dir: d.dir, dirLabel: d.dirLabel, mtime: d.mtime, matched: [], snippet: Search.bestPassage(d.text, q.terms, q.words, 220), reason: why }; state.proposals.set(p.id, { p, d }); return p; });
      if (items.length === 1) return { found: true, proposal: items[0], alternativesLeft: 0 };
      state.coming = { id: 'set' + Date.now(), title: s, items }; return { found: true, set: { id: state.coming.id, title: s, count: items.length } };
    },
    setDown(id) { if (state.coming && state.coming.id === id) { state.set = state.coming; state.coming = null; pushShelf(); } },
    setOpen() { if (!state.set) return; const items = state.set.items; state.set = null; pushShelf(); items.forEach((p) => state.verdicts.set(p.id, 'accept')); window.gofer.emit('open-doc', state.proposals.get(items[0].id).d); toast('On Windows all ' + items.length + ' open in their own apps.', 3200); },
    setClear() { state.set = null; pushShelf(); },
    carry(ids) { window.gofer.emit('carry-start', { ids, names: ids.map((id) => state.proposals.get(id).p.name) }); },
    carryEnd(ids, out) { const nest = out && lift(ids).length > 0; if (nest) { ids.forEach((id) => state.verdicts.set(id, 'carry')); pushShelf(); } window.gofer.emit('carried', { ids, out, nest }); tally(); },
    offer: async () => null,
    async decide(dec) {
      const e = state.proposals.get(dec.id); if (!e) return;
      if (dec.outcome === 'unseen' && state.live) { toNest(e.p); return; }
      if (/~\d$/.test(dec.id)) state.verdicts.set(dec.id.replace(/~\d$/, ''), 'retry'); // another from the card was right, so this one wasn't
      state.verdicts.set(dec.id, dec.outcome); tally();
      if (dec.outcome === 'accept' || dec.outcome === 'reveal') window.gofer.emit('open-doc', e.d);
    },
    // undo: the verdict is taken back, unless it was a yes
    async recall(id) { const e = state.proposals.get(id); if (!e) return null; const v = state.verdicts.get(id); if (v !== 'accept' && v !== 'reveal') state.verdicts.delete(id); tally(); return e.p; },
    async shelfTake(id) { const [p] = lift([id]); if (!p) return null; pushShelf(); return p; },
    shelfDrop(id) { if (!lift([id]).length) return; state.verdicts.set(id, 'dismiss'); pushShelf(); tally(); },
    async noticed() { // live session: what he spots in the document in front of you goes into the nest
      const r = await window.gofer.fetch({ mode: 'live', exclude: [...state.shown] }); if (!state.live || !r.found) return;
      state.shown.add(r.proposal.path); toNest(r.proposal);
    },
    setLive(on) { state.live = on; state.on.live = on; setTimeout(() => window.gofer.emit('panel', panelState())); state.shown.clear(); if (!on) { state.shelf.splice(0).forEach((p) => state.verdicts.set(p.id, 'unseen')); pushShelf(); tally(); } window.gofer.emit('live', { on, note: on ? 'Live session: I\u2019ll keep up with what you\u2019re working on' : 'Live session ended' }); },
    demo: { state, docs, toast }
  };
})();
