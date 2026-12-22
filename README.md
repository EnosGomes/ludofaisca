# Ludo Faísca

Ludo em português com modo clássico, modo poderes, modo Natal, controles USB/Bluetooth e **modo online**.

## Pastas

| Pasta / arquivo | O que é |
|---|---|
| `index.html` | O jogo inteiro. É o que o GitHub Pages publica. |
| `server/` | Servidor do modo online (Node.js + WebSocket). Usa as regras do próprio `index.html`. |
| `render.yaml` | Configuração para o Render criar o servidor sozinho. |
| `tv/` | App da Android TV (veja `tv/README.md`). A pasta `tv/assinatura/` nunca vai para o GitHub. |

## Colocar o modo online no ar

1. Envie esta pasta para o GitHub (`git add . && git commit -m "Modo online" && git push`).
2. No GitHub, em **Settings > Pages**, publique a branch `main`, pasta `/ (root)`. O jogo fica em `https://enosgomes.github.io/<nome-do-repositório>/`.
3. Crie uma conta gratuita em https://render.com e entre com o GitHub.
4. No Render, clique em **New > Blueprint**, escolha este repositório e confirme. Ele lê o `render.yaml` e cria o serviço `ludo-faisca`.
5. Quando terminar, o Render mostra um endereço terminado em `onrender.com`. Se for diferente de `https://ludo-faisca.onrender.com`, troque o endereço na linha `const SERVER=` do `index.html` (procure por `ludo-faisca.onrender.com`).

O próprio endereço do Render também abre o jogo, já ligado ao servidor.

### Plano gratuito do Render

O servidor dorme depois de 15 minutos sem ninguém e leva cerca de 1 minuto para acordar. O jogo mostra “Acordando o servidor…” enquanto isso. As salas ficam só na memória: se o servidor reiniciar, as partidas em andamento acabam.

### Endereços aceitos

O servidor só aceita conexões do GitHub Pages (`https://enosgomes.github.io`), do app da TV e do próprio endereço do Render. Para liberar outro site, mude `ALLOWED_ORIGINS` no painel do Render (vários endereços separados por vírgula).

## Testar o servidor no computador

```bash
cd server
npm install
LUDO_TEST=1 node test/sim.js    # 40 conferências: partidas inteiras, senha, quedas, limites
PORT=8080 node server.js        # servidor local
```

Com o servidor local rodando, abra `index.html?server=http://localhost:8080` no navegador.

## Regras do modo online

- Sala com código de 5 caracteres, senha opcional de 3 a 12 caracteres (o servidor guarda só o hash), 5 erros de senha seguidos dão 1 minuto de espera.
- Até 4 pessoas por sala, uma por aparelho. O dono completa as cores vazias com bots.
- Quem cai tem 5 minutos para voltar à mesma cor. Na vez dela, o servidor espera 15 segundos e depois um bot joga.
- Sair da sala no meio da partida passa a cor para um bot. Dá para entrar numa partida em andamento no lugar de um bot.
- Limites: 50 salas, 20 mensagens por segundo e 2 KB por mensagem por aparelho.
