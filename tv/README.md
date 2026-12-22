# Ludo Faísca para Android TV

App que roda o jogo inteiro offline, com até 4 controles USB/Bluetooth ou o controle remoto da TV.

- `assets/index.html`: o jogo, já preparado para a TV
- `src/`: tela cheia, leitura dos controles, vibração
- `ponte.js`: liga o app ao jogo
- `preparar.py`: gera `assets/index.html` a partir do `ludo-faisca.html`
- `montar.sh`: compila e assina o APK (as ferramentas necessárias estão no topo do arquivo)

## Atualizar
1. `python3 preparar.py /caminho/ludo-faisca.html`
2. Aumente `versionCode` em `AndroidManifest.xml`
3. `./montar.sh`

A pasta `assinatura/` guarda a chave do app. Sem ela, uma versão nova não instala por cima da antiga.
Faça uma cópia segura e **não publique no GitHub** (o `.gitignore` já a deixa de fora).
