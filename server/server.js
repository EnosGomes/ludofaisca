/* Servidor do modo online do Ludo Faísca.
   Guarda as salas na memória, roda as regras (engine.js, o mesmo motor do jogo) e avisa todos os aparelhos.
   Os aparelhos só mandam a escolha da pessoa; o dado e as regras ficam aqui. */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
/* as regras vêm do próprio jogo (index.html na pasta de cima), para servidor e jogo nunca ficarem diferentes;
   sem o jogo ao lado, usa a cópia engine.js */
const E = (() => {
  try {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const m = html.match(/<script id="engine">([\s\S]*?)<\/script>/);
    if (m) { const mod = { exports: {} }; new Function('module', m[1])(mod); if (mod.exports.create) { console.log('Regras carregadas do index.html'); return mod.exports; } }
  } catch (e) {}
  return require('./engine.js');
})();

const PORT = +process.env.PORT || 8080;
/* endereços de site que podem abrir conexão. Padrão: todos, para o jogo funcionar de qualquer lugar
   (GitHub Pages, o próprio Render, app da TV, app da LG). Para restringir, defina ALLOWED_ORIGINS. */
const ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim()).filter(Boolean);
/* LUDO_TEST=1 encurta as esperas para os testes automáticos */
const K = process.env.LUDO_K ? +process.env.LUDO_K : process.env.LUDO_TEST ? 0.02 : 1;
const T = { bot: 420 * K, pick: 1300 * K, grace: 15000 * K, back: 300000 * K, empty: 60000 * K, ack: 12000 * K, lock: 60000 * K, ping: 5000 };
const LIMIT = { rooms: 50, seats: 4, rate: process.env.LUDO_TEST ? 3000 : 20, size: 2048, tries: 5 };
const NAME = ['Vermelho', 'Azul', 'Amarelo', 'Verde'];
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; /* sem O, 0, I e 1 */
const BOOT = crypto.randomBytes(6).toString('hex'); /* muda a cada reinício: o aparelho percebe que as salas sumiram */

const devices = new Map(); /* código do aparelho → { id, name, ws, room, rtt, emo, tries, until } */
const rooms = new Map();   /* código da sala → sala */

