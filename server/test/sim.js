/* Teste do servidor: aparelhos simulados jogam partidas inteiras, caem, voltam, erram senha.
   Rode com: LUDO_TEST=1 node test/sim.js */
process.env.LUDO_TEST = '1'; process.env.PORT = '0';
const WebSocket = require('ws');
const E = require('../engine.js');
const { server, rooms } = require('../server.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let URL, fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FALHOU: ' + m); } else console.log('ok: ' + m); };

class Dev {
  constructor(name, id, play = true) { this.name = name; this.id = id || ('dev' + Math.random().toString(36).slice(2, 12)); this.play = play; this.msgs = []; this.G = null; this.room = null; this.errs = []; }
  open(origin) {
    return new Promise((res, rej) => {
      const ws = this.ws = new WebSocket(URL, origin ? { headers: { Origin: origin } } : {});
      ws.on('open', () => { this.send({ t: 'hello', id: this.id, name: this.name }); res(this); });
      ws.on('error', rej);
      ws.on('close', (c) => { this.closed = c; });
      ws.on('message', b => this.on(JSON.parse(b)));
    });
  }
  send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  on(m) {
    this.msgs.push(m);
    if (m.t === 'room') this.room = m;
    if (m.t === 'error') this.errs.push(m);
    if (m.t === 'start' || m.t === 'sync') { this.G = m.g; this.act(); }
    if (m.t === 'ev') { this.G = m.g; this.n = m.n; setTimeout(() => { this.send({ t: 'done', n: m.n }); this.act(); }, 1); }
  }
  /* joga como uma pessoa: escolhe qualquer jogada válida */
  act() {
    const G = this.G; if (!this.play || !G || !this.room || G.phase === 'over' || G.turn !== this.room.me || G.players[G.turn].type !== 'human') return;
    const p = G.players[G.turn], home = p.tokens.map((t, i) => t.p < 0 ? i : -1).filter(i => i >= 0);
    if (G.phase === 'roll') this.send({ t: 'roll' });
    else if (G.phase === 'choose') { const L = E.legal(G); this.send({ t: 'move', i: L[Math.random() * L.length | 0] }); }
    else if (G.phase === 'pick') { const n = [1, 2, 3, 4, 5, 6].find(k => E.legal(G, k).length) || 1; this.send({ t: 'pick', n }); }
    else if (G.phase === 'first') this.send({ t: 'first', i: home[0] });
    else if (G.phase === 'enter') this.send({ t: 'enter', i: p.tokens.findIndex(t => t.p === -1) });
  }
  last(t) { for (let i = this.msgs.length - 1; i >= 0; i--) if (this.msgs[i].t === t) return this.msgs[i]; }
  async until(f, ms = 20000) { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) return false; await sleep(10); } return true; }
}

