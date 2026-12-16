# Sistema de interface

Este documento fecha o sistema de design do dyarium: o que cada peça é, como ela
se comporta, o que muda entre web e app e o que uma tela migrada precisa manter.
Ele fica ao lado de `docs/design/tokens.json` e `docs/design/icons.json`, que
continuam sendo a fonte da verdade dos valores e dos desenhos.

Ordem de leitura: tokens (valores) → sistema (peças) → ficha da tela → protótipo.

## Fonte da verdade

| Arquivo | Guarda |
|---|---|
| `docs/design/tokens.json` | cor, tipo, espaço, raio, foco, controle, densidade, leitura, camadas, movimento, onda, estado |
| `docs/design/icons.json` | o desenho de cada ícone, um caminho por nome |
| `docs/design/index.html` | a galeria gerada, contrato visual das peças |
| `web/src/ui/tokens.css` | variáveis `--dy-*` do dashboard |
| `web/src/ui/iconGlyphs.ts` | caminhos dos ícones no web |
| `mobile/src/theme/design.ts` | os mesmos valores tipados para o cliente legado (`mobile/`) |

O cliente Android entregue no aparelho é `shell/` (Capacitor): um WebView que
carrega o dashboard, então no telefone valem `web/src/ui/tokens.css` e a
densidade que `web/src/ui/mobile.css` reescreve. `mobile/` (Expo) é o cliente
legado, ainda no caminho até a paridade.

Nada disso se edita à mão: `make tokens` grava, `make test-tokens` falha quando
qualquer arquivo gerado ficou para trás. A galeria abre em
`docs/design/index.html`.

## Princípios

1. Cor só significa estado. Nenhuma cor decorativa, nenhuma cor de marca em
   título.
2. Estado aparece por forma antes de cor: disco cheio é feito, anel vazio é não
   feito, anel com traço é ficou de fora.
3. Separação por hairline de 1px e degrau tonal. Sem sombra difusa, sem
   gradiente, sem brilho.
4. Texto visível só para nome de nota, rótulo de uma a três palavras, número e
   erro acionável. Explicação mora atrás de um toque.
5. **Paridade obrigatória**: a tela migrada mostra tudo que a tela atual mostra.
   Data, hora, pausa, filtros, menus e atalhos continuam; só a forma muda.
6. Nenhum emoji em código, interface, log ou documentação.

## Tipografia

Schibsted Grotesk em tudo, exceto leitura longa.

| Papel | Tamanho / peso | Onde |
|---|---|---|
| saudação | 48 / 600, entrelinha 1.05 | só no início do web |
| display | 22 / 600 | título de tela, título de livro |
| título | 18 / 600 | nome de nota aberta, cabeçalho de seção |
| corpo | 14 / 500 | texto de nota, rótulo de lista |
| rótulo | 10.5 / 500, caixa alta, 0.1em | cabeçalho de coluna, chip, botão |
| mono | 12 / 500, tabular | data, hora, duração, contagem |
| leitura | 16 / 400 serifada, entrelinha 1.5, medida 44ch | corpo de livro e leitura longa |

Peso 700 não existe. Só a saudação (48) e o relógio (40) passam de 21, e a
saudação nunca aparece no telefone: o telefone abre em Recentes.

## Cor e estado

Três paletas: claro, escuro e preto (amoled, superfície `#000`). Além dos papéis, cada paleta declara
`overlay` para o véu de folha e diálogo e `on-primary` para o texto sobre a
primária. No escuro e no amoled a primária é a menta `#7fd3a8` sobre
`primary-soft` `#14251d`, com texto `#07120c`; no claro é um verde profundo
(ajuste de luminosidade do mesmo matiz) que passa 4.5 sobre `surface`,
`surface-alt` e `primary-soft`. Sucesso, aviso e perigo continuam semânticos.

Estados de uma peça: padrão, hover (web), pressionado, foco, desabilitado,
selecionado. Desabilitado usa `state.disabled` de opacidade e texto apagado.
Selecionado usa degrau tonal e barra de 2px de primária na borda de ataque.

Estados de uma nota (domínio): rascunho, gravando, interrompida, pronta, na fila,
enviando, enviada, falhou. A marca de forma continua valendo; o rótulo é curto.

## Forma e densidade

