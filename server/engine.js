/* Regras do Ludo Faísca. Gerado a partir do jogo: não edite aqui, rode `node sync-engine.js`. */
/* ===== Regras: sem tela, sem som. Cada ação devolve a lista do que aconteceu. ===== */
const E=(()=>{
const TRACK=[];{const a=(r,c)=>TRACK.push([r,c]);
for(let c=1;c<6;c++)a(6,c);for(let r=5;r>=0;r--)a(r,6);a(0,7);for(let r=0;r<6;r++)a(r,8);
for(let c=9;c<15;c++)a(6,c);a(7,14);for(let c=14;c>8;c--)a(8,c);for(let r=9;r<15;r++)a(r,8);
a(14,7);for(let r=14;r>8;r--)a(r,6);for(let c=5;c>=0;c--)a(8,c);a(7,0);a(6,0)}
const STAR=new Set([0,8,13,21,26,34,39,47]);
const LAST=50,GOAL=56;
const SET=['tnt','tnt','rocket','rocket','tramp','tramp','shield','ice','magic','x2','x3','fire'];
let rnd=Math.random;
const ri=(a,b)=>a+Math.floor(rnd()*(b-a+1));
const cell=(s,p)=>p>=0&&p<=LAST?(p+s*13)%52:-1;
const cur=G=>G.players[G.turn];
function freeCell(G){const used=new Set(Object.keys(G.powers).map(Number));
 G.players.forEach((p,s)=>p&&p.tokens.forEach(t=>used.add(cell(s,t.p))));
 const o=[];for(let i=0;i<52;i++)if(!STAR.has(i)&&!used.has(i))o.push(i);return o[ri(0,o.length-1)]}
/* poder usado reaparece de 10 a 20 casas à frente de onde estava */
function nextCell(G,c){const used=new Set(Object.keys(G.powers).map(Number));G.players.forEach((p,s)=>p&&p.tokens.forEach(t=>used.add(cell(s,t.p))));
 const o=[];for(let d=10;d<=20;d++){const i=(c+d)%52;if(!STAR.has(i)&&!used.has(i))o.push(i)}return o.length?o[ri(0,o.length-1)]:freeCell(G)}
/* opt.sup: super força ligada; opt.free: sem peão em jogo, escolhe um e sai sem precisar do 6 */
function create(mode,seats,quick,opt={}){const G={mode,opt,superDone:opt.sup===false,quick:!!quick,used:0,players:seats.map(s=>s?{...s,tokens:[0,1,2,3].map(()=>({p:-1,shield:0,fire:0,frozen:0,mult:1})),kills:0,deaths:0,stuck:0,got:0,rank:0}:null),powers:{},turn:0,phase:'roll',raw:0,val:0,sixes:0,bonus:false,ranks:[]};
 const a=seats.map((s,i)=>s?i:-1).filter(i=>i>=0);G.turn=a[ri(0,a.length-1)];
 if(mode==='power')for(const t of SET)G.powers[freeCell(G)]=t;if(quick){G.phase='first';G.opener=G.turn}return G}
/* largada rápida: cada jogador escolhe um peão que já começa no tabuleiro */
function first(G,i){const s=G.turn,ev=[{e:'step',s,i,from:-1,to:0}];cur(G).tokens[i].p=0;cur(G).out=true;
 do G.turn=(G.turn+1)%4;while(!cur(G));if(G.turn===G.opener)G.phase='roll';ev.push({e:'turn'});return ev}
/* depois de já ter saído uma vez, quem fica sem peão em jogo pode colocar um de graça */
const alone=p=>!p.tokens.some(t=>t.p>=0&&t.p<GOAL);
const ready=G=>{G.phase=G.opt&&G.opt.free&&cur(G).out&&alone(cur(G))?'enter':'roll'};
function enter(G,i){const t=cur(G).tokens[i];if(G.phase!=='enter'||t.p!==-1)throw Error('jogada inválida');t.p=0;G.phase='roll';return[{e:'step',s:G.turn,i,from:-1,to:0}]}
/* o mesmo número sai no máximo 3 vezes seguidas para cada jogador */
function dice(p){const h=p.hist||[],ban=h.length===3&&h[0]===h[1]&&h[1]===h[2]?h[0]:0;let n,k=0;do n=draw(p,ban);while(n===ban&&++k<200);return n}
const note=(p,n)=>{p.hist=(p.hist||[]).concat(n).slice(-3)};
/* sem nenhum peão em jogo, o 6 fica mais provável a cada tentativa e é certo na 4ª */
const LUCK=[.4,.55,.75,1];
function draw(p,ban){if(!alone(p)){p.miss=0;return ri(1,6)}
 const m=p.miss||0;if(ban!==6&&rnd()<LUCK[Math.min(3,m)]){p.miss=0;return 6}let n;do n=ri(1,5);while(n===ban);p.miss=m+1;return n}
/* casas que o peão anda com este dado: só o dele é multiplicado */
const dist=(t,n)=>{const m=t.mult||1;return m>1&&t.p>=0&&t.p+n*m>GOAL?n:n*m};
function can(G,t,raw){if(t.frozen||t.p===GOAL)return false;return t.p<0?raw===6:t.p+dist(t,raw)<=GOAL}
const legal=(G,raw=G.raw)=>cur(G).tokens.map((t,i)=>can(G,t,raw)?i:-1).filter(i=>i>=0);
function endTurn(G,ev){for(const t of cur(G).tokens)if(t.frozen)t.frozen--;
 G.sixes=0;G.bonus=false;
 do G.turn=(G.turn+1)%4;while(!cur(G)||cur(G).rank);
 if(G.mode==='power'&&!G.superDone){const n=G.players.filter(Boolean).length;G.turns=(G.turns||0)+1;if(G.superAt==null)G.superAt=G.turns+ri(3*n,16*n);
  if(G.turns>=G.superAt){G.supers=(G.supers||0)+1; /* no Natal aparece 2 vezes; fora dele, 1 */
   if(G.supers>=(G.opt&&G.opt.xmas?2:1))G.superDone=true;else G.superAt=G.turns+ri(5*n,16*n);const c=freeCell(G);G.powers[c]='super';ev.push({e:'appear',c})}}
 ready(G);ev.push({e:'turn'})}
function after(G,ev){if(G.phase==='over')return ev;
 if(cur(G).rank)endTurn(G,ev);
 else if(G.bonus){G.bonus=false;ready(G);ev.push({e:'again'})}else endTurn(G,ev);return ev}
function roll(G,force){const p=cur(G),ev=[],raw=force||dice(p);note(p,raw);
 G.raw=G.val=raw;G.sixes=raw===6?G.sixes+1:0;ev.push({e:'roll',raw});
 if(G.sixes===3){ev.push({e:'three'});endTurn(G,ev);return ev}
 if(raw===6)G.bonus=true;
 if(legal(G).length)G.phase='choose';else{ev.push({e:'nomove'});after(G,ev)}return ev}
const reset=t=>{t.p=-1;t.shield=t.fire=t.frozen=0;t.mult=1};
function kill(G,vs,vi,by,how,ev){const v=G.players[vs],from=v.tokens[vi].p;reset(v.tokens[vi]);v.deaths++;
 if(by!=null)G.players[by].kills++;ev.push({e:'kill',s:vs,i:vi,by,how,from})}
/* devolve false se o peão que chegou foi queimado */
function clash(G,s,i,ev){const t=G.players[s].tokens[i],c=cell(s,t.p);
 /* peão em chamas chega onde há um congelado: o fogo apaga e o gelo derrete, ninguém sai */
 if(t.fire){let f=null;G.players.forEach((p,k)=>p&&p.tokens.forEach((u,j)=>{if(!f&&u!==t&&u.frozen&&cell(k,u.p)===c)f=[k,j,u]}));
  if(f){t.fire=0;f[2].frozen=0;ev.push({e:'melt',s,i,v:[f[0],f[1]]});return true}}
 if(STAR.has(c))return true;
 const foes=[];G.players.forEach((p,k)=>p&&k!==s&&p.tokens.forEach((u,j)=>cell(k,u.p)===c&&foes.push([k,j,u])));
 const live=foes.filter(f=>!f[2].frozen);
 /* inimigo parado em chamas: queima quem chega sem proteção; contra escudo, os dois perdem o poder */
 if(!t.fire){const hot=live.find(f=>f[2].fire);
  if(hot){hot[2].fire=0;if(!t.shield){kill(G,s,i,hot[0],'fire',ev);return false}
   t.shield=0;ev.push({e:'block',s,i,vs:1});ev.push({e:'lose',w:'fire',s:hot[0],i:hot[1]});return true}}
 /* só UM peão sai por jogada, primeiro o mais avançado sem escudo; quem captura gasta um poder: primeiro o fogo, depois o escudo */
 const bare=live.filter(f=>!f[2].shield).sort((a,b)=>b[2].p-a[2].p)[0];
 if(bare){const burn=t.fire;kill(G,bare[0],bare[1],s,burn?'fire':'hit',ev);if(burn)t.fire=0;else if(t.shield){t.shield=0;ev.push({e:'block',s,i,spent:1})}G.bonus=true;return true}
 /* todos com escudo: escudo contra escudo ou contra fogo, os dois perdem; sem proteção, quem chega volta para casa */
 const sh=live[0];
 if(sh){sh[2].shield=0;ev.push({e:'block',s:sh[0],i:sh[1],vs:1});
  if(t.fire){t.fire=0;ev.push({e:'lose',w:'fire',s,i})}
  else if(t.shield){t.shield=0;ev.push({e:'block',s,i,vs:1})}
  else{kill(G,s,i,sh[0],'hit',ev);return false}
  return true}
 if(foes[0])ev.push({e:'iced',s:foes[0][0],i:foes[0][1]});
 return true}
function land(G,s,i,ev){const t=G.players[s].tokens[i];if(!clash(G,s,i,ev))return;
 const c=cell(s,t.p),w=G.powers[c];if(!w)return;
 /* já tem escudo ou já está em chamas: nada muda, e o poder continua na casa */
 if(w==='shield'&&t.shield||w==='fire'&&t.fire){ev.push({e:'same',w,s,i});return}
 const me=G.players[s];me.got=(me.got||0)+1;if(w==='ice'&&!t.fire&&!t.shield)me.stuck=(me.stuck||0)+1;
 delete G.powers[c];if(w==='super')return G.opt&&G.opt.xmas?snowball(G,s,i,c,ev):smash(G,s,i,c,ev);
 const back=()=>{const n=nextCell(G,c);G.powers[n]=w;ev.push({e:'respawn',w,c:n});G.used=(G.used||0)+1};
 ev.push({e:'power',w,s,i,c});
 if(w==='rocket'||w==='tramp'){const from=t.p;t.p=w==='rocket'?Math.min(LAST,from+ri(12,24)):star(from);if(t.p===from)t.p++; /* sempre anda pelo menos 1, mesmo entrando na reta final */
  ev.push({e:'fly',w,s,i,from,to:t.p});
  back();if(t.p<=LAST)land(G,s,i,ev)} /* caiu em outra casa: captura e poder de lá valem também */
 else{if(w==='tnt'){if(t.shield){t.shield=0;ev.push({e:'block',s,i})}else kill(G,s,i,null,'tnt',ev)}
  else if(w==='x2'||w==='x3')t.mult=+w[1];
  else if(w==='shield')t.shield=1;else if(w==='fire')t.fire=1;else if(w==='ice'){if(t.shield){t.shield=0;ev.push({e:'block',s,i,ice:1})}else if(t.fire){t.fire=0;ev.push({e:'melt',s,i})}else t.frozen=2}
  else if(w==='magic')G.phase='pick';
  back()}
 if(G.used>=SET.length)shuffle(G,ev)}
/* trampolim: sorteia uma das 3 próximas estrelas do caminho */
const STEPS=[8,13,21,26,34,39,47];
function star(p){const o=STEPS.filter(x=>x>p).slice(0,3);return o.length?o[ri(0,o.length-1)]:p}
/* Natal: a bola de neve rola de 12 a 26 casas e congela por uma rodada todo inimigo do caminho; o peão fica onde está */
function snowball(G,s,i,c,ev){const n=ri(12,26),hits=[];ev.push({e:'power',w:'super',s,i,c});
 for(let k=1;k<=n;k++){const x=(c+k)%52;G.players.forEach((q,o)=>q&&o!==s&&q.tokens.forEach((u,j)=>{if(cell(o,u.p)===x){if(u.shield){u.shield=0;hits.push({k,s:o,i:j,block:1});return}const melt=!!u.fire;if(melt)u.fire=0;else{u.frozen=Math.max(u.frozen,1);q.stuck=(q.stuck||0)+1}hits.push({k,s:o,i:j,melt})}}))}
 ev.push({e:'ball',s,i,c,n,hits})}
/* super força: atropela todo inimigo do caminho, sem exceção; só aparece uma vez por partida */
function smash(G,s,i,c,ev){const t=G.players[s].tokens[i],from=t.p,to=Math.min(GOAL,from+ri(12,26)),hits=[];
 ev.push({e:'power',w:'super',s,i,c});
 for(let p=from+1;p<=Math.min(to,LAST);p++){const x=cell(s,p);G.players.forEach((q,k)=>q&&k!==s&&q.tokens.forEach((u,j)=>{if(cell(k,u.p)===x){hits.push({p,s:k,i:j});reset(u);q.deaths++;G.players[s].kills++}}))}
 t.p=to;if(hits.length)G.bonus=true;ev.push({e:'smash',s,i,from,to,hits});if(to===GOAL)arrive(G,s,i,ev);else if(to>LAST);else land(G,s,i,ev)}
/* a cada 12 poderes usados, todos trocam de casa */
function shuffle(G,ev){G.used=0;const old=Object.keys(G.powers),ws=Object.values(G.powers),nw={};
 for(const w of ws){const c=freeCell(G);nw[c]=w;G.powers[c]=w}
 for(const c of old)delete G.powers[c];ev.push({e:'shuffle',powers:{...nw}})}
function arrive(G,s,i,ev){const p=G.players[s],t=p.tokens[i];t.shield=t.fire=0;G.bonus=true;ev.push({e:'goal',s,i});
  if(p.tokens.every(x=>x.p===GOAL)){G.ranks.push(s);p.rank=G.ranks.length;ev.push({e:'rank',s,n:p.rank});
   G.players.map((q,k)=>q&&!q.rank?k:-1).filter(k=>k>=0).sort((a,b)=>better(G.players[a],G.players[b])).forEach(k=>{G.ranks.push(k);G.players[k].rank=G.ranks.length});G.phase='over'}}
/* desempate do 2º lugar em diante: mais espadas, menos caveiras, menos vezes congelado, mais poderes; empate total: quem andou mais */
const walked=p=>p.tokens.reduce((n,t)=>n+t.p,0);
function better(a,b){return b.kills-a.kills||a.deaths-b.deaths||(a.stuck||0)-(b.stuck||0)||(b.got||0)-(a.got||0)||walked(b)-walked(a)}
function move(G,i){const s=G.turn,p=cur(G),t=p.tokens[i],ev=[],from=t.p;
 if(!legal(G).includes(i))throw Error('jogada inválida');
 G.phase='moving';const d=from<0?0:dist(t,G.raw),mult=from<0?1:d/G.raw;t.p=from<0?0:from+d;t.mult=1;p.out=true;ev.push({e:'step',s,i,from,to:t.p,mult,raw:G.raw});
 if(t.p===GOAL)arrive(G,s,i,ev);
 else if(t.p<=LAST)land(G,s,i,ev);
 return G.phase==='pick'?ev:after(G,ev)}
function pick(G,n){G.raw=G.val=n;G.phase='choose';return[{e:'picked',n}]}
/* ----- bot ----- */
function danger(G,s,p){const c=cell(s,p);if(c<0||STAR.has(c))return 0;let d=0;
 G.players.forEach((q,k)=>q&&k!==s&&!q.rank&&q.tokens.forEach(u=>{if(u.p<0||u.p>LAST||u.frozen)return;const g=(c-cell(k,u.p)+52)%52;if(g>0&&g<=6&&u.p+g<=LAST)d++}));return d}
function score(G,i,n){const s=G.turn,t=cur(G).tokens[i],to=t.p<0?0:t.p+dist(t,n);let v=to*.15;
 if(t.p<0)return 48;if(to===GOAL)return 75;if(to>LAST)return t.p<=LAST?34+danger(G,s,t.p)*8:4+to*.1;
 const c=cell(s,to);if(STAR.has(c))v+=18;else{
  let burnt=false;G.players.forEach((q,k)=>q&&k!==s&&q.tokens.forEach(u=>{if(cell(k,u.p)!==c)return;
   if(u.frozen)return;if(u.fire&&!t.fire){if(!t.shield)burnt=true;else v-=5}else if(u.shield){if(t.fire||t.shield)v-=4;else burnt=true}else v+=55+u.p*.8-(t.shield&&!t.fire?6:0)}));
  if(burnt)return-60-t.p;
  v+={tnt:t.shield?-6:-50-t.p,rocket:30,tramp:24,fire:t.fire?0:14,shield:t.shield?0:18,ice:t.shield?-4:t.fire?-1:-9,x2:12,x3:15,magic:26,super:95}[G.powers[c]]||0;
  if(!t.shield)v-=danger(G,s,to)*(6+to*.35)}
 if(!t.shield)v+=danger(G,s,t.p)*(6+t.p*.35);if(STAR.has(cell(s,t.p)))v-=7;return v}
function best(G,easy){const l=legal(G);if(easy&&rnd()<.55)return l[ri(0,l.length-1)];
 return l.reduce((a,b)=>score(G,b,G.val)>score(G,a,G.val)?b:a)}
function bestPick(G,easy){if(easy)return ri(1,5);let b=1,bv=-1e9;
 for(let n=1;n<7;n++)for(const i of legal(G,n)){const v=score(G,i,n);if(v>bv){bv=v;b=n}}
 return b}
return{dist,TRACK,STAR,LAST,GOAL,SET,cell,create,first,enter,legal,roll,move,pick,best,bestPick,cur,seed:f=>rnd=f}})();
if(typeof module!=='undefined')module.exports=E;
