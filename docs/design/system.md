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
| `mobile/src/theme/design.ts` | os mesmos valores tipados para o app |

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
| display | 21 / 600 | título de tela, título de livro |
| título | 17 / 600 | nome de nota aberta, cabeçalho de seção |
| corpo | 13 / 500 | texto de nota, rótulo de lista |
| rótulo | 10 / 500, caixa alta, 0.12em | cabeçalho de coluna, chip, botão |
| mono | 11.5 / 500, tabular | data, hora, duração, contagem |
| leitura | 15 / 400 serifada, entrelinha 1.45, medida 44ch | corpo de livro e leitura longa |

Peso 700 não existe. A saudação é o único tipo acima de 21 e nunca aparece no
app: o app abre nas notas.

## Cor e estado

Três paletas: claro, escuro e amoled. Além dos papéis, cada paleta declara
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

- Raio 3 em controle, 7 em superfície e cartão. Toda peça tem hairline de 1px.
- Chip de tag e de estado é a exceção circular da casa: raio 999 e altura
  18–20. Também são circulares, por função, o disco de gravação e o FAB.
- A elevação vem de degrau tonal (`surface` → `surface-alt` → `surface-raised`),
  nunca de sombra difusa.
- Foco é contorno de 1px com offset de 2px.
- Grade de espaço 2/4/6/8/12/16/24/32.
- Web trabalha com linha densa de 26 e alvo de ponteiro de 26; a linha da lista é
  44, com nome 13/600, prévia 12 e data mono 11.
- App trabalha com linha de toque de 44; o desenho do ícone continua 14 ou 16.

Medidas de layout (px, salvo indicação): página 420, medida 58ch, gutter 24,
sidebar 238, barra do app 44, barra de edição 38, painel 340, aba 26,
página dupla de livro 520, telefone 324. O trilho de 34 não existe mais no web.

## Camadas, movimento e aviso

| Camada | Valor | Quem fica |
|---|---|---|
| conteúdo | 0 | editor, lista, telas |
| trilho | 1 | navegação de ícones |
| barra | 2 | barra de ferramentas e abas |
| folha | 40 | folha inferior, menu ancorado |
| diálogo | 50 | diálogo modal |
| aviso | 60 | toast e aviso de fila |
| dica | 70 | tooltip |

Movimento só para estado: 120ms no curto e 200ms no painel e no base, curva
`cubic-bezier(0.2, 0, 0, 1)`. Hover sobe um degrau tonal, clareia a borda e o
item acende; o clique encolhe para 0.97; cartões e botões sobem 1px. A ficha
desliza e some dentro do espaço reservado, o medidor de compreensão cresce até o
valor e a marca de salvo pulsa devagar. As linhas da lista entram escalonadas na
montagem. Tudo respeita `prefers-reduced-motion`. Nada decorativo, nada que
atrase a leitura. Aviso fica 6s na tela e nunca cobre ação.

## Onda

Uma barra fina por amostra visível: largura 1.5, vão 1, altura mínima 2, altura
padrão 44. A parte tocada usa primária e opacidade cheia; o resto do áudio usa
texto com opacidade 0.26. Parado, a onda vira a linha do sistema. Sem bloco
decorativo: a forma do áudio tem que ser legível.

## Ícones

Um desenho por nome, em `docs/design/icons.json`, viewBox 14, traço 1.5, canto
quadrado. O web desenha o caminho gerado; o app mapeia o mesmo nome para o
Ionicons mais próximo (`mobile/src/ui/icons.tsx`). Nome novo entra no JSON
primeiro e depois nos dois clientes.

Conjunto atual: menu, plus, back, forward, search, mic, panel, theme, more, tree,
book, grid, sync, close, chevron, check, pin, cloud, server, sort, chart, image,
link, doc, clock, bell, calendar, network, trash, play, pause, stop, gear.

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

Rótulo visível em caixa alta, altura 20/26/30, raio 3. Variantes primária,
secundária e fantasma. Primária é a única preenchida da região e escreve em
`on-primary`; a secundária é hairline. Nunca duas primárias na mesma linha de
ação. Hover clareia a borda e sobe 1px; clique encolhe para 0.97. No app, alvo 44
com desenho de 30. Nenhum ícone solto sem `title` e `aria-label`; na barra de
edição, Imagem, Link, Áudio, Markdown e Propriedades levam rótulo visível.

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

Web: 44 de altura, nome 13/600, prévia 12 e data em mono 11, com o menu da nota
(`⋯`) sempre visível, nunca escondido atrás do hover. App: 44 de altura, duas
linhas (nome e meta em mono), marca à esquerda e um dado à direita. Selecionada
ganha degrau tonal e barra de 2px de primária na borda de ataque.

### Superfície