- Raio 8 em controle, 10 em superfície e cartão. Toda peça tem hairline de 1px.
- Chip de tag e de estado é a exceção circular da casa: raio 999 e altura
  18–20. Também são circulares, por função, o disco de gravação e o FAB.
- A elevação vem de degrau tonal (`surface` → `surface-alt` → `surface-raised`),
  nunca de sombra difusa.
- Foco é contorno de 1px com offset de 2px.
- Grade de espaço 2/4/6/8/12/16/24/32.
- Web no desktop trabalha com linha densa de 28 e alvo de ponteiro de 28; a linha
  da lista é 44, com nome 14/600, prévia 13 e data mono 12.
- No telefone a densidade é outra: linha da lista 56, densa 42, chip 30 e leitura
  17, escritos em `web/src/ui/mobile.css`. Esses valores são a densidade do
  telefone, não do desktop.
- O cliente legado (`mobile/`) trabalha com linha de toque de 44; o desenho do
  ícone continua 14 ou 16.

Medidas de layout (px, salvo indicação): página 420, medida 58ch, gutter 28,
sidebar 304, barra do app 46, barra de edição 40, painel 340, aba 28 (44 no
telefone), página dupla de livro 520, telefone 324. O trilho de 34 é permanente
no desktop; em 900 px ou menos ele sai de cena e a sidebar vira gaveta.

## Camadas, movimento e aviso

| Camada | Valor | Quem fica |
|---|---|---|
| conteúdo | 0 | editor, lista, telas |
| trilho | 1 | navegação de ícones |
| barra | 2 | barra de ferramentas e abas |
| folha | 40 | folha inferior e menu ancorado no telefone |
| diálogo | 50 | diálogo modal |
| aviso | 60 | toast e aviso de fila |
| dica | 70 | tooltip |

Movimento só para estado: 120ms no curto, 200ms no painel e no base e 280ms na
troca de tela, curva
`cubic-bezier(0.2, 0, 0, 1)`. Hover sobe um degrau tonal, clareia a borda e o
item acende; o clique encolhe para 0.97; cartões e botões sobem 1px. A ficha
desliza e some dentro do espaço reservado, o medidor de compreensão cresce até o
valor e a marca de salvo pulsa devagar. As linhas da lista entram escalonadas na
montagem. Tudo respeita `prefers-reduced-motion`. Nada decorativo, nada que
atrase a leitura. Aviso fica 6s na tela e nunca cobre ação.

## Navegação

No telefone, abrir uma tela empurra a atual para a esquerda e a nova entra da
direita; voltar faz o caminho inverso, como no WhatsApp. A View Transitions API
anima só o corpo da tela (`.workspace-stack`); barra superior, abas e dock ficam
parados. A troca é de 280 ms com paralaxe de 30% na tela que sai, curva
`cubic-bezier(0.22, 0.61, 0.36, 1)`; sem a API, entra um deslocamento curto de
12% com fade, e com `prefers-reduced-motion` a tela troca direto. No desktop não
há deslize: a troca é um fade curto, porque empurrar a página de lado numa
janela larga parece defeito. O helper é `web/src/ui/navigate.ts`
e a direção vem do gesto: abrir nota, capítulo ou visão é `forward`; recentes,
caderno, tag e voltar é `back`. As abas do rodapé usam `forward` ao entrar numa
visão (a nova tela vem da direita) e `back` ao voltar para Recentes; a troca de
aba de nota também é `forward`, e fechar a aba ativa é `back`.

## Onda

Uma barra fina por amostra visível: largura 1.5, vão 1, altura mínima 2, altura
padrão 44. A parte tocada usa primária e opacidade cheia; o resto do áudio usa
texto com opacidade 0.26. Parado, a onda vira a linha do sistema. Sem bloco
decorativo: a forma do áudio tem que ser legível.

## Ícones

Um desenho por nome, em `docs/design/icons.json`, viewBox 14, traço 1.5, canto
quadrado. O web desenha o caminho gerado; o cliente legado mapeia o mesmo nome
para o Ionicons mais próximo (`mobile/src/ui/icons.tsx`). Nome novo entra no JSON
primeiro e depois nos dois clientes.

Conjunto atual: menu, plus, back, forward, search, mic, panel, theme, more, tree,
book, grid, sync, close, chevron, check, pin, tag, alert, cloud, cloud-off,
server, sort, chart, image, link, doc, clock, bell, calendar, network, trash,
play, pause, stop, gear.

