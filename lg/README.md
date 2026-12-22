# App da TV LG (webOS)

Funciona em TVs LG com webOS 6.0 ou mais novo (2021 em diante).

Montar o pacote (precisa do Node.js):

```bash
npm install -g @webos-tools/cli
mkdir -p app/musica && cp ../index.html app/ && cp ../tv/assets/musica/*.ogg app/musica/ && cp appinfo.json icon.png largeIcon.png app/
# no app/index.html, antes de <script id="engine">, acrescente: <script>window.MUSIC_DIR='musica/';</script>
ares-package app
```