Três degraus: `surface` (papel), `surface-alt` (chrome, lista e cartão) e
`surface-raised` (peça elevada, item selecionado, folha). Toda separação é
hairline; não existe sombra. Os blocos da ficha (Análise, Organização, Detalhes e
Histórico) são cartões `surface-alt` com borda de 1px, raio 7 e 8 de respiro.

### Chip

20 de altura no web e 18 no cartão da ficha (26 no app), raio 999, rótulo curto
com contorno. Ativo usa `primary-soft` e texto primário. Chip de status usa a cor
do estado no contorno, nunca preenchimento. Os filtros da lista (Arquivadas,
Tags, Recentes) e o sentimento da análise são chips circulares.

### Segmentado e abas

Segmentado escolhe janela (dia/semana/mês) e vive junto do título. Abas são notas
abertas: só nota aberta vira aba, a ativa leva 2px de primária no topo. No app,
abas não existem: a navegação é a pilha.

### Barra do app

44 de altura no topo da área de trabalho. À esquerda ficam o botão da sidebar e
as abas de texto **Notas, Mapa, Estatísticas e Calendário**; a ativa usa
`primary-soft` e texto primário, raio 3. À direita ficam só **Drive** (com o
ponto de estado), **Importar** (menu com servidor e Notion) e **Configurações**.
Abaixo de 1180 px a navegação cede lugar à barra mobile e à gaveta, que levam as
mesmas ações no pé. Com uma nota aberta, a barra de edição de 38 traz o estado de
salvamento e as ações do editor, com rótulo visível. Ações destrutivas nunca
ficam na barra.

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

### Saudação (início do web)

Só o web tem início; o app abre nas notas. Bloco ancorado à esquerda, coluna de
600: saudação pela hora do aparelho (05–11 bom dia, 12–17 boa tarde, 18–04 boa
noite), a data em mono e até quatro números rotulados (notas, palavras,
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
mostra:      caderno atual e troca, estado de sync, atividade com ponto,
             calendário, mapa, busca (campo que abre), opções,
             filtros por tag com contagem, ordem da lista,
             linhas com marca, título, meta, status e progresso,
             FAB com link, imagem, áudio e texto,
             folhas de caderno, atividade, ordem e ações da nota,
             gesto de arquivar/apagar, faixa de Drive expirado
estados:     pronto, carregando (esqueleto), vazio, offline, busca ativa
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
- Importar EPUB preserva parágrafos, títulos, ênfase, listas e citações como
  markdown; o primeiro cabeçalho vira o título do capítulo e sai do corpo.
  Os capítulos vêm do sumário do EPUB (nav/NCX), não do spine: arquivos sem
  alvo continuam o capítulo anterior, e capa, sumário e ficha ficam fora.
  Imagens ainda não entram.
- Livro importado não usa a estimativa de páginas do editor. A leitura pagina
  o texto de verdade: `lib/epubColumns` mede as colunas do navegador com a
  largura e a altura úteis de uma folha A4, e `lib/epubPagination` guarda o
  início de cada capítulo. Cada capítulo mostra a página em que começa.
- O livro importado abre direto na leitura, não no workspace e sem tela
  inicial. A folha é A4 e o padrão são duas páginas lado a lado (espelho) quando
  cabem; no estreito, uma. O sumário fica à esquerda, aberto por padrão e
  recolhível, com as abas Sumário, Marcadores e Citações. O cabeçalho é só
  voltar, livro e capítulo, sumário, fonte, painel e tamanho. Nada de Editar,
  status, exportar ou contagem de palavras.
- O painel da direita (ícone de painel no cabeçalho) reúne capa, título, autor,
  sinopse, progresso e os ajustes: 1 ou 2 páginas, família, tamanho e entrelinha.
  A escolha de páginas fica no navegador; fonte e entrelinha ficam no livro.
  A página não fica atrás do painel: o palco encolhe e o texto repagina.
- Ctrl+roda e os botões −/+ mudam o tamanho da letra; a folha continua A4 e o
  texto repagina. O botão Aa escolhe família e tamanho, persistidos no livro,
  porque customizar a leitura é o motivo de ler EPUB aqui.
- Ao selecionar um trecho no leitor, o submenu marca citação amarela (guardada
  com o texto e a posição em caracteres), copia ou marca a página. Citações e
  marcadores ficam neste navegador e aparecem nas abas do sumário.
- As laterais de fora viram a página: a margem esquerda e o vazio à esquerda
  voltam, a margem direita e o vazio à direita avançam. O cabeçalho mostra só
  livro, autor, capítulo, sumário, fonte e tamanho, em peso 600.
- A posição é guardada por capítulo e fração de página; reabrir cai na última
  página lida. Livro escrito no app continua abrindo no workspace de escrita,
  com a leitura como ação explícita.
- Movimento é estado: clique encolhe para 0.97, bloco aberto sobe 4px, lista
  entra escalonada e painel desliza. `web/src/ui/motion.css` traz as classes e
  `lib/motion.ts` os helpers; tudo desliga em `prefers-reduced-motion`.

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