(async () => {
  await new Promise(r => server.listen(0, r));
  URL = 'ws://localhost:' + server.address().port;

  /* 1. partidas inteiras: 4 pessoas, modo poderes com todas as opções */
  for (const [mode, opt] of [['power', { quick: true, sup: true, xmas: true, free: true }], ['classic', { quick: false }], ['power', { quick: false, sup: true }]]) {
    const A = await new Dev('Ana').open(), B = await new Dev('Beto').open(), C = await new Dev('Cris').open(), D = await new Dev('Davi').open();
    A.send({ t: 'create', mode, opt });
    await A.until(() => A.room);
    const code = A.room.code;
    ok(/^[A-HJ-NP-Z2-9]{5}$/.test(code), 'código da sala ' + code + ' sem O, 0, I, 1');
    for (const X of [B, C, D]) X.send({ t: 'join', code });
    await A.until(() => A.room.seats.filter(s => s.k === 'h').length === 4);
    A.send({ t: 'start' }); await A.until(() => A.errs.length);
    ok(A.errs[0].code === 'few' && !A.G, 'não começa enquanto alguém não está pronto: ' + A.errs[0].msg);
    for (const X of [B, C, D]) X.send({ t: 'ready', on: true });
    await A.until(() => A.room.seats.every(s => s.ready));
    A.send({ t: 'start' });
    const done = await A.until(() => [A, B, C, D].every(X => X.G && X.G.phase === 'over'), 120000);
    if (!done) { const r = rooms.get(code); console.log('travou', r.G.phase, r.G.turn, r.wait, !!r.timer, [A, B, C, D].map(X => X.errs.map(e => e.code).join() + ' ' + (X.G && X.G.phase))); }
    ok(done, `partida ${mode} com 4 pessoas terminou (${A.n} jogadas)`);
    ok([B, C, D].every(X => JSON.stringify(X.G) === JSON.stringify(A.G)), 'os 4 aparelhos terminaram com o mesmo estado');
    ok(A.room.state === 'end', 'sala marcada como fim');
    A.send({ t: 'again' });
    await A.until(() => [A, B, C, D].every(X => X.room.state === 'wait'));
    ok(!B.room.seats[1].ready, 'jogar de novo: todo mundo confirma pronto de novo');
    ok(B.room.state === 'wait', 'Jogar de novo volta todos para a sala de espera');
    for (const X of [A, B, C, D]) X.ws.close();
    await sleep(50);
  }

  /* 2. pessoa + 3 bots */
  {
    const A = await new Dev('Solo').open();
    A.send({ t: 'create', mode: 'power', opt: { quick: true } });
    await A.until(() => A.room);
    A.send({ t: 'fill', fill: 'people' }); await A.until(() => A.room.fill === 'people');
    A.send({ t: 'start' }); await A.until(() => A.errs.length);
    ok(A.errs[0].code === 'few' && !A.G, 'só pessoas: não começa sozinho');
    A.send({ t: 'fill', fill: 'bots' }); await A.until(() => A.room.fill === 'bots');
    A.send({ t: 'start' }); await A.until(() => A.G);
    ok(A.G.players.filter(p => p && p.type === 'bot').length === 3, 'completar com bots: as 3 cores vazias viram bots');
    ok(await A.until(() => A.G && A.G.phase === 'over', 120000), 'partida com 1 pessoa e 3 bots terminou');
    A.ws.close(); await sleep(50);
  }

  /* 3. senha, tentativas, sala cheia, código errado */
  {
    const A = await new Dev('Dona').open(), B = await new Dev('Bia').open();
    A.send({ t: 'create', mode: 'classic', opt: {}, pass: 'abc123' });
    await A.until(() => A.room);
    const code = A.room.code;
    B.send({ t: 'list' }); await B.until(() => B.last('rooms'));
    const row = B.last('rooms').list.find(r => r.code === code);
    ok(row && row.lock && row.n === 1 && row.mode === 'classic' && row.open, 'lista mostra a sala com cadeado, modo e 1 pessoa');
    B.send({ t: 'join', code }); await B.until(() => B.errs.length === 1);
    ok(B.errs[0].code === 'needpass', 'sala com senha pede a senha');
    for (let k = 0; k < 5; k++) B.send({ t: 'join', code, pass: 'errada' + k });
    await B.until(() => B.errs.length === 6);
    ok(B.errs.slice(1).every(e => e.code === 'badpass'), '5 senhas erradas avisam "Senha errada"');
    B.send({ t: 'join', code, pass: 'abc123' }); await B.until(() => B.errs.length === 7);
    ok(B.errs[6].code === 'wait', 'depois de 5 erros, espera mesmo com a senha certa');
    await sleep(1300);
    B.send({ t: 'join', code, pass: 'abc123' }); await B.until(() => B.room);
    ok(B.room && B.room.code === code, 'depois da espera, a senha certa entra');
    B.send({ t: 'join', code: 'ZZZZZ' }); await B.until(() => B.errs.length === 8);
    ok(B.errs[7].code === 'none', 'código inexistente avisa');
    const X = [];
    for (let k = 0; k < 3; k++) { const d = await new Dev('Extra' + k).open(); d.send({ t: 'join', code, pass: 'abc123' }); X.push(d); }
    await X[2].until(() => X[2].errs.length || X[2].room);
    ok(X[2].errs[0] && X[2].errs[0].code === 'full', 'quinta pessoa vê "Essa sala está cheia"');
    ok(!JSON.stringify(rooms.get(code)).includes('abc123'), 'a senha não fica guardada em texto');
    for (const d of [A, B, ...X]) d.ws.close(); await sleep(50);
  }

  /* 4. queda: bot joga depois da espera, a pessoa volta e retoma; sair vira bot; dono passa adiante */
  {
    const A = await new Dev('Host').open(), B = await new Dev('Queda', 'devQUEDA123').open();
    B.play = true;
    A.send({ t: 'create', mode: 'power', opt: { quick: true } }); await A.until(() => A.room);
    const code = A.room.code;
    B.send({ t: 'join', code }); await A.until(() => A.room.seats[1].k === 'h');
    B.send({ t: 'ready', on: true }); await A.until(() => A.room.seats[1].ready);
    A.send({ t: 'start' }); await A.until(() => A.G);
    await A.until(() => A.n > 6);
    B.ws.close(); await A.until(() => A.room.seats[1].off);
    ok(A.room.seats[1].off, 'quem caiu aparece como desconectado');
    const n0 = A.n;
    await A.until(() => A.G.turn === 1 && A.n > n0, 20000);
    await A.until(() => A.n > n0 + 3, 20000);
    ok(A.G.players[1].type === 'human' && A.n > n0 + 3, 'na vez de quem caiu, o bot joga e a cor continua da pessoa');
    const B2 = await new Dev('Queda', 'devQUEDA123').open();
    await B2.until(() => B2.last('sync'));
    ok(B2.room && B2.room.me === 1 && !B2.room.seats[1].off, 'ao voltar, retoma a mesma cor');
    ok(B2.last('hi').room === code, 'o servidor lembra a sala de quem voltou');
    const n1 = A.n; await A.until(() => A.n > n1 + 10, 30000);
    ok(A.n > n1 + 10, 'a partida segue com a pessoa de volta');
    A.send({ t: 'leave' }); await B2.until(() => B2.room.host === 1);
    ok(B2.room.host === 1, 'dono saiu: a outra pessoa virou dona');
    ok(B2.room.seats[0].k === 'b', 'quem saiu no meio da partida virou bot');
    const C = await new Dev('Novo').open();
    C.send({ t: 'join', code }); await C.until(() => C.last('sync'));
    ok(C.room.me === 0 && C.G.players[0].type === 'human' && C.G.players[0].name === 'Novo', 'entrar em andamento assume o lugar do bot, com peões e placar');
    B2.ws.close(); C.ws.close(); A.ws.close();
    await sleep(100);
    const r0 = rooms.get(code), n2 = r0 && r0.n;
    await sleep(T(50000));
    ok(rooms.has(code) && rooms.get(code).n === n2, 'sem ninguém conectado, os bots não jogam sozinhos e a sala espera');
    await sleep(T(10000) + 300);
    ok(!rooms.has(code), 'sala sem ninguém conectado fecha depois de 1 minuto');
    const P = await new Dev('Volta').open(), Q = await new Dev('Sai').open();
    P.send({ t: 'create', mode: 'power', opt: {} }); await P.until(() => P.room);
    const c2 = P.room.code; Q.send({ t: 'join', code: c2 }); await P.until(() => P.room.seats[1].k === 'h');
    Q.send({ t: 'ready', on: true }); await P.until(() => P.room.seats[1].ready); P.send({ t: 'start' }); await P.until(() => P.G);
    P.ws.close(); await sleep(100); Q.ws.close(); await sleep(T(40000));
    const P2 = await new Dev('Volta', P.id).open(); await P2.until(() => P2.last('sync'));
    ok(rooms.has(c2) && P2.room.me === 0, 'quem volta antes de 1 minuto retoma a partida');
    const n3 = rooms.get(c2).n; await sleep(1000);
    ok(rooms.get(c2).n > n3, 'com alguém de volta, a partida continua');
    P2.send({ t: 'leave' }); await sleep(100);
    ok(rooms.has(c2), 'uma pessoa ainda pode voltar: a sala espera');
    await sleep(T(60000) + 300);
    ok(!rooms.has(c2), 'ninguém voltou em 1 minuto: a sala fecha');
    const X = await new Dev('Xis').open(), Y = await new Dev('Ypsilon').open();
    X.send({ t: 'create', mode: 'classic', opt: {} }); await X.until(() => X.room);
    const c3 = X.room.code; Y.send({ t: 'join', code: c3 }); await X.until(() => X.room.seats[1].k === 'h');
    Y.send({ t: 'ready', on: true }); await X.until(() => X.room.seats[1].ready);
    X.send({ t: 'fill', fill: 'people' }); await X.until(() => X.room.fill === 'people');
    X.send({ t: 'start' }); await X.until(() => X.G);
    ok(X.G.players.filter(Boolean).length === 2, 'só pessoas: a partida tem só as 2 pessoas, sem bots'); await X.until(() => X.G);
    X.send({ t: 'leave' }); Y.send({ t: 'leave' }); await sleep(100);
    ok(!rooms.has(c3), 'todo mundo saiu da sala: fecha na hora, sem bots jogando');
  }

  /* 5. troca de aba, limites */
  {
    const A = await new Dev('Aba', 'devABA12345').open();
    const A2 = await new Dev('Aba', 'devABA12345').open();
    await sleep(100);
    ok(A.closed === 4000, 'abrir o jogo em outra aba fecha a conexão antiga');
    let refused = false;
    await new Dev('Render').open('https://ludo-faisca.onrender.com').catch(() => refused = true);
    ok(!refused, 'jogo aberto pelo endereço do Render conecta');
    const ok2 = await new Dev('TV').open().then(() => true, () => false);
    ok(ok2, 'app da TV (sem endereço) conecta');
    const S = await new Dev('Spam').open();
    for (let k = 0; k < 3500; k++) S.send({ t: 'list' });
    await sleep(100);
    ok(S.closed === 1008, 'mensagens demais por segundo fecha a conexão');
    const Big = await new Dev('Grande').open();
    Big.send({ t: 'name', name: 'x'.repeat(3000) }); await sleep(100);
    ok(Big.closed === 1009, 'mensagem acima de 2 KB fecha a conexão');
    const Nm = await new Dev('<b>Hack</b>"').open();
    Nm.send({ t: 'create', mode: 'power', opt: {} }); await Nm.until(() => Nm.room);
    ok(!/[<>"]/.test(Nm.room.seats[0].name), 'apelido sem HTML: ' + Nm.room.seats[0].name);
    A2.ws.close(); Nm.ws.close();
  }
  /* 6. celular como controle: o servidor repassa os botões */
  {
    const raw = () => new Promise(res => { const w = new WebSocket(URL); w.got = []; w.on('message', b => w.got.push(b.toString())); w.on('open', () => res(w)); });
    const host = await raw(); host.send(JSON.stringify({ t: 'hub' })); await sleep(100);
    const hub = JSON.parse(host.got[0]); ok(hub.t === 'hub' && /^[A-Z2-9]{6}$/.test(hub.code), 'o jogo recebe um código para os celulares: ' + hub.code);
    const ph = await raw(); ph.send(JSON.stringify({ t: 'phone', h: hub.code, s: 2 })); await sleep(100);
    ok(ph.got[0] === 'ok' && host.got.some(x => x.includes('"pon"') && x.includes('"s":2')), 'celular do Amarelo conecta e o jogo fica sabendo');
    ph.send(JSON.stringify({ t: 'b', x: 'd0' })); await sleep(50);
    ok(host.got.some(x => x === JSON.stringify({ t: 'pb', s: 2, x: 'd0' })), 'botão A do celular chega no jogo');
    host.send(JSON.stringify({ t: 'pt', s: 2, x: 'v120' })); await sleep(50);
    ok(ph.got.includes('v120'), 'vibração do jogo chega no celular');
    const bad = await raw(); bad.send(JSON.stringify({ t: 'phone', h: 'ZZZZZZ', s: 0 })); await sleep(50);
    ok(bad.got[0] === 'semjogo', 'código errado avisa o celular');
    const st = await fetch(URL.replace('ws', 'http') + '/status'), txt = await st.text(), dados = JSON.parse(txt);
    ok(st.headers.get('access-control-allow-origin') === '*' && dados.salas.limite === 50 && dados.salas.abertas === rooms.size && dados.controles.jogos === 1 && dados.controles.celulares === 1, 'painel recebe os totais: ' + txt);
    ok(!txt.includes(hub.code) && ![...rooms.keys()].some(c => txt.includes(c)), 'painel não recebe códigos de sala');
    ph.close(); await sleep(100);
    ok(host.got.some(x => x.includes('"poff"')), 'celular desligou: o jogo fica sabendo');
    const ph2 = await raw(); ph2.send(JSON.stringify({ t: 'phone', h: hub.code, s: 1 })); await sleep(50); ph2.send(JSON.stringify({ t: 'bye' })); await sleep(50);
    ok(host.got.some(x => x === JSON.stringify({ t: 'pbye', s: 1 })), 'Sair no celular avisa o jogo');
    host.close(); bad.close();
  }
  console.log(fails ? `\n${fails} FALHAS` : '\nTudo certo');
  process.exit(fails ? 1 : 0);
})();
function T(ms) { return ms * 0.02; }