Regras da barra: a única ação preenchida da região é a primária (Nova nota); a
busca é campo permanente na sidebar; a aba ativa usa `primary-soft` e texto
primário; painel aberto sai de fantasma para contorno mais claro.

## Marca

Os arquivos ficam em `docs/design/logo/`: `mark.svg` (32×32), `lockup.svg` e
`lockup-dev.svg`, todos em `currentColor`. Geometria da marca: capa de 21×24 com
raio 2 em (5,5 / 4), lombada de 1,5 em x 10,5, fio saindo do pé da capa em 8,2 e
o D da Schibsted Grotesk SemiBold como caminho (maiúscula de 11,7, centro em
18,8 / 15,7, base em 21,6). A letra é caminho, não texto: a marca não depende da
fonte instalada.

O fio tem 3 de comprimento: abaixo de 24 px ele some. Ícone mínimo é 24 px.
Abaixo disso vai o desenho de aba (`web/public/favicon.svg` e `favicon-dev.svg`):
sem fio, traço 3 e o D maior, porque 1,5 em 16 px vira cinza lavado.

Build de desenvolvimento assina `dyarium - dev` na cor `dev` da paleta
(`#b3642e` no claro, `#e0a273` no escuro e no amoled), no web e no nome instalado
do app. Produção não usa a cor `dev` para nada.

## Peças

Cada peça abaixo tem anatomia, estados e o que muda entre web e app. A galeria
mostra o desenho; esta seção diz o comportamento.

### Botão (`Button`)

Rótulo visível em caixa alta, altura 20/26/30, raio 6. Variantes primária,
secundária e fantasma. Primária é a única preenchida da região e escreve em
`on-primary`; a secundária é hairline. Nunca duas primárias na mesma linha de
ação. Hover clareia a borda e sobe 1px; clique encolhe para 0.97. No cliente
legado, alvo 44 com desenho de 30. Nenhum ícone solto sem `title` e `aria-label`;
na barra de edição, Imagem, Link, Áudio, Markdown e Propriedades levam rótulo
visível.

### Campo (`Field`)

Rótulo de 10 acima, controle de 26, fundo `surface-alt`, hairline. Foco com
contorno de 1px. Busca do web não ocupa a barra: abre sobre a lista.

### Medidor (`Meter`)

Trilho de 2, preenchimento de 2, valor em mono. Nunca mais grosso que 2: o
medidor acompanha texto, não compete com ele.

### Marca de estado (`StateMark`)

Disco cheio, anel vazio, anel com traço. Tamanho 8, traço 1.5. A cor só reforça;
a forma resolve sozinha para quem não distingue verde de vermelho.

### Linha

Web: 44 de altura (56 no telefone), nome 14/600, prévia 13 e data em mono 12, com
o menu da nota (`⋯`) sempre visível, nunca escondido atrás do hover. A lista
monta 40 linhas por vez e carrega mais ao rolar; o acervo inteiro nunca vira DOM
de uma vez. Cliente
legado, home: cartão de raio 7, sem marca à esquerda; título 13/600, data 9 mono
no canto superior direito, primeira linha 12, meta 9 mono e a tag micro no canto
inferior direito. Card de 8 de respiro, 6 entre cartões. Cliente legado, demais
listas: 44 de altura, duas linhas (nome e meta em mono), marca à esquerda e um
dado à direita. Selecionada ganha degrau tonal e barra de 2px de primária na
borda de ataque.

### Superfície

Três degraus: `surface` (papel), `surface-alt` (chrome, lista e cartão) e
`surface-raised` (peça elevada, item selecionado, folha). Toda separação é
hairline; não existe sombra. Os blocos da ficha (Análise, Organização, Detalhes e
Histórico) são cartões `surface-alt` com borda de 1px, raio 7 e 8 de respiro.

### Folha (`Sheet`)

Abaixo de 900 px (o layout compacto) todo menu ancorado vira folha inferior. No desktop nada muda: o
popover continua preso ao gatilho.

- Casca única em `web/src/ui/Sheet.tsx`; o painel mantém as classes do popover
  original (`notifications-popover`, `context-menu`, `notebook-menu`,
  `transcript-menu`, …), então o desenho das linhas não é reescrito.
- Largura cheia, raio só em cima (7), puxador 26×2, véu `overlay`, `padding`
  inferior com `env(safe-area-inset-bottom)`, rolagem interna com
  `overscroll-behavior: contain` e scroll do body travado enquanto abre.
