/* Ponte entre o app Android e o jogo: controles, controle remoto e vibração */
window.MUSIC_DIR='musica/';
window.__tv=(()=>{const P=new Array(12).fill(null);
 const make=(i,k)=>({index:i,id:k==='phone'||i>7?'Celular '+(i-7):'Controle '+(i+1),connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0})),_up:{},_seen:{},
  vibrationActuator:{playEffect(t,o){AndroidTV.rumble(i,Math.round(o&&o.duration||150));return Promise.resolve()}}});
 const set=(b,v)=>{b.pressed=!!v;b.value=v?1:0};
 const get=()=>{for(const g of P)if(g)g.buttons.forEach((b,k)=>{if(!b.pressed)return;
   /* um toque rápido só é solto depois que o jogo teve chance de ler */
   if(g._up[k]&&g._seen[k]>=2){set(b,0);g._up[k]=0}else g._seen[k]=(g._seen[k]||0)+1});return P};
 Object.defineProperty(navigator,'getGamepads',{value:get,configurable:true});
 document.documentElement.classList.add('app');
 return{on(i,k){if(!P[i])P[i]=make(i,k)},off(i){P[i]=null},
  btn(i,k,v){const g=P[i]||(P[i]=make(i));if(v){g._up[k]=0;g._seen[k]=0;set(g.buttons[k],1)}else g._up[k]=1},
  stick(i,x,y){const g=P[i]||(P[i]=make(i));g.axes[0]=x;g.axes[1]=y},
  key(k,rep){(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true,repeat:rep}))}}})();