/* ---------- utilidades ---------- */
const now = () => Date.now();
const send = (ws, m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
const cleanName = v => typeof v === 'string' ? v.replace(/[<>&"'`\\\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14) : '';
const hash = (pass, salt) => crypto.scryptSync(pass, salt, 32).toString('hex');
const bool = v => v === true;
function makeCode() {
  for (let k = 0; k < 1000; k++) {
    let c = ''; for (let i = 0; i < 5; i++) c += ABC[crypto.randomInt(ABC.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}
function readOpt(m) {
  const o = m && typeof m.opt === 'object' && m.opt || {};
  return { quick: bool(o.quick), free: bool(o.free), sup: bool(o.sup), xmas: bool(o.xmas), fast: bool(o.fast) };
}
const people = r => r.seats.filter(s => s && s.kind === 'human');
const online = r => people(r).filter(s => { const d = devices.get(s.id); return d && d.ws && !s.off; });
const seatOf = (r, id) => r.seats.findIndex(s => s && s.kind === 'human' && s.id === id);
function worstPing(r) {
  let w = 0;
  for (const s of online(r)) { const d = devices.get(s.id); if (d.rtt > w) w = d.rtt; }
  return Math.round(w);
}

/* ---------- mensagens para a sala ---------- */
function roomView(r, id) {
  const me = seatOf(r, id), host = seatOf(r, r.host);
  return {
    t: 'room', code: r.code, mode: r.mode, opt: r.opt, fill: r.fill, lock: !!r.hash, state: r.state, me, host,
    seats: r.seats.map(s => !s ? { k: 'f' } : s.kind === 'bot' ? { k: 'b', name: r.G && r.G.players[r.seats.indexOf(s)] ? r.G.players[r.seats.indexOf(s)].name : 'Bot' }
      : { k: 'h', name: s.name, off: !!s.off, ready: !!s.ready || s.id === r.host, ping: devices.get(s.id) ? Math.round(devices.get(s.id).rtt || 0) : 0 })
  };
}
function each(r, f) { for (const s of people(r)) { const d = devices.get(s.id); if (d && d.ws) f(d); } }
function tellRoom(r) { each(r, d => send(d.ws, roomView(r, d.id))); }
function broadcast(r, m) { const txt = JSON.stringify(m); each(r, d => { if (d.ws.readyState === 1) d.ws.send(txt); }); }
const elapsed = r => r.startAt ? Math.round((now() - r.startAt) / 1000) : 0;

/* ---------- salas ---------- */
function listRooms() {
  const out = [];
  for (const r of rooms.values()) {
    if (!online(r).length) continue; /* ninguém conectado: a sala só espera quem caiu voltar */
    const n = people(r).length, bots = r.seats.some((s, i) => s && s.kind === 'bot' && (!r.G || r.G.players[i]));
    const open = r.state === 'wait' ? n < LIMIT.seats : bots;
    out.push({ code: r.code, mode: r.mode, xmas: r.opt.xmas, lock: !!r.hash, ping: worstPing(r), n, state: r.state, open });
  }
  return out.sort((a, b) => (b.open - a.open) || (a.state === 'wait' ? -1 : 1) || b.n - a.n);
}

function closeRoom(r, why) {
  if (!rooms.has(r.code)) return;
  clearTimeout(r.timer); clearTimeout(r.ackT); clearTimeout(r.emptyT);
  for (const s of r.seats) if (s && s.backT) clearTimeout(s.backT);
  each(r, d => { send(d.ws, { t: 'closed', why: why || 'Essa sala foi fechada' }); d.room = null; });
  for (const s of people(r)) { const d = devices.get(s.id); if (d) d.room = null; }
  rooms.delete(r.code);
}

/* o dono é quem está há mais tempo na sala e conectado; sem ninguém conectado, quem estiver há mais tempo */
function fixHost(r) {
  const h = people(r).find(s => s.id === r.host);
  if (h && !h.off && devices.get(h.id) && devices.get(h.id).ws) return;
  const L = people(r).sort((a, b) => a.at - b.at), on = L.filter(s => !s.off);
  const n = on[0] || L[0];
  if (n) r.host = n.id;
}

/* sem pessoas, a sala fecha na hora; sem ninguém conectado, a partida para e a sala fecha depois de 1 minuto
   (dá tempo de quem caiu por internet lenta voltar) */
function checkEmpty(r) {
  if (!people(r).length) return closeRoom(r);
  clearTimeout(r.emptyT); r.emptyT = null;
  if (!online(r).length) r.emptyT = setTimeout(() => closeRoom(r), T.empty);
}

/* tira a pessoa da cadeira: antes da partida a cadeira fica livre, durante a partida vira bot */
function vacate(r, s) {
  const seat = r.seats[s]; if (!seat || seat.kind !== 'human') return;
  if (seat.backT) clearTimeout(seat.backT);
  const d = devices.get(seat.id); if (d && d.room === r.code) d.room = null;
  if (r.state !== 'wait' && r.G && r.G.players[s]) { r.seats[s] = { kind: 'bot' }; r.G.players[s].type = 'bot'; }
  else r.seats[s] = null;
  fixHost(r); tellRoom(r); checkEmpty(r);
  if (rooms.has(r.code)) pump(r);
}

function join(d, r, quiet) {
  let s = seatOf(r, d.id);
  if (s < 0) {
    if (r.state === 'wait') {
      s = r.seats.findIndex(x => !x);
      if (s < 0) s = r.seats.findIndex(x => x && x.kind === 'bot');
    } else s = r.seats.findIndex((x, i) => x && x.kind === 'bot' && r.G && r.G.players[i]);
    if (s < 0) return send(d.ws, { t: 'error', code: 'full', msg: 'Essa sala está cheia' });
    if (d.room && d.room !== r.code) leave(d);
    r.seats[s] = { kind: 'human', id: d.id, name: d.name, at: now(), off: null, ready: false };
    if (r.G && r.G.players[s]) { r.G.players[s].type = 'human'; r.G.players[s].name = d.name; }
  }
  const seat = r.seats[s]; seat.off = null; if (seat.backT) { clearTimeout(seat.backT); seat.backT = null; }
  d.room = r.code; fixHost(r); checkEmpty(r);
  tellRoom(r);
  if (r.G) send(d.ws, { t: 'sync', g: r.G, n: r.n, el: elapsed(r) });
  if (!quiet) pump(r);
}

function leave(d) {
  const r = d.room && rooms.get(d.room); d.room = null;
  if (!r) return;
  const s = seatOf(r, d.id); if (s >= 0) vacate(r, s);
}

/* ---------- partida ---------- */
/* manda os eventos de uma jogada e espera todos terminarem de animar antes da próxima jogada de bot */
function apply(r, fn) {
  const before = r.G.turn;
  let ev;
  try { ev = fn(r.G); } catch (e) { return false; }
  r.n++;
  if (r.G.turn !== before) r.turnId++;
  if (r.G.phase === 'over') r.state = 'end';
  broadcast(r, { t: 'ev', ev, g: r.G, n: r.n, el: elapsed(r) });
  clearTimeout(r.ackT);
  r.wait = { n: r.n, need: new Set(online(r).map(s => s.id)) };
  if (!r.wait.need.size) r.wait = null;
  else r.ackT = setTimeout(() => { r.wait = null; pump(r); }, T.ack);
  if (r.state === 'end') { r.wait = null; clearTimeout(r.ackT); tellRoom(r); }
  return true;
}

function botMove(r) {
  const G = r.G, p = E.cur(G);
  apply(r, G => {
    if (G.phase === 'roll') return E.roll(G);
    if (G.phase === 'first') return E.first(G, Math.random() * 4 | 0);
    if (G.phase === 'enter') return E.enter(G, p.tokens.findIndex(t => t.p < 0));
    if (G.phase === 'pick') return E.pick(G, E.bestPick(G, false));
    return E.move(G, E.best(G, false));
  });
  pump(r);
}

/* decide quem joga agora: bot depois de uma pausa curta, pessoa conectada espera sem limite,
   pessoa que caiu ganha 15 segundos no começo da vez dela */
function pump(r) {
  if (!rooms.has(r.code) || r.state !== 'play' || r.wait || r.timer) return;
  if (!online(r).length) return; /* bots nunca jogam sozinhos */
  const G = r.G, s = G.turn, p = G.players[s], seat = r.seats[s];
  const at = (ms, f) => { r.timer = setTimeout(() => { r.timer = null; f(); }, ms); };
  const delay = G.phase === 'pick' ? T.pick : T.bot;
  if (p.type === 'bot' || !seat || seat.kind !== 'human') return at(delay, () => botMove(r));
  const d = devices.get(seat.id);
  if (d && d.ws && !seat.off) return;
  if (r.graced === r.turnId) return at(delay, () => botMove(r));
  at(T.grace, () => {
    const st = r.seats[s], dv = st && devices.get(st.id);
    if (st && st.kind === 'human' && dv && dv.ws && !st.off) return pump(r);
    r.graced = r.turnId; botMove(r);
  });
}

/* quem falta ficar pronto (o dono não precisa) e se dá para começar */
const waiting = r => people(r).filter(s => s.id !== r.host && !s.ready);
function startProblem(r) {
  const w = waiting(r);
  if (w.length) return w.length === 1 ? `Esperando ${w[0].name} ficar pronto` : `Esperando ${w.length} pessoas ficarem prontas`;
  if (r.fill === 'people' && people(r).length < 2) return 'No modo só pessoas, precisa de pelo menos 2 pessoas na sala';
  if (r.fill !== 'people' && r.seats.filter(Boolean).length < 2 && people(r).length < 1) return 'Precisa de pelo menos 2 cores ocupadas';
  return '';
}
function start(r) {
  if (r.fill !== 'people') r.seats = r.seats.map(s => s || { kind: 'bot' });
  const seats = r.seats.map((s, i) => !s ? null : { type: s.kind, name: s.kind === 'bot' ? NAME[i] : s.name, pad: null });
  r.G = E.create(r.mode, seats, r.opt.quick, { sup: r.opt.sup, free: r.opt.free, xmas: r.opt.xmas });
  r.state = 'play'; r.n = 0; r.turnId = 0; r.graced = -1; r.wait = null; r.startAt = now();
  tellRoom(r);
  broadcast(r, { t: 'start', g: r.G, n: 0, el: 0 });
  pump(r);
}

/* a jogada de uma pessoa: confere a vez, a fase e se o peão pode andar */
function act(d, m) {
  const r = d.room && rooms.get(d.room); if (!r || r.state !== 'play') return;
  const G = r.G, s = seatOf(r, d.id);
  if (s < 0 || s !== G.turn || G.players[s].type !== 'human') return send(d.ws, { t: 'error', code: 'turn', msg: 'Não é a sua vez' });
  const p = G.players[s], i = m.i, n = m.n, ok = Number.isInteger;
  let f = null;
  if (m.t === 'roll' && G.phase === 'roll') f = G => E.roll(G);
  else if (m.t === 'move' && G.phase === 'choose' && ok(i) && E.legal(G).includes(i)) f = G => E.move(G, i);
  else if (m.t === 'pick' && G.phase === 'pick' && ok(n) && n >= 1 && n <= 6 && (E.legal(G, n).length || ![1, 2, 3, 4, 5, 6].some(k => E.legal(G, k).length))) f = G => E.pick(G, n);
  else if (m.t === 'first' && G.phase === 'first' && ok(i) && i >= 0 && i < 4 && p.tokens[i].p < 0) f = G => E.first(G, i);
  else if (m.t === 'enter' && G.phase === 'enter' && ok(i) && i >= 0 && i < 4 && p.tokens[i].p === -1) f = G => E.enter(G, i);
  if (!f) return send(d.ws, { t: 'error', code: 'move', msg: 'Jogada inválida' });
  clearTimeout(r.timer); r.timer = null;
  if (apply(r, f)) pump(r);
}

/* ---------- celular como controle (modo local): o servidor só repassa os botões ----------
   O jogo abre um "ponto" (hub) com código; cada celular entra com o código e a cor do jogador. */
const hubs = new Map(); /* código → { code, key, ws, phones: [ws x4], gone } */
function hubMsg(ws, ctx, m) {
  if (m.t === 'hub') {
    let h = typeof m.code === 'string' && hubs.get(m.code);
    if (!h || h.key !== m.key) {
      if (hubs.size >= 300) return send(ws, { t: 'error', code: 'many', msg: 'Muitos jogos usando celular agora. Tente daqui a pouco' }), true;
      let code; do { code = ''; for (let i = 0; i < 6; i++) code += ABC[crypto.randomInt(ABC.length)]; } while (hubs.has(code));
      h = { code, key: crypto.randomBytes(9).toString('hex'), ws: null, phones: [null, null, null, null], gone: 0 }; hubs.set(code, h);
    }
    if (h.ws && h.ws !== ws) try { h.ws.close(4001, 'outro'); } catch (e) {}
    h.ws = ws; h.gone = 0; ctx.hub = h;
    send(ws, { t: 'hub', code: h.code, key: h.key, on: h.phones.map(Boolean) });
    h.phones.forEach(p => p && p.readyState === 1 && p.send('ok'));
    return true;
  }
  if (m.t === 'pt' && ctx.hub) { const p = ctx.hub.phones[m.s]; if (p && p.readyState === 1 && typeof m.x === 'string' && m.x.length < 300) p.send(m.x); return true; }
  if (m.t === 'phone') {
    const h = typeof m.h === 'string' && hubs.get(m.h.toUpperCase()), s = m.s;
    if (!h || !Number.isInteger(s) || s < 0 || s > 3) { ws.send('semjogo'); return true; }
    const old = h.phones[s]; if (old && old !== ws) { try { old.send('trocado'); old.close(4002, 'outro celular'); } catch (e) {} }
    h.phones[s] = ws; ctx.phone = { h, s };
    ws.send(h.ws ? 'ok' : 'espera');
    send(h.ws, { t: 'pon', s });
    return true;
  }
  if (ctx.phone) {
    const { h, s } = ctx.phone;
    if (m.t === 'bye' && h.phones[s] === ws) { h.phones[s] = null; ctx.phone = null; send(h.ws, { t: 'pbye', s }); return true; }
    if (m.t === 'b' && typeof m.x === 'string' && /^[du]\d{1,2}$/.test(m.x) && h.phones[s] === ws) send(h.ws, { t: 'pb', s, x: m.x });
    return true; /* 'p' é só para manter a conexão viva */
  }
  return false;
}
function hubClose(ws, ctx) {
  if (ctx.phone) { const { h, s } = ctx.phone; if (h.phones[s] === ws) { h.phones[s] = null; send(h.ws, { t: 'poff', s }); } }
  if (ctx.hub && ctx.hub.ws === ws) { ctx.hub.ws = null; ctx.hub.gone = now(); ctx.hub.phones.forEach(p => p && p.readyState === 1 && p.send('espera')); }
}

/* ---------- conexão ---------- */
function handle(ws, d0, m) {
  if (hubMsg(ws, d0, m)) return;
  let d = d0.dev;
  if (m.t === 'hello') {
    const id = typeof m.id === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(m.id) ? m.id : null;
    const name = cleanName(m.name);
    if (!id) return send(ws, { t: 'error', code: 'hello', msg: 'Aparelho inválido' });
    d = devices.get(id);
    if (d && d.ws && d.ws !== ws) { send(d.ws, { t: 'kick' }); d.ws.close(4000, 'outra aba'); }
    if (!d) { d = { id, name: '', ws: null, room: null, rtt: 0, emo: 0, tries: 0, until: 0 }; devices.set(id, d); }
    d.ws = ws; d0.dev = d;
    if (name.length >= 2) d.name = name;
    const r = d.room && rooms.get(d.room);
    send(ws, { t: 'hi', boot: BOOT, room: r ? r.code : null });
    if (r) {
      const s = seatOf(r, id);
      if (s >= 0) {
        if (name.length >= 2) { r.seats[s].name = name; if (r.G && r.G.players[s] && r.G.players[s].type === 'human') r.G.players[s].name = name; }
        join(d, r);
      } else d.room = null;
    }
    return;
  }
  if (!d) return send(ws, { t: 'error', code: 'hello', msg: 'Mande hello primeiro' });
  const r = d.room && rooms.get(d.room), isHost = r && r.host === d.id;
  switch (m.t) {
    case 'ping': send(ws, { t: 'pong', c: m.c }); if (typeof m.r === 'number' && m.r >= 0 && m.r < 60000) d.rtt = m.r; break;
    case 'name': { const n = cleanName(m.name); if (n.length < 2) return send(ws, { t: 'error', code: 'name', msg: 'O apelido precisa de 2 a 14 letras' }); d.name = n; break; }
    case 'list': send(ws, { t: 'rooms', list: listRooms() }); break;
    case 'create': {
      if (d.name.length < 2) return send(ws, { t: 'error', code: 'name', msg: 'Escolha um apelido primeiro' });
      if (rooms.size >= LIMIT.rooms) return send(ws, { t: 'error', code: 'many', msg: 'Muitas salas abertas agora. Tente de novo daqui a pouco' });
      const mode = m.mode === 'classic' ? 'classic' : 'power', pass = typeof m.pass === 'string' ? m.pass : '';
      if (pass && (pass.length < 3 || pass.length > 12)) return send(ws, { t: 'error', code: 'pass', msg: 'A senha precisa de 3 a 12 caracteres' });
      const code = makeCode(); if (!code) return send(ws, { t: 'error', code: 'many', msg: 'Tente de novo' });
      if (d.room) leave(d);
      const salt = pass ? crypto.randomBytes(8).toString('hex') : '';
      const nr = { code, mode, opt: readOpt(m), fill: m.fill === 'people' ? 'people' : 'bots', salt, hash: pass ? hash(pass, salt) : '', host: d.id, seats: [null, null, null, null], state: 'wait', G: null, n: 0, turnId: 0, graced: -1, wait: null, timer: null };
      rooms.set(code, nr);
      join(d, nr);
      break;
    }
    case 'join': {
      if (d.name.length < 2) return send(ws, { t: 'error', code: 'name', msg: 'Escolha um apelido primeiro' });
      const code = typeof m.code === 'string' ? m.code.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
      const nr = rooms.get(code);
      if (!nr) return send(ws, { t: 'error', code: 'none', msg: 'Sala não encontrada. Confira o código' });
      if (seatOf(nr, d.id) >= 0) return join(d, nr);
      if (nr.hash) {
        if (d.until > now()) return send(ws, { t: 'error', code: 'wait', msg: 'Muitas tentativas. Espere 1 minuto' });
        if (typeof m.pass !== 'string' || !m.pass) return send(ws, { t: 'error', code: 'needpass', msg: 'Essa sala tem senha', room: code });
        if (m.pass.length > 12 || hash(m.pass, nr.salt) !== nr.hash) {
          if (++d.tries >= LIMIT.tries) { d.tries = 0; d.until = now() + T.lock; }
          return send(ws, { t: 'error', code: 'badpass', msg: 'Senha errada', room: code });
        }
        d.tries = 0;
      }
      join(d, nr);
      break;
    }
    case 'leave': leave(d); send(ws, { t: 'left' }); break;
    case 'seat': {
      if (!r || r.state !== 'wait') return;
      const s = m.s, from = seatOf(r, d.id);
      if (!Number.isInteger(s) || s < 0 || s > 3 || r.seats[s] || from < 0) return;
      r.seats[s] = r.seats[from]; r.seats[from] = null; tellRoom(r); break;
    }
    case 'bot': {
      if (!r || !isHost || r.state !== 'wait') return;
      const s = m.s; if (!Number.isInteger(s) || s < 0 || s > 3) return;
      if (m.on && !r.seats[s]) r.seats[s] = { kind: 'bot' };
      else if (!m.on && r.seats[s] && r.seats[s].kind === 'bot') r.seats[s] = null;
      tellRoom(r); break;
    }
    case 'opts': {
      if (!r || !isHost || r.state !== 'wait') return;
      r.mode = m.mode === 'classic' ? 'classic' : 'power'; r.opt = readOpt(m);
      for (const s of people(r)) s.ready = false; /* regras mudaram: cada um confirma de novo */
      tellRoom(r); break;
    }
    case 'start': {
      if (!r || !isHost || r.state !== 'wait') return;
      const why = startProblem(r);
      if (why) return send(ws, { t: 'error', code: 'few', msg: why });
      start(r); break;
    }
    case 'ready': {
      if (!r || r.state !== 'wait') return;
      const s = seatOf(r, d.id); if (s < 0) return;
      r.seats[s].ready = !!m.on; tellRoom(r); break;
    }
    case 'fill': {
      if (!r || !isHost || r.state !== 'wait') return;
      r.fill = m.fill === 'people' ? 'people' : 'bots'; tellRoom(r); break;
    }
    case 'again': {
      if (!r || !isHost || r.state !== 'end') return;
      clearTimeout(r.timer); r.timer = null; r.G = null; r.state = 'wait'; r.wait = null; r.startAt = 0;
      r.seats = r.seats.map(s => s && s.kind === 'human' ? Object.assign(s, { ready: false }) : null);
      tellRoom(r); break;
    }
    case 'resync': if (r && r.G) send(ws, { t: 'sync', g: r.G, n: r.n, el: elapsed(r) }); break;
    case 'roll': case 'move': case 'pick': case 'first': case 'enter': act(d, m); break;
    case 'done': {
      if (!r || !r.wait || m.n !== r.wait.n) return;
      r.wait.need.delete(d.id);
      if (!r.wait.need.size) { r.wait = null; clearTimeout(r.ackT); pump(r); }
      break;
    }
    case 'emoji': {
      if (!r || !Number.isInteger(m.k) || m.k < 0 || m.k > 7 || now() - d.emo < 1000) return;
      d.emo = now(); broadcast(r, { t: 'emoji', s: seatOf(r, d.id), k: m.k }); break;
    }
  }
}

/* a pessoa caiu: fica marcada, tem 5 minutos para voltar */
function drop(d) {
  const r = d.room && rooms.get(d.room); if (!r) return;
  const s = seatOf(r, d.id); if (s < 0) return;
  const seat = r.seats[s]; seat.off = now();
  clearTimeout(seat.backT);
  seat.backT = setTimeout(() => { if (r.seats[s] === seat && seat.off) vacate(r, s); }, T.back);
  if (r.wait) { r.wait.need.delete(d.id); if (!r.wait.need.size) { r.wait = null; clearTimeout(r.ackT); } }
  fixHost(r); tellRoom(r); checkEmpty(r); pump(r);
}

/* ---------- números para o painel do Tito Games: só totais, nunca códigos, apelidos ou senhas ---------- */
const PLAN = { mb: +process.env.LIMITE_MEMORIA_MB || 512, cpu: +process.env.LIMITE_CPU || 0.1 }; /* plano gratuito do Render */
let cpuWas = process.cpuUsage(), cpuAt = now(), cpuUse = 0;
setInterval(() => {
  const c = process.cpuUsage(cpuWas), t = now();
  cpuUse = (c.user + c.system) / 1000 / (t - cpuAt) / PLAN.cpu; cpuWas = process.cpuUsage(); cpuAt = t;
}, 15000).unref();
function status() {
  let n = 0; for (const r of rooms.values()) n += online(r).length;
  const local = [...hubs.values()].filter(h => h.ws);
  return {
    jogo: 'Ludo Faísca', salas: { abertas: rooms.size, limite: LIMIT.rooms },
    pessoas: { agora: n, limite: LIMIT.rooms * LIMIT.seats, porSala: LIMIT.seats },
    controles: { jogos: local.length, celulares: local.reduce((a, h) => a + h.phones.filter(Boolean).length, 0), limite: 300 },
    maquina: { memoriaMB: Math.round(process.memoryUsage().rss / 1048576), memoriaLimiteMB: PLAN.mb, cpu: Math.round(cpuUse * 100) / 100, ligadoHaSegundos: Math.round(process.uptime()) }
  };
}

/* ---------- HTTP: saúde, o próprio jogo e a conexão ---------- */
const GAME = ['../index.html', 'public/index.html'].map(f => path.join(__dirname, f)).find(f => fs.existsSync(f));
const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }); return res.end('ok ' + rooms.size); }
  /* o portal Tito Games carrega esta imagem para saber se o servidor já acordou */
  if (u === '/acordado.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>'); }
  if (u === '/status') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(status())); }
  /* o painel pergunta aqui primeiro: com o jogo dormindo, o Render responde sozinho e não acorda o servidor */
  if (u === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }); return res.end('# jogo ligado\nUser-agent: *\nAllow: /\n'); }
  if (u === '/controle' || u === '/controle.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); return fs.createReadStream(path.join(__dirname, 'controle.html')).pipe(res); }
  if ((u === '/' || u === '/index.html') && GAME) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(GAME).pipe(res); }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Servidor do Ludo Faísca');
});
function originOk(req) {
  const o = req.headers.origin;
  if (!o || o === 'null' || o.startsWith('file:')) return true;
  if (ORIGINS.includes('*') || ORIGINS.includes(o)) return true;
  return o === 'https://' + req.headers.host || o === 'http://' + req.headers.host;
}
const wss = new WebSocketServer({ server, maxPayload: LIMIT.size, verifyClient: info => originOk(info.req) });
wss.on('connection', ws => {
  const ctx = { dev: null }; let n = 0, win = now();
  ws.alive = true; ws.on('pong', () => ws.alive = true);
  ws.on('message', (buf, isBin) => {
    if (now() - win > 1000) { win = now(); n = 0; }
    if (++n > LIMIT.rate) return ws.close(1008, 'mensagens demais');
    if (isBin) return;
    let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    try { handle(ws, ctx, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => { hubClose(ws, ctx); const d = ctx.dev; if (d && d.ws === ws) { d.ws = null; drop(d); } });
  ws.on('error', () => {});
});
/* a cada 5 segundos: pings das salas, e derruba conexões mortas */
setInterval(() => {
  for (const r of rooms.values()) broadcast(r, { t: 'pings', p: r.seats.map(s => s && s.kind === 'human' ? { ms: Math.round((devices.get(s.id) || {}).rtt || 0), off: !!s.off } : null) });
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; try { ws.ping(); } catch (e) {} }
  /* pontos de celular sem o jogo aberto há 30 minutos somem */
  for (const [c, h] of hubs) if (!h.ws && h.gone && now() - h.gone > 1800000 * K) { h.phones.forEach(p => { try { p && p.send('semjogo'); p && p.close(); } catch (e) {} }); hubs.delete(c); }
  /* esquece aparelhos que saíram há mais de 1 hora */
  for (const [id, d] of devices) if (!d.ws && !d.room && (!d.until || d.until < now())) { d.gone = d.gone || now(); if (now() - d.gone > 3600000) devices.delete(id); } else d.gone = 0;
}, T.ping).unref();
if (require.main === module) server.listen(PORT, () => console.log('Ludo Faísca online na porta ' + PORT));
module.exports = { server, rooms, devices, hubs, status };