- Foco entra no primeiro controle e volta ao gatilho ao fechar; Escape e toque no
  véu fecham. Lista de sugestões usa `initialFocus="none"` para o cursor ficar no
  campo.
- Entrada sobe de baixo (`sheet-in`, 200 ms) e a saída desce antes do desmonte
  (`useDeferredUnmount`, 160 ms). Com `prefers-reduced-motion` não há animação.
- A folha é o único lugar onde a linha cresce para 44 de toque sem mudar o texto:
  rótulo de uma a três palavras, sem parágrafo explicativo.
- Exceção conhecida: os menus da BlockNote (`.bn-*-menu`) fazem parte do DOM da
  biblioteca e continuam ancorados no editor. Não são folhas; mexer neles exige
  CSS próprio da biblioteca e fica fora desta camada.

### Chip

20 de altura no web e 18 no cartão da ficha (30 no telefone), raio 999, rótulo
curto com contorno. Ativo usa `primary-soft` e texto primário. Chip de status usa
a cor do estado no contorno, nunca preenchimento. Os filtros da lista (Arquivadas,
Tags, Recentes) e o sentimento da análise são chips circulares. A tag da home é
micro: 10 de altura, rótulo 6,5, ponto 2, no canto do cartão; ela também é o
filtro da lista.

### Segmentado e abas

Segmentado escolhe janela (dia/semana/mês) e vive junto do título. Abas são notas
abertas: só nota aberta vira aba, a ativa leva 2px de primária no topo. No
telefone a navegação principal são as abas do rodapé — Recentes, Mapa, Agenda,
Números e Mais —, trocadas com `forward`/`back`; com uma nota aberta elas saem de
cena e ficam as abas da nota, com fechar.

### Barra do app

44 de altura no topo da área de trabalho (56 no telefone). À esquerda ficam o
botão da sidebar e as abas de texto **Notas, Mapa, Estatísticas e Calendário**; a
ativa usa `primary-soft` e texto primário, raio 6. À direita ficam só **Drive**
(com o ponto de estado), **Importar** (menu com servidor e Notion) e
**Configurações**. Abaixo de 1180 px a navegação cede lugar à barra mobile e à
gaveta, que levam as mesmas ações no pé. Com uma nota aberta, a barra de edição de
38 (56 no telefone) traz o estado de salvamento e as ações do editor, com rótulo
visível. Ações destrutivas nunca ficam na barra.

### Folha e diálogo

Folha sobe do rodapé com puxador de 26x2 e itens de 44; é o padrão do app para
menu e escolha. Diálogo é central e só no web, para confirmação com campo.
Ambos usam véu `overlay` e ficam acima da barra.

### Menu ancorado

Lista curta (26/44 por item), separador hairline antes da ação destrutiva, que é
a única em `danger`.

### Aviso

Faixa no topo (fila, offline) e toast curto no rodapé. Duas linhas no máximo,
número na frente, nome da nota atrás. Aviso nunca pede confirmação.

### Vazio

Uma forma, um rótulo curto e uma ação. Sem parágrafo explicando o óbvio.

### Onda e transporte

Ver "Onda". Transporte: tocar/pausar, tempo atual em mono, trilho arrastável,
duração, velocidade. Alvos de 26 (web) e 44 (app).

### Tabela (web)

Cabeçalho em rótulo de 10, colunas fixas, linha de 26, coluna de data em mono,
coluna ordenada em texto cheio com seta. No app a tabela vira linha de 44 com a
meta embaixo: não existe tabela com rolagem lateral no telefone.

### Árvore

Uma linha vertical por nível e um cotovelo por filho. Célula de 14, trilho 6,
guia 1. O nó selecionado leva barra de 2px. Contagem à direita em mono.

### Gráfico de dias

Colunas por dia com eixo de data real, sem esticar: um dia sem nota aparece como
coluna zero. Altura 84, base 64, coluna entre 5 e 16.

### Livro e página

Capa, números em mono e capítulos agrupados por parte. No web, capítulo em página
dupla serifada com cabeço, número nas bordas e medida de 44 caracteres. No app,
folha única do tamanho do livro, com numeração. Importar EPUB entra no menu
Importar e cria um livro de leitura com um capítulo por item do spine; exportar
fica na página do livro.

### Leitor de EPUB

