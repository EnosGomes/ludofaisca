"""Gera assets/index.html (versão TV) a partir do jogo. Uso: python3 preparar.py ludo-faisca.html"""
import sys,os
here=os.path.dirname(os.path.abspath(__file__)); s=open(sys.argv[1],encoding='utf-8').read()
def r(a,b):
    global s
    assert s.count(a)==1,('trecho não encontrado',s.count(a),a[:80]); s=s.replace(a,b)
aviso="""<script>if((/Chrome\\/(\\d+)/.exec(navigator.userAgent)||[0,99])[1]<79)addEventListener('DOMContentLoaded',()=>{document.body.innerHTML='<h1 style="padding:12vmin;font-size:7vmin">Atualize o app "Android System WebView" na Play Store da TV para jogar.</h1>'});</script>"""
r('<script id="engine">',aviso+'\n<script>\n'+open(os.path.join(here,'ponte.js'),encoding='utf-8').read()+'</script>\n<script id="engine">')
# tela cheia não faz sentido no app
r('[hidden]{display:none!important}','[hidden]{display:none!important}\n.app #bFull,.app #oFull{display:none}')
# o leitor de QR Code já vem dentro do jogo; só acrescenta se faltar
if 'var qrcode' not in s:
    qr=open(os.path.join(here,'qrcode.js'),encoding='utf-8').read()
    r('<script id="engine">','<script>\n'+qr+'\n</script>\n<script id="engine">')
os.makedirs(os.path.join(here,'assets'),exist_ok=True); open(os.path.join(here,'assets/index.html'),'w',encoding='utf-8').write(s); print('assets/index.html pronto')