Um livro importado abre direto no leitor: não tem ficha, abas nem tela inicial.
O texto é a superfície. A página é A4 em espelho, com uma ou duas páginas lado a
lado conforme a largura; a folha única centraliza e a dupla mostra a dobra.

O sumário fica à esquerda, recolhível, com capítulos, marcadores e citações. O
painel direito mostra a ficha do livro e os ajustes de leitura: tamanho da letra
(zoom no corpo, não na folha), entrelinha e modo de uma ou duas páginas. A
virada acontece pelas laterais de fora das folhas, pelo pager do pé e pelas
setas do teclado. A seleção de texto marca citação e guarda o trecho neste
navegador, como os marcadores.

```
tela:        leitor de EPUB (web)
mostra:      voltar para a estante, progresso, livro e autor, capítulo atual,
             folha A4 em espelho, sumário à esquerda, painel direito, pager,
             zoom no tamanho da letra, marcar citação na seleção
estados:     carregando, sem texto, uma página, duas páginas, sumário recolhido,
             painel aberto, citação salva
não muda:    a folha continua A4; o zoom repagina o texto
```

### Saudação (início do web)

Só o web tem início; o telefone abre em Recentes. Bloco ancorado à esquerda,
coluna de 600: saudação pela hora do aparelho (05–11 bom dia, 12–17 boa tarde,
18–04 boa noite), a data em mono e até quatro números rotulados (notas, palavras,
sequência, assunto), cada um com rótulo em caixa alta e valor. Nenhuma frase
explica o que o usuário já vê. Ações: nova nota (primária) e análise.

As opções de importação não ficam no vazio: o importador do Notion e o de
servidor vivem no menu **Importar** da barra do app, e a nuvem dessa barra abre
o cofre, com números e backup. O `+` cria a nota vazia direto, sem escolher
entre texto, áudio ou importação.

## Paridade

Antes de prototipar qualquer tela, extraia do código atual a lista do que ela
mostra: controles, dados, estados, menus, atalhos e mensagens. O protótipo só é
aprovado quando a lista inteira está presente. Depois de migrar, a mesma lista
vira o roteiro do teste.

Modelo da ficha:

```
tela:        record (app)
mostra:      fechar, rótulo nova gravação/gravando na nota, hora atual grande,
             data, onda ao vivo, relógio decorrido, dica de estado, erro,
             pausar/retomar, parar, dica "pausar · parar"
estados:     parado, preparando, gravando, pausado, finalizando, erro
não muda:    tudo acima continua na tela
```

Fichas já levantadas:

```
tela:        home do app (index)
mostra:      caderno atual e troca, ordenar no cabeçalho, estado de sync,
             atividade com ponto, calendário, mapa, busca (campo que abre),
             opções, perfil, cartões sem marca à esquerda com título, data,
             primeira linha, meta e tags micro no canto, tags como filtro,
             pílula de captura com áudio e texto, folhas de caderno,
             atividade, ordem e ações da nota, gesto de arquivar/apagar,
             alerta de interrupção, faixas de Drive expirado e atualização
estados:     pronto, carregando (esqueleto), vazio, sem resultado, offline,
             busca ativa, tag selecionada
não muda:    toque longo abre ações; áudio cria rascunho e abre a gravação;
             texto cria a nota já no modo texto; livros e projetos continuam
             na mesma lista
```

```
tela:        início do web (sem nota aberta)
mostra:      saudação pela hora, data em mono, até quatro números rotulados,
             nova nota (primária) e análise
estados:     com notas, caderno vazio, primeira vez
```

```
tela:        barra do web
mostra:      menu da sidebar, abas de texto Notas/Mapa/Estatísticas/Calendário,
             Drive com estado, Importar (servidor e Notion), Configurações,
             abas de notas abertas com fechar
estados:     tela ativa, painel aberto, busca aberta, nota ativa, sem nota aberta
```

```
tela:        ficha da nota (web)
mostra:      fechar, propriedades, meta, cartões Análise (sentimento, resumo,
             medidor de compreensão, Analisar de novo e Mapa), Organização
             (caderno, autor, tags), Detalhes recolhidos e Histórico
estados:     sem análise, analisando, com análise, fechando, estreito (gaveta)
não muda:    abrir e fechar não move o texto, a barra de edição nem os botões
```

```
tela:        propriedades da nota (app)
mostra:      voltar e fechar, compartilhar, data em mono com palavras e minutos,
             cartões Análise (origem, resumo, sentimento, medidor de
             compreensão, temas e pessoas, Mapa, Analisar de novo, ver análise
             completa), Organização (caderno, autor, tags), Letra (fonte,
             tamanho, peso e amostra do texto real), Detalhes (gravada, criada, origem, palavras,
             caracteres, tamanho, status) e Histórico
             (criada em, última adição e uma linha por edição com hora,
             contagem +N/−N e o diff de palavras adicionadas e removidas)
estados:     sem análise, analisando, com análise, sem alterações, carregando
             revisões, histórico curto e ver tudo, offline sem revisões
não muda:    o ... do cabeçalho abre a ficha direto, como a barra de edição do
             web; a análise e os ajustes de letra vivem nela, sem botão próprio
             no cabeçalho; a ficha não altera o texto; a mesma ficha e o mesmo
             histórico valem no web e no app, com o diff lido das revisões do
             servidor
```

```
tela:        lista de notas (web)
mostra:      busca permanente, filtros Arquivadas/Tags/Recentes, selecionar,
             linhas de 44 com nome, prévia, data e menu da nota sempre visível,
             barra de seleção (abrir, arquivar, apagar, limpar)
estados:     carregando, vazio, arquivadas, busca ativa, seleção
```

```
tela:        workspace (web, em migração)
mostra:      árvore única com Recentes, Cadernos (duas notas recentes), Livros,
             Projetos, Tags e Visões; página do caderno com título editável,
             propriedades, busca, filtro de arquivadas e tags, ordenação,
             Nova nota e as visões Lista, Tabela, Quadro e Calendário; menu da
             página com renomear, mover, duplicar, converter, arquivar e apagar;
             seleção múltipla; paleta ⌘K
estados:     carregando, vazio, busca ativa, arquivadas, seleção, criando,
             convertendo, sem rede
não muda:    editor e ficha da nota, abas, autosave, áudio, análise, livro,
             projetos e cofre
```

Decisões do workspace:

- Lista é a visão padrão; cada caderno guarda a última visão no navegador
  (preferência local, não sincronizada).
- A árvore mostra as duas notas mais recentes de cada caderno; livros e
  projetos ficam fechados; a contagem fica à direita.
- Recentes é uma visão inteligente (todas as notas por edição); "Todas as
  notas" deixa de ser um modo permanente.
- Criar é um único "Novo" com Nota, Caderno, Livro e Projeto; a nota nasce no
  caderno aberto.
- Renomear, mover e converter acontecem na página; o caso comum não abre
  diálogo, e converter preserva o texto.
- No estreito a árvore vira gaveta e a ficha vira sobreposição; as mesmas
  ações continuam no pé.
- Mapa, Estatísticas, Calendário e Lixeira continuam como entradas da árvore.
- EPUB importado vira um livro de leitura (`kind=book`, subtítulo "EPUB"), com um
  capítulo por item do spine. O texto entra como prosa, nunca como HTML. A
  estante Epubs lista esses livros; a importação recusa zip fora dos limites.
- Minimizar a árvore é pelo ícone de painel ao lado de "dyarium": no desktop ela
  vira um trilho de 34 e o mesmo ícone expande. A barra do topo não leva
  hambúrguer; no telefone a gaveta continua abrindo pela barra do app.


Cada lote de migração abre com a ficha da tela e fecha com a tela vista no
emulador `hp240-debian`.

## Migração em lotes

1. Fundação: tokens v2, galeria, ícones, primitivas nos dois clientes.
2. App, notas: home, nota, gravação, transcrição.
3. App, superfícies: projetos, calendário, mapa, livro, cofre, ajustes,
   importação, primeiro uso.
4. Web, notas: barra, início, lista, editor, livro, projetos.
5. Web, resto e limpeza: ajustes, diálogos, insights, primeiro uso; apaga
   `web/src/App.css` e `mobile/src/theme/tokens.ts`.

Regra de drenagem: a tela migrada passa a usar as primitivas e sai do CSS antigo
no mesmo commit. Nenhuma tela nova nasce fora do sistema.

## O que a interface não faz

- Não escreve parágrafo explicando o que o usuário já vê.
- Não usa emoji.
- Não usa sombra, gradiente, pílula ou ícone preenchido fora de gravar.
- Não cria estado novo sem forma própria na galeria.
- Não remove um controle que já existia na tela.
