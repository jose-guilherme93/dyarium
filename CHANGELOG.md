# Changelog

## [0.28.1](https://github.com/jose-guilherme93/dyarium/compare/v0.28.0...v0.28.1) (2026-12-21)


### Bug Fixes

* **web:** uma entrada de configuracoes nas folhas do telefone ([#153](https://github.com/jose-guilherme93/dyarium/issues/153)) ([e9faf6f](https://github.com/jose-guilherme93/dyarium/commit/e9faf6f3f5e57a645e53bb8639b1a74fa15385b8))

## [0.28.0](https://github.com/jose-guilherme93/dyarium/compare/v0.27.0...v0.28.0) (2026-12-14)


### Features

* **shell:** bundle web offline, splash e voltar nativo no APK ([f68e1fb](https://github.com/jose-guilherme93/dyarium/commit/f68e1fb0f13759f8b57281fafafd2efce8a32d91))
* **web:** servico de sincronizacao em segundo plano do cofre ([22f361a](https://github.com/jose-guilherme93/dyarium/commit/22f361aa35f1950ef175d11569f024d4fce08237))


### Bug Fixes

* **web:** teclado so em campo tocado e transicao de tela estilo app ([18e1a0b](https://github.com/jose-guilherme93/dyarium/commit/18e1a0b971d523342af43d6a085ba9af8567772d))

## [0.27.0](https://github.com/jose-guilherme93/dyarium/compare/v0.26.1...v0.27.0) (2026-12-14)


### Features

* **api:** map_mode escolhe o estilo do mapa entre plano e esfera ([2560faa](https://github.com/jose-guilherme93/dyarium/commit/2560faa3bd1e5c34fe3c3ec3fa94dccecb0ed34d))
* **shell:** tema nativo claro/escuro, splash e notificacao ([2a03010](https://github.com/jose-guilherme93/dyarium/commit/2a03010ed6e1cedf482572646095cbc976b8d7a2))
* **web:** caderno de audios e grafico de dias escritos ([f15d710](https://github.com/jose-guilherme93/dyarium/commit/f15d7103d4f1924b267bb95383beb2a6007255db))
* **web:** card de audio com onda, streaming da transcricao e lista enxuta ([397228b](https://github.com/jose-guilherme93/dyarium/commit/397228b1fbe6009007755e8bcc42d08542f8bcc5))
* **web:** mapa em esfera 3D como opcao nas configs ([5b11422](https://github.com/jose-guilherme93/dyarium/commit/5b114220c0009672beb7563c0fbc2b723853af37))
* **web:** tema unico com tokens e blocos de nota seguindo a escolha ([440dfcb](https://github.com/jose-guilherme93/dyarium/commit/440dfcbdcb77951107143e348df3607cc8713bdd))


### Bug Fixes

* retirar COOP/COEP do site ([96cb4ad](https://github.com/jose-guilherme93/dyarium/commit/96cb4ad6f25526e74608d61698fcd3feab061e36))
* **store:** autor do grafo liga so aos nos mais fortes ([53c9363](https://github.com/jose-guilherme93/dyarium/commit/53c9363efeaa98add29b8501582c590cc6b574eb))
* **web:** area segura nos leitores e cofre, EPUB livre no tema ([b23f9f5](https://github.com/jose-guilherme93/dyarium/commit/b23f9f553b6915843ecab92d833abcae8405e7ff))
* **web:** atividade com titulo legivel e porcentagem do processamento ([1b01172](https://github.com/jose-guilherme93/dyarium/commit/1b01172e2ea72504168c52efb8e989268c1ec41d))
* **web:** mapa com vizinhanca local no arrasto e pinca de dois dedos ([64f8d40](https://github.com/jose-guilherme93/dyarium/commit/64f8d4033306a870326c85c85d135f788ea0a836))
* **web:** modelo do aparelho medido pelo manifesto e progresso real ([b21f22d](https://github.com/jose-guilherme93/dyarium/commit/b21f22d31e071a9310ba6b70ee9e4d6f024f6827))
* **web:** navegacao, voltar do Android e botoes compartilhados ([1e6f275](https://github.com/jose-guilherme93/dyarium/commit/1e6f2759717d686b74c373779936ba199e4de750))
* **web:** sem COOP/COEP no site; catalogo do Whisper fica no aparelho ([6c43d2b](https://github.com/jose-guilherme93/dyarium/commit/6c43d2bb2676cf4b184b23d0709819d6c9e69dd1))
* **web:** teclado volta ao campo em edicao ao fechar o menu de cadernos ([5d82573](https://github.com/jose-guilherme93/dyarium/commit/5d8257391a41d5c81bef146d5eacdea3862b2bae))

## [0.26.1](https://github.com/jose-guilherme93/dyarium/compare/v0.26.0...v0.26.1) (2026-12-14)


### Bug Fixes

* COOP/COEP nos headers dos assets ([d8227f1](https://github.com/jose-guilherme93/dyarium/commit/d8227f181e290192d03c9bc7f20182bdabe9158a))

## [0.26.0](https://github.com/jose-guilherme93/dyarium/compare/v0.25.0...v0.26.0) (2026-12-14)


### Features

* modelos base/small e isolamento de origem no site ([005294e](https://github.com/jose-guilherme93/dyarium/commit/005294ec7bd6d0b8ad456b128b15df578dec24fd))
* **web:** catalogo inteiro do Whisper e isolamento no site ([cd770ef](https://github.com/jose-guilherme93/dyarium/commit/cd770eff1ebe4b7422e438a06c26217437ade5c2))


### Bug Fixes

* **web:** menu do audio nao fecha quando o anexo chega ([fa5dc30](https://github.com/jose-guilherme93/dyarium/commit/fa5dc30938c9d05dfb1a2cc470c90989ea61f2a8))

## [0.25.0](https://github.com/jose-guilherme93/dyarium/compare/v0.24.4...v0.25.0) (2026-12-14)


### Features

* **cloudflare:** runtime do ONNX servido pelo Worker do site ([8dfd334](https://github.com/jose-guilherme93/dyarium/commit/8dfd3347db724025fcc20b45f778ab58fa41315e))
* transcricao no aparelho no site do Cloudflare (runtime em /ort) ([ffe4a69](https://github.com/jose-guilherme93/dyarium/commit/ffe4a69c2012bb3676c865a8e00c4bc73f0bc2e0))

## [0.24.4](https://github.com/jose-guilherme93/dyarium/compare/v0.24.3...v0.24.4) (2026-12-14)


### Bug Fixes

* anexo que chega depois do retrato aparece sem recarregar ([679ef3b](https://github.com/jose-guilherme93/dyarium/commit/679ef3bd3dcf383fa7f993e89d59a11bbbf7bc0a))
* **web:** rele o cofre uma vez quando o anexo nao esta no manifest ([c45b746](https://github.com/jose-guilherme93/dyarium/commit/c45b74601567f5c8d840a7971df48e878c5fac5c))

## [0.24.3](https://github.com/jose-guilherme93/dyarium/compare/v0.24.2...v0.24.3) (2026-12-14)


### Bug Fixes

* barra do app sem z-index para nao cobrir as opcoes da nota ([8528eb8](https://github.com/jose-guilherme93/dyarium/commit/8528eb8fc25e07b5c3d5a7cca252b30f9a78b43a))
* **web:** retry do anexo rele o cofre e acha arquivo fora do manifest ([a110991](https://github.com/jose-guilherme93/dyarium/commit/a110991dbdfa8831b541589b0710237a33b990b4))
* **web:** z auto na barra do app e teste do menu de audio ([370445c](https://github.com/jose-guilherme93/dyarium/commit/370445cfe390b8e3f6ba629f97f36ebfac05d3be))

## [0.24.2](https://github.com/jose-guilherme93/dyarium/compare/v0.24.1...v0.24.2) (2026-12-14)


### Bug Fixes

* opcoes da nota visiveis na barra do app ([4c1ff3b](https://github.com/jose-guilherme93/dyarium/commit/4c1ff3b3e7de11c74d9fb98c2ff641260fa4de02))
* **web:** opcoes da nota acima da casca ([dd03675](https://github.com/jose-guilherme93/dyarium/commit/dd03675434bca671061afb4884487f3262da7feb))

## [0.24.1](https://github.com/jose-guilherme93/dyarium/compare/v0.24.0...v0.24.1) (2026-12-13)


### Bug Fixes

* opcoes da nota e barra de duas linhas no aparelho ([92a49dd](https://github.com/jose-guilherme93/dyarium/commit/92a49dd027340754e247d3ad0ddfc291964bb7a0))
* **web:** nota e home no aparelho ([e2e8139](https://github.com/jose-guilherme93/dyarium/commit/e2e81391d12d3d4011951344d39ff93725758e80))

## [0.24.0](https://github.com/jose-guilherme93/dyarium/compare/v0.23.0...v0.24.0) (2026-12-13)


### Features

* app Capacitor com a cara do app nativo ([529178f](https://github.com/jose-guilherme93/dyarium/commit/529178f0c9e52cd652295703711dc60b943d1be1))
* **web:** cartoes e filtros da lista no telefone ([0537e3a](https://github.com/jose-guilherme93/dyarium/commit/0537e3a9360b69e6fae051e944cee11087d113dd))
* **web:** casca de navegacao do telefone com folhas no lugar da gaveta ([a4fc8b7](https://github.com/jose-guilherme93/dyarium/commit/a4fc8b7df39c2309357dc6eb325ad5e810cd08d5))
* **web:** folha inferior no lugar dos menus ancorados no telefone ([37af0e3](https://github.com/jose-guilherme93/dyarium/commit/37af0e398fe0113120514aa2da69f3d60fb84d34))
* **web:** limites e suite de ataque da transcricao no aparelho ([0f77d3f](https://github.com/jose-guilherme93/dyarium/commit/0f77d3f7aa0316bcfd26e88289728b94b6b938ce))
* **web:** mapa e numeros no ritmo do app no telefone ([b0a1cea](https://github.com/jose-guilherme93/dyarium/commit/b0a1ceab7e3658791d46150920ada94c2063fe1a))
* **web:** navegacao horizontal entre telas como no app ([537d0fa](https://github.com/jose-guilherme93/dyarium/commit/537d0fa729b9c8939cc26b713ae73b9cb98f2c28))
* **web:** transcrever audio no aparelho com Whisper local ([c0219db](https://github.com/jose-guilherme93/dyarium/commit/c0219dbd170b36d691f7ad7bb434cffe8914ec3a))


### Bug Fixes

* **web:** casca segue matchMedia e configuracoes empilham no telefone ([298306e](https://github.com/jose-guilherme93/dyarium/commit/298306e7c4a7d9c88f5b27efed8f99a5f664a424))
* **web:** nota e configuracoes com cara de app no telefone ([a3d249b](https://github.com/jose-guilherme93/dyarium/commit/a3d249bad2524688640837a863484cfffa9fe6a9))

## [0.23.0](https://github.com/jose-guilherme93/dyarium/compare/v0.22.0...v0.23.0) (2026-12-13)


### Features

* tela de gravacao em tela cheia como no app Expo ([e76b134](https://github.com/jose-guilherme93/dyarium/commit/e76b1342abea7c0a6c759209301e26e5e440b18b))
* **web:** mic do dock ja grava num toque + animacoes de lista e abas ([427a2cb](https://github.com/jose-guilherme93/dyarium/commit/427a2cbccd3ab470fc447836ba121b8152357dc9))

## [0.22.0](https://github.com/jose-guilherme93/dyarium/compare/v0.21.0...v0.22.0) (2026-12-12)


### Features

* **web:** dock de captura e lista em cartao no celular ([444ca9f](https://github.com/jose-guilherme93/dyarium/commit/444ca9f31345efbaa533a5f2e30d2408e7312413))


### Bug Fixes

* **shell:** auto-update mostra dialog em tela, nao so notificacao ([ccdf6c5](https://github.com/jose-guilherme93/dyarium/commit/ccdf6c5c9fb8d848f7630de995fb9decc77aa6f7))

## [0.21.0](https://github.com/jose-guilherme93/dyarium/compare/v0.20.0...v0.21.0) (2026-12-12)


### Features

* **shell:** recebe o retorno do login por App Link e entrega ao WebView ([52b4e24](https://github.com/jose-guilherme93/dyarium/commit/52b4e247a5a3d9405b3269da03305824d8518c9c))
* **web:** login do Google abre em aba do sistema no app ([d2e85e7](https://github.com/jose-guilherme93/dyarium/commit/d2e85e738078db8b5497fa9be72ef5380020c0d6))

## [0.20.0](https://github.com/jose-guilherme93/dyarium/compare/v0.19.0...v0.20.0) (2026-12-12)


### Features

* **shell:** cliente Android Capacitor com gravacao nativa e auto-update ([c2fe11a](https://github.com/jose-guilherme93/dyarium/commit/c2fe11ae4f4260bd60a112415dad78e27c1ad17d))
* **web:** cara de app em WebView (sem caixa azul, sem delay, saidas animadas) ([84b62b0](https://github.com/jose-guilherme93/dyarium/commit/84b62b04c882f364669d5b38eac4c3c5de4ec525))
* **web:** Recorder usa gravacao nativa do Capacitor ([1bd2492](https://github.com/jose-guilherme93/dyarium/commit/1bd24926fa60e2c9aaa680844a359c353f851ec6))

## [0.19.0](https://github.com/jose-guilherme93/dyarium/compare/v0.18.1...v0.19.0) (2026-12-11)


### Features

* **app:** atualizacao nativa do APK de dev ([8a37b75](https://github.com/jose-guilherme93/dyarium/commit/8a37b759f47526a26491fe6bcdf2aea04042a2e0))
* **app:** ficha de propriedades da nota na ordem do web ([61512c5](https://github.com/jose-guilherme93/dyarium/commit/61512c5a8e194a3236d0c44dcdd102fe5dde3df2))
* **app:** historico de edicoes da nota com diff de palavras ([d7368c9](https://github.com/jose-guilherme93/dyarium/commit/d7368c95c82991b57b660c22ba5a58a29a95329e))
* **app:** propriedades da nota no menu de tres pontos ([ee71699](https://github.com/jose-guilherme93/dyarium/commit/ee71699d10092eeb3dbc241d7d99505d8882326b))
* **app:** transcricao ao vivo no aparelho com Vosk ([80a6a6d](https://github.com/jose-guilherme93/dyarium/commit/80a6a6d4b64a028589fb31512b699244150bbf42))
* **app:** transcricao ao vivo, propriedades da nota e atualizacao nativa ([717d91e](https://github.com/jose-guilherme93/dyarium/commit/717d91e44080e0e661764889ccd3b462efd0aaf2))


### Bug Fixes

* **app:** carrega o historico fora do efeito ([aed0adc](https://github.com/jose-guilherme93/dyarium/commit/aed0adc27e2ed1c4a4685c1c3d13e34bedd28045))
* **app:** encerra o retry infinito de transcricao com falha terminal ([d65704d](https://github.com/jose-guilherme93/dyarium/commit/d65704d148c78267780e5bd3ec7b9970c6198678))
* **app:** evita redownload e trava ao abrir nota com midia ([29d84da](https://github.com/jose-guilherme93/dyarium/commit/29d84da29f5f57f4ef2bd880cbe769836c41f19d))
* **app:** expõe rajadas de requisicoes e evita o pull repetido da biblioteca ([77726cd](https://github.com/jose-guilherme93/dyarium/commit/77726cd409eae483fbf65d7ef80b4131e0628bad))
* **app:** restaura os patches do pnpm no install ([f144e75](https://github.com/jose-guilherme93/dyarium/commit/f144e7503cd1a7372c6c718f59fd25c1048f63a0))
* **home:** carrega mais por toque e remove o recorte de celulas ([7a104c1](https://github.com/jose-guilherme93/dyarium/commit/7a104c1a9e278e3cf84d732c84f019066956bf35))
* **sync:** abrir nota nao acorda o Drive e o envio reusa o retrato local ([85b2f78](https://github.com/jose-guilherme93/dyarium/commit/85b2f78abcc72efa10bbcfbba1ba786ad89148ea))
* **sync:** primeiro plano nao baixa o cofre inteiro e a uniao preserva transcricao ([c3b07de](https://github.com/jose-guilherme93/dyarium/commit/c3b07de75b6eb463746889ee9b1b6915d2e4fdc3))


### Performance Improvements

* **app:** corta leituras da biblioteca e adia o cofre com nota aberta ([ae1b0a2](https://github.com/jose-guilherme93/dyarium/commit/ae1b0a2beda3ab7f7247affe10100b595ac5fbee))
* **app:** instrumentacao opt-in e resposta ao toque ([f24942b](https://github.com/jose-guilherme93/dyarium/commit/f24942bb9eed2ef6de7a186aaad04cf0f02a37bc))
* **app:** mapa nos tokens e fisica sem quadro quando parado ([424864f](https://github.com/jose-guilherme93/dyarium/commit/424864fb2c9c2ff3f81d75ad4bff073393436947))
* **app:** mede abertura, sync e consultas lentas no Sentry ([74f6db8](https://github.com/jose-guilherme93/dyarium/commit/74f6db88690c9657de542e6ac9082f7e881b7f95))
* **home:** pagina os recentes e nao monta a biblioteca inteira ([d31f559](https://github.com/jose-guilherme93/dyarium/commit/d31f559facecc6ed83448e305a3380aabfa14f9f))

## [0.18.1](https://github.com/jose-guilherme93/dyarium/compare/v0.18.0...v0.18.1) (2026-12-09)


### Bug Fixes

* **build:** assina o release com a keystore do EAS e o debug com a debug ([b2b5545](https://github.com/jose-guilherme93/dyarium/commit/b2b5545e4e9ea0f23484e7feaeee620368e508fd))
* **build:** grava o canal do EAS e assina o release com a keystore certa ([611bb4e](https://github.com/jose-guilherme93/dyarium/commit/611bb4e4c3431c18616962f4bd726f2ae65883ac))
* **build:** grava o canal do EAS Update no APK local ([049a04d](https://github.com/jose-guilherme93/dyarium/commit/049a04d74569c95ab79349e8a8403ab87d2a37a1))
* **release:** aponta as novidades para 0.18.1 e o canal de OTA ([77d9dc1](https://github.com/jose-guilherme93/dyarium/commit/77d9dc18ad3fd4c9811a5b7053d5102145a28e74))

## [0.18.0](https://github.com/jose-guilherme93/dyarium/compare/v0.17.0...v0.18.0) (2026-12-09)


### Features

* **app:** analise local por frase com evidencia lexical ([de658aa](https://github.com/jose-guilherme93/dyarium/commit/de658aa35f2da754fbc9e455da9f5dda77d51937))
* **app:** botoes idempotentes, cartao inteiro clicavel e sync so com servidor ([035e372](https://github.com/jose-guilherme93/dyarium/commit/035e372640efd3db1e9b462250c084f9b277240f))
* **app:** mantem a analise em segundo plano com andamento real ([e0844ab](https://github.com/jose-guilherme93/dyarium/commit/e0844ab58aa3c39c82f674b1d50d694049fcfe1a))
* **app:** redesenha a gravacao e o card de audio ([e836187](https://github.com/jose-guilherme93/dyarium/commit/e83618761c1d882fbe1e8568879ae9c621087ab9))
* mostra as novidades da versao no app e na web ([1072e88](https://github.com/jose-guilherme93/dyarium/commit/1072e8888912b36028d20685e14eaebf9c5e29a7))
* unifica titulos e previas das notas na web e no app ([264b485](https://github.com/jose-guilherme93/dyarium/commit/264b485a9dd49d754d0d8c4d21faf4f2c073d26d))


### Bug Fixes

* **app:** isola a gravacao do trabalho pesado e libera o microfone na pausa ([552ad97](https://github.com/jose-guilherme93/dyarium/commit/552ad97864a5591041e4b64970372417acb13a2e))
* **build:** assina o buildType release e recusa apk sem assinatura lida ([3e94ec6](https://github.com/jose-guilherme93/dyarium/commit/3e94ec6bc88d18bb2c54f441925615942e2c71bf))
* **build:** heap de 2 GB para o merge de dex e 2 jobs no ninja ([cd4dc91](https://github.com/jose-guilherme93/dyarium/commit/cd4dc911f91d079911c6ffc6b90ddf8b56de38da))
* **web:** abre o mesmo cofre do Drive que o app ([3c3a3df](https://github.com/jose-guilherme93/dyarium/commit/3c3a3df5dd7394c456e313affc18aad942184c77))

## [0.17.0](https://github.com/jose-guilherme93/dyarium/compare/v0.16.2...v0.17.0) (2026-12-09)


### Features

* **design:** adiciona chip micro da tag de nota ([1804791](https://github.com/jose-guilherme93/dyarium/commit/1804791d751666627b78bddd94df64edb33abd90))
* **mobile:** refaz a lista de notas e a captura da home ([834befd](https://github.com/jose-guilherme93/dyarium/commit/834befd3d190f1847d3ff37e6db4c3ba275afd31))


### Bug Fixes

* **build:** exporta o diretorio do app e aceita chaves do gradle no perfil ([e768f53](https://github.com/jose-guilherme93/dyarium/commit/e768f533b883ef544b749dec4f7ffc671bd757c0))
* **mobile:** transcreve audio importado em m4a, mp3 e outros containers ([78a872e](https://github.com/jose-guilherme93/dyarium/commit/78a872e71310be3b71af9b256a401a482d85d65e))

## [0.16.2](https://github.com/jose-guilherme93/dyarium/compare/v0.16.1...v0.16.2) (2026-12-07)


### Bug Fixes

* **mobile:** remover Expo Observe e voltar ao runtime native-3 ([48d81f0](https://github.com/jose-guilherme93/dyarium/commit/48d81f08a55161c432f411c9d063206db3ff4cf0))
* **mobile:** remover Expo Observe e voltar ao runtime native-3 ([5d58b45](https://github.com/jose-guilherme93/dyarium/commit/5d58b45fef726c352cbd266403f43053b22ea0f3))

## [0.16.1](https://github.com/jose-guilherme93/dyarium/compare/v0.16.0...v0.16.1) (2026-12-07)


### Bug Fixes

* **mobile:** midia ausente nao bloqueia a nota e sync a cada 5 min ([f4ca2cd](https://github.com/jose-guilherme93/dyarium/commit/f4ca2cd3d9eacc87c9eed74e7f25cdbbc5383453))
* **mobile:** nao perder nota quando a midia local sumiu ([4f0d18e](https://github.com/jose-guilherme93/dyarium/commit/4f0d18e2bde9a73c2789388ebb05240bf5f2c015))

## [0.16.0](https://github.com/jose-guilherme93/dyarium/compare/v0.15.4...v0.16.0) (2026-12-07)


### Features

* **mobile:** integrar Expo Observe e subir o runtime nativo ([7d9698a](https://github.com/jose-guilherme93/dyarium/commit/7d9698af699f2b130880c89f1a70ade03a2c0f8e))
* workspace no web e Expo Observe no app ([d0a39d2](https://github.com/jose-guilherme93/dyarium/commit/d0a39d21fdba4e4bce01f7a63a857b833d5432cb))

## [0.15.4](https://github.com/jose-guilherme93/dyarium/compare/v0.15.3...v0.15.4) (2026-12-07)


### Bug Fixes

* **mobile:** aceitar retrato antigo do cofre com campos nulos ([2b9b4c2](https://github.com/jose-guilherme93/dyarium/commit/2b9b4c23210f2c3c617546e1aa3063855bffb4f4))
* **mobile:** aceitar retrato antigo do cofre com campos nulos ([b9f968d](https://github.com/jose-guilherme93/dyarium/commit/b9f968de567dfcce4e63b8dcea94ebffb11b67d1))

## [0.15.3](https://github.com/jose-guilherme93/dyarium/compare/v0.15.2...v0.15.3) (2026-12-07)


### Bug Fixes

* **mobile:** corrigir fields do Drive e sair da conta ([4246640](https://github.com/jose-guilherme93/dyarium/commit/4246640bd404e9d8a312b9c4e03a262bd1194f5e))
* **mobile:** corrigir fields do Drive e sair da conta ([ac838be](https://github.com/jose-guilherme93/dyarium/commit/ac838be0093243229f461f430d5665eccbdf7837))

## [0.15.2](https://github.com/jose-guilherme93/dyarium/compare/v0.15.1...v0.15.2) (2026-12-07)


### Bug Fixes

* **mobile:** mostrar status e motivo nas falhas do Drive ([50e7fab](https://github.com/jose-guilherme93/dyarium/commit/50e7fabdf51396b9c6924471f7a1f6ebdd6b22fd))
* **mobile:** mostrar status e motivo nas falhas do Drive ([bd5b7a5](https://github.com/jose-guilherme93/dyarium/commit/bd5b7a5bca0367b5d56683ec0d81db02ba2e6973))

## [0.15.1](https://github.com/jose-guilherme93/dyarium/compare/v0.15.0...v0.15.1) (2026-12-07)


### Bug Fixes

* **mobile:** corrigir autorizacao e cofre do Drive no app ([2ecb2a7](https://github.com/jose-guilherme93/dyarium/commit/2ecb2a7d0a4471b79ec1da5977a75185ea23bd28))
* **mobile:** corrigir autorizacao e cofre do Drive no app ([057cf6f](https://github.com/jose-guilherme93/dyarium/commit/057cf6f4370bfe8cdd0e6cdd5ab8a5e904ad982d))
* **web:** completa tags e trechos da transcricao no cofre local ([00fb70b](https://github.com/jose-guilherme93/dyarium/commit/00fb70bef479b88f11c328e194b98a95b48bd447))
* **web:** renova a sessao do Drive antes de pedir reconexao ([a216ea5](https://github.com/jose-guilherme93/dyarium/commit/a216ea5ef340eab4f10c7e3aebd7a9695cc50e40))
* **web:** troca confirmacoes nativas por dialogo com os tokens ([7a74119](https://github.com/jose-guilherme93/dyarium/commit/7a7411988f32d7b33749d441c19cbf00d962e0ec))

## [0.15.0](https://github.com/jose-guilherme93/dyarium/compare/v0.14.3...v0.15.0) (2026-12-07)


### Features

* **mobile:** atualizar o APK dentro do app ([cc52bbb](https://github.com/jose-guilherme93/dyarium/commit/cc52bbb117be61e1582e6685ce02a8087d822887))
* **mobile:** atualizar o APK dentro do app ([b93ea3f](https://github.com/jose-guilherme93/dyarium/commit/b93ea3f591b8fdb967529bee8748602ec7eb0cd4))


### Bug Fixes

* **web:** alinha barras e rotulos dos graficos de escrita ([bf619ee](https://github.com/jose-guilherme93/dyarium/commit/bf619eec79251c7b81fb04c308858460c9549d2c))
* **web:** busca notas e unifica navegacao e notificacoes ([23a947f](https://github.com/jose-guilherme93/dyarium/commit/23a947f7166202df68743e4c35acaa4e8bc93ee6))
* **web:** conta palavras e usa esqueleto no workspace ([0d23ae0](https://github.com/jose-guilherme93/dyarium/commit/0d23ae0ee534edbb077670706357a9fcbdb2e3f4))
* **web:** mantem titulo e chip alinhados na lista do workspace ([bd69846](https://github.com/jose-guilherme93/dyarium/commit/bd69846ad04f4168625f809dbc946d813e6eab1c))

## [0.14.3](https://github.com/jose-guilherme93/dyarium/compare/v0.14.2...v0.14.3) (2026-12-06)


### Bug Fixes

* **mobile:** bloquear crash nativo e perda de dados no Drive ([1d8fc52](https://github.com/jose-guilherme93/dyarium/commit/1d8fc524f15d460d530b8ebf94d4b71803254a3b))
* **mobile:** corrigir estados do mapa, biblioteca e previa ([c928dc3](https://github.com/jose-guilherme93/dyarium/commit/c928dc39cef505ebdc411f756ebb7721c75332b5))
* **mobile:** corrigir perdas de dados e crash nativo ([ddfb9a7](https://github.com/jose-guilherme93/dyarium/commit/ddfb9a779208945bd69fafac67e459c70528f17f))
* **mobile:** preservar texto, audio e anexos em falhas e retomadas ([523530d](https://github.com/jose-guilherme93/dyarium/commit/523530dd4f9347303f22b2474e046cbf0de39842))

## [0.14.2](https://github.com/jose-guilherme93/dyarium/compare/v0.14.1...v0.14.2) (2026-12-06)


### Bug Fixes

* **web:** usa o escopo completo do Drive para o cofre compartilhado ([3ba1c99](https://github.com/jose-guilherme93/dyarium/commit/3ba1c99916b592f617593db9479bf58a49395510))
* **web:** usa o escopo completo do Drive para o cofre compartilhado ([03eb493](https://github.com/jose-guilherme93/dyarium/commit/03eb493ed2d2e7c58feb0220b77c3595027e2d6f))

## [0.14.1](https://github.com/jose-guilherme93/dyarium/compare/v0.14.0...v0.14.1) (2026-12-06)


### Bug Fixes

* **deploy:** copia worker para o build do dashboard ([aca43e6](https://github.com/jose-guilherme93/dyarium/commit/aca43e6a507c640fe45ac906051a5ff98fee68a4))
* **deploy:** copia worker para o build do dashboard ([0536c7d](https://github.com/jose-guilherme93/dyarium/commit/0536c7d1e68b81a6f7820456af78c3bf24ad58a3))

## [0.14.0](https://github.com/jose-guilherme93/dyarium/compare/v0.13.1...v0.14.0) (2026-12-06)


### Features

* **app:** entrega update OTA, identidade de dev e cofre no Drive ([d65b551](https://github.com/jose-guilherme93/dyarium/commit/d65b551c6a39bf988899c3b5ca171dea69664041))
* **app:** update OTA, cofre no Drive e correções de áudio e transcrição ([157f489](https://github.com/jose-guilherme93/dyarium/commit/157f489c2d6186d59d968139fa494ab52f35f3a6))


### Bug Fixes

* **app:** audio aparece na nota e gravacao sem cortes de 60 s ([f242fd0](https://github.com/jose-guilherme93/dyarium/commit/f242fd01689a3f49dba58684c1ce54cd06c44058))
* **app:** transcricao respeita aparelho e online sem servidor ([b253d3c](https://github.com/jose-guilherme93/dyarium/commit/b253d3c2c3c7fb9fd2efbea42a13730bfe0ba81f))

## [0.13.1](https://github.com/jose-guilherme93/dyarium/compare/v0.13.0...v0.13.1) (2026-12-05)


### Bug Fixes

* **deploy:** compila whisper e llama no arm64 sem -march nativo ([d8d143d](https://github.com/jose-guilherme93/dyarium/commit/d8d143dc6aedb3c4f7eaac9e922205fd4ca520c8))
* **deploy:** compila whisper e llama no arm64 sem -march nativo ([052e6cd](https://github.com/jose-guilherme93/dyarium/commit/052e6cdbe9c5c7b8d1de7f3c8dfbc60511e5ee7c))

## [0.13.0](https://github.com/jose-guilherme93/dyarium/compare/v0.12.0...v0.13.0) (2026-12-05)


### Features

* **web:** workspace de paginas com arvore e visoes ([6f2e2da](https://github.com/jose-guilherme93/dyarium/commit/6f2e2dae6b06621fc95d2f183c39cbf58531506c))
* **web:** workspace de páginas com árvore e visões ([c8f86e4](https://github.com/jose-guilherme93/dyarium/commit/c8f86e4e569d5577369053671127123bf11969cb))

## [0.12.0](https://github.com/jose-guilherme93/dyarium/compare/v0.11.0...v0.12.0) (2026-12-03)


### Features

* **web:** importa epub pela barra ([433e679](https://github.com/jose-guilherme93/dyarium/commit/433e679dec50d52b5338bc6a3918b076156f889f))
* **web:** leitor de epub em paginas a4 ([a913a14](https://github.com/jose-guilherme93/dyarium/commit/a913a141f71668a556a1477a7d65377e4b2f5c32))
* **web:** leitor de epub em paginas a4 ([c375e1b](https://github.com/jose-guilherme93/dyarium/commit/c375e1bbff98f7acd7a35fc55d1bbc55046c7817))

## [0.11.0](https://github.com/jose-guilherme93/dyarium/compare/v0.10.1...v0.11.0) (2026-12-03)


### Features

* **web:** lixeira de caderno com restauração em 7 dias ([cbc82f4](https://github.com/jose-guilherme93/dyarium/commit/cbc82f444ce577089f6eb855f59dc9fd57e2fa15))
* **web:** novo dashboard, sessão sem janela e autosave durável ([d65f4f1](https://github.com/jose-guilherme93/dyarium/commit/d65f4f16527c6d780dcc316f0a0a3305d4eb81c4))
* **web:** v5 do cofre grava texto, imagem e audio em claro ([2a056c4](https://github.com/jose-guilherme93/dyarium/commit/2a056c40f9f4373d300a4eaede36ac96fd22bece))


### Bug Fixes

* **api:** asset ausente responde 404 sem cache ([306ec80](https://github.com/jose-guilherme93/dyarium/commit/306ec808b5f71c93e807aeb0ac2632567cc566b7))
* **mobile:** mapeia o ícone cloud-off no Ionicons ([6442589](https://github.com/jose-guilherme93/dyarium/commit/64425897f7af29e82c17220b86682dc0cb701db1))
* **web:** chave de provedor viaja no retrato do cofre ([9925058](https://github.com/jose-guilherme93/dyarium/commit/992505849bd7a2bf712dcd3a04a67d8471219933))
* **web:** cofre local exige contexto seguro ([3862002](https://github.com/jose-guilherme93/dyarium/commit/3862002c6b99a9aefd56af8f1123f10333b9c3d8))
* **web:** recarrega a aba quando o chunk do deploy sumiu ([971672e](https://github.com/jose-guilherme93/dyarium/commit/971672eb264dfc6e292c63e96df7141c8439a838))

## [0.10.1](https://github.com/jose-guilherme93/dyarium/compare/v0.10.0...v0.10.1) (2026-11-30)


### Bug Fixes

* análise no OpenCode com x-opencode-session (0.10.1) ([006293d](https://github.com/jose-guilherme93/dyarium/commit/006293d8de9bb1cd504acea899e947c09e4e703d))
* **web:** analise no OpenCode manda x-opencode-session ([ec5b0b1](https://github.com/jose-guilherme93/dyarium/commit/ec5b0b14cb2d3bfe82ae018df37ed91c63b7dd11))

## [0.10.0](https://github.com/jose-guilherme93/dyarium/compare/v0.9.0...v0.10.0) (2026-11-30)


### Features

* proxy de IA no Worker e Worker renomeado (0.9.1) ([fd0a403](https://github.com/jose-guilherme93/dyarium/commit/fd0a4039bd8a81fabe87e5aab93a0ff34f23f434))
* **worker:** proxy de IA para quebrar o CORS e Worker renomeado ([07cc34a](https://github.com/jose-guilherme93/dyarium/commit/07cc34acff039849fa1966e50d5befe27e1bafe1))

## [0.9.0](https://github.com/jose-guilherme93/dyarium/compare/v0.8.6...v0.9.0) (2026-11-30)


### Features

* entrada só com Google ou offline (0.9.0) ([d2006fa](https://github.com/jose-guilherme93/dyarium/commit/d2006fac4d86777223a0c1c29e9317dec4601d03))
* **web:** entrada so com Google ou offline, sem pasta e sem token ([9872a43](https://github.com/jose-guilherme93/dyarium/commit/9872a43a68dc539b9c431f3b11ab97227b9960d7))

## [0.8.6](https://github.com/jose-guilherme93/dyarium/compare/v0.8.5...v0.8.6) (2026-11-30)


### Bug Fixes

* diagnostico identifica a pasta do Drive (0.8.6) ([c0008ce](https://github.com/jose-guilherme93/dyarium/commit/c0008cef0b27e55cc8c7ab22eb8b4bfa8816d1e6))
* **web:** diagnostico do cofre identifica a pasta no Drive ([ce522bb](https://github.com/jose-guilherme93/dyarium/commit/ce522bb8a1d2d8194b8a5c6ab59e9e8a5f666378))

## [0.8.5](https://github.com/jose-guilherme93/dyarium/compare/v0.8.4...v0.8.5) (2026-11-30)


### Bug Fixes

* le os dois retratos e mostra arquivo ilegivel (0.8.5) ([f7d84e2](https://github.com/jose-guilherme93/dyarium/commit/f7d84e22eb89b9d0890b392ea62dc53d88806045))
* **web:** le os dois retratos e conta arquivo ilegivel ([153ac1e](https://github.com/jose-guilherme93/dyarium/commit/153ac1e474ab79d6685c06e0da54d6322fed85df))

## [0.8.4](https://github.com/jose-guilherme93/dyarium/compare/v0.8.3...v0.8.4) (2026-11-30)


### Bug Fixes

* sincronizar puxa do Drive antes de subir (0.8.4) ([ff6e1a8](https://github.com/jose-guilherme93/dyarium/commit/ff6e1a8f856163fc6f47f7a1ac1b8739f5bf27d4))
* **web:** sincronizar le o cofre antes de subir ([f93e062](https://github.com/jose-guilherme93/dyarium/commit/f93e06250a79a5ed6e2beb84f835421f8057a719))

## [0.8.3](https://github.com/jose-guilherme93/dyarium/compare/v0.8.2...v0.8.3) (2026-11-30)


### Bug Fixes

* sem manifest, a pasta e a lista (0.8.3) ([b2498cc](https://github.com/jose-guilherme93/dyarium/commit/b2498cc8c4e384c7d740c1b63218e462f7f73f7e))
* **web:** sem manifest, a pasta e a lista de notas ([3f3586d](https://github.com/jose-guilherme93/dyarium/commit/3f3586d0624ba1bfb149caf8a2abee01dc05dd43))

## [0.8.2](https://github.com/jose-guilherme93/dyarium/compare/v0.8.1...v0.8.2) (2026-11-30)


### Bug Fixes

* cofre abre com o que esta na pasta (0.8.2) ([8d4f05f](https://github.com/jose-guilherme93/dyarium/commit/8d4f05fed66b43ba75f88e6313adb76f022dfbe1))
* **web:** cofre recupera nota do arquivo quando o retrato nao a tem ([d4e3caa](https://github.com/jose-guilherme93/dyarium/commit/d4e3caa9afe87c417a00a5f2f06421398f0c913c))
* **web:** painel do Drive mostra o cofre da nuvem e nao esconde falha ([2abbffa](https://github.com/jose-guilherme93/dyarium/commit/2abbffab7988f2aa2e7ef2d2b2bbe21a654df7af))

## [0.8.1](https://github.com/jose-guilherme93/dyarium/compare/v0.8.0...v0.8.1) (2026-11-27)


### Bug Fixes

* **core:** leitura em voo nao grava cache velho depois de uma escrita ([d042a2e](https://github.com/jose-guilherme93/dyarium/commit/d042a2ebe82563e5ef9c328c126a357841656ce7))
* login mostra as notas do cofre (0.8.1) ([4d0cc16](https://github.com/jose-guilherme93/dyarium/commit/4d0cc16de29aaa0cba8ec0c21bb3f2257f884215))
* **web:** lista ignora a leitura antiga que resolve por ultimo ([58005f3](https://github.com/jose-guilherme93/dyarium/commit/58005f34f5747aebf6659621fbd93679be0ace35))
* **web:** login por redirect abre o cofre e recarrega a lista ([d99a020](https://github.com/jose-guilherme93/dyarium/commit/d99a020ef63e7ad296b9a788622bb9a26261b8df))

## [0.8.0](https://github.com/jose-guilherme93/dyarium/compare/v0.7.1...v0.8.0) (2026-11-26)


### Features

* **web:** conta e Drive no cofre, logout sem falha ([aacc907](https://github.com/jose-guilherme93/dyarium/commit/aacc907bf749d1da59a85058aef2c2710651c5ac))
* **web:** conta e Drive no cofre, logout sem falha ([768a4f4](https://github.com/jose-guilherme93/dyarium/commit/768a4f4c6d40090455c0bd289cf0d8b35b7a9d60))
* **web:** login do Google por redirect, sem janela ([8031cdc](https://github.com/jose-guilherme93/dyarium/commit/8031cdc3a5173e460307a1c68ee081e5eaeabef9))
* **web:** login por redirect + banco em IndexedDB quando o OPFS falha ([c60dbac](https://github.com/jose-guilherme93/dyarium/commit/c60dbac36cef4efe5575e49bf7c2f6a89c34e9a9))


### Bug Fixes

* **web:** abre o banco em IndexedDB quando o OPFS falha ([a9563bc](https://github.com/jose-guilherme93/dyarium/commit/a9563bc6d2751adb71ea4d2e7240c5ba99bd77a4))
* **web:** detecta Drive nao autorizado no consentimento ([7f3db8d](https://github.com/jose-guilherme93/dyarium/commit/7f3db8d4afde007b412b8b46f218383f7877ba7c))
* **web:** detecta Drive nao autorizado no consentimento ([6b628cf](https://github.com/jose-guilherme93/dyarium/commit/6b628cfded2c7fe963f776851c9f297bfd69fa15))
* **web:** Drive negado abre o shell local, sem texto ([9f80cae](https://github.com/jose-guilherme93/dyarium/commit/9f80caea9ad141c1a63ffb71f3fabaa74d47044c))
* **web:** Drive negado abre o shell local, sem texto ([f266fb1](https://github.com/jose-guilherme93/dyarium/commit/f266fb1fe306e5cda9cac6df330e87c98a5ad72f))
* **web:** login do Google nao abre uma segunda janela ([1fe854d](https://github.com/jose-guilherme93/dyarium/commit/1fe854dfef4687c549c1463eb1b4981913b0ddf4))
* **web:** login do Google nao abre uma segunda janela ([b42cea2](https://github.com/jose-guilherme93/dyarium/commit/b42cea23ed17e1bf1bc8c25203d1ccb60fdee717))
* **web:** separa o IndexedDB do SQLite do cache do app ([e1d8337](https://github.com/jose-guilherme93/dyarium/commit/e1d8337931bb008a42af868a1b60aa45fddac336))
* **web:** separa o IndexedDB do SQLite do cache do app ([569889c](https://github.com/jose-guilherme93/dyarium/commit/569889c0213f30274f673d7e967f7a043dac4b6b))

## [0.7.1](https://github.com/jose-guilherme93/dyarium/compare/v0.7.0...v0.7.1) (2026-11-25)


### Bug Fixes

* **deploy:** compila llama-server sem baixar a Web UI ([470637d](https://github.com/jose-guilherme93/dyarium/commit/470637d7cd7ec75e541df82ae5ae6fa1a7e782c3))
* **deploy:** compila llama-server sem baixar a Web UI ([05bdec3](https://github.com/jose-guilherme93/dyarium/commit/05bdec3cf9f3dbae418ddb51bdc4fbb8b2d58169))

## [0.7.0](https://github.com/jose-guilherme93/dyarium/compare/v0.6.0...v0.7.0) (2026-11-25)


### Features

* **analise:** memoria de curadoria no prompt do servidor ([b1d90bd](https://github.com/jose-guilherme93/dyarium/commit/b1d90bd9dbbcc992a0fa13a2c30bed7d4de91ba8))
* **api:** libera CORS opcional para importar de outra origem ([68bd538](https://github.com/jose-guilherme93/dyarium/commit/68bd5383ea18edbccf2bd431efb0e133f2d1f6a9))
* **app:** calendario das notas ([cba34b0](https://github.com/jose-guilherme93/dyarium/commit/cba34b084d14b9554f217bdd177e4ade791c51fd))
* **app:** curadoria de entidades no nucleo e no banco local ([646c387](https://github.com/jose-guilherme93/dyarium/commit/646c3877d1460cd1a4eb65ab35f8013185f03a7a))
* **app:** importacao mostra progresso e recusa acima do teto ([420bf10](https://github.com/jose-guilherme93/dyarium/commit/420bf10f13387b97852064755726a3a7fe9b4100))
* **app:** le e escreve tabela markdown no corpo da nota ([5f2c24f](https://github.com/jose-guilherme93/dyarium/commit/5f2c24f1bdd214fd729aa0170c4f6d43de26cabe))
* **app:** mapa assenta so as bolas novas ao trocar o recorte ([1d65c45](https://github.com/jose-guilherme93/dyarium/commit/1d65c459ddf175374d35257a9345e9d4500d47e9))
* **app:** menu de curadoria, edicao e memoria de entidades ([78eaa0d](https://github.com/jose-guilherme93/dyarium/commit/78eaa0dedc7f98900866a21f53d0578f86be28b2))
* **app:** opcoes viram indice denso com estado a vista ([58dc8f8](https://github.com/jose-guilherme93/dyarium/commit/58dc8f8ede2a5f1cdaae52d280eb25cbd984f196))
* **app:** processamento por etapa, provedores e transcricao confiavel ([43ca97f](https://github.com/jose-guilherme93/dyarium/commit/43ca97f64a0c85d4ff91e7fec1bbc6183535799f))
* **app:** resumo por projeto e detalhes recolhiveis no caderno mcp ([65223d5](https://github.com/jose-guilherme93/dyarium/commit/65223d56f6ec80dbd7dc0a96f5058cb68852fc2b))
* **app:** tela Projetos e tabela nativa na nota ([f7774d5](https://github.com/jose-guilherme93/dyarium/commit/f7774d5f9e235c97ae5e1c084813a91431e434e7))
* **app:** traz o icon da entry no sync local ([a3297ee](https://github.com/jose-guilherme93/dyarium/commit/a3297ee446d66ec345f409b31b7db88e322e55a0))
* **app:** unifica as datas e move a explicacao do backup para uma folha ([e6f129f](https://github.com/jose-guilherme93/dyarium/commit/e6f129f83d1bde6a81c82265dc7796f74b7bf15a))
* **backup:** manifesto v3 leva analises, mapa e marcadores de sync ([6cbf183](https://github.com/jose-guilherme93/dyarium/commit/6cbf183c4f661ce0d0623b27c80974ab254c4852))
* **core:** nucleo guarda capitulo, ritmo de escrita e referencias ([a9c9730](https://github.com/jose-guilherme93/dyarium/commit/a9c97300965ec1d5384568aa903d64b8fb38e759))
* **curadoria:** rejeicoes, rotulo e tipo de entidade no servidor ([ba2c873](https://github.com/jose-guilherme93/dyarium/commit/ba2c873560bdc70291be6803ca4dbf877663d29a))
* **design:** icone, marca de estado, onda e saudacao ([8cc573e](https://github.com/jose-guilherme93/dyarium/commit/8cc573ec3d04b01992187defe1ce9a1d479a82b7))
* **design:** marca do dyarium e papel de cor "dev" na paleta ([1fe01d1](https://github.com/jose-guilherme93/dyarium/commit/1fe01d1fbd9bc5cd4f815a01e06610df980e2bc7))
* **design:** primitivas de interface no dashboard ([62183c4](https://github.com/jose-guilherme93/dyarium/commit/62183c49b77c160be661585b141f9a81173758c8))
* **design:** primitivas e Schibsted Grotesk no app ([b115507](https://github.com/jose-guilherme93/dyarium/commit/b1155070d9911391d0ee4da7cbbc41913bfd9ed2))
* **design:** tela de especime das primitivas, so em desenvolvimento ([fcb23cc](https://github.com/jose-guilherme93/dyarium/commit/fcb23ccc06f4bcd1f9b454d5f8cd605a30482d1e))
* **design:** tokens de icone, arvore e grafico ([f3e6b73](https://github.com/jose-guilherme93/dyarium/commit/f3e6b730ddd7eb820811de3d1068276416a99faa))
* **design:** tokens e galeria gerados de docs/design/tokens.json ([da0ae8d](https://github.com/jose-guilherme93/dyarium/commit/da0ae8ddc3f7372e84e9e4e6f9008e249f91d9f3))
* **design:** tokens v2, icones e galeria do sistema ([22e6bdb](https://github.com/jose-guilherme93/dyarium/commit/22e6bdb26efa89ad0f812041f77b9232a3b8c3d8))
* **entries:** adiciona o campo icon na entry ([208e501](https://github.com/jose-guilherme93/dyarium/commit/208e5015a32ae9f531af6a960c87c4f98c5fc1c1))
* **map:** fisica de forcas propria, com arrasto e colisao ([2258af5](https://github.com/jose-guilherme93/dyarium/commit/2258af5f7a0222eb3f55f2171ff59a21660a4c66))
* **map:** painel da entidade em paginas de trechos ([6cdc8cf](https://github.com/jose-guilherme93/dyarium/commit/6cdc8cf6141e543b54ebcc4cd4bb56ecc6f92e78))
* **map:** previa da entidade so com as relacoes, com nomes ([7dd56aa](https://github.com/jose-guilherme93/dyarium/commit/7dd56aa44bd03c6bccf39946e600e7f36bdc725a))
* **map:** tres camadas e esqueletos ao abrir um no ([da59a1d](https://github.com/jose-guilherme93/dyarium/commit/da59a1dd08829ab7e8430bdd1427168cb488fd9c))
* **mcp:** configuracoes do servidor e listagem de projetos ([5e54370](https://github.com/jose-guilherme93/dyarium/commit/5e54370e6b5a9982273c287c7af128e0e67e10bd))
* **mcp:** grava fence dyarium-json em cada bloco de resumo ([26305e9](https://github.com/jose-guilherme93/dyarium/commit/26305e91a6611dbe6f01476722f6a9462420c2ca))
* **mcp:** nivel de resumo por projeto na API e no sync ([ffdfea2](https://github.com/jose-guilherme93/dyarium/commit/ffdfea211bf894cac3d246dce9a3d5a2873a0e52))
* **mcp:** registra sessao por pasta com nota por sessao ([8cc493f](https://github.com/jose-guilherme93/dyarium/commit/8cc493ffadc7558f09312f3b9c6a2e9318dd5a2d))
* **mcp:** servidor de resumo de projetos no caderno Projetos ([3575cc5](https://github.com/jose-guilherme93/dyarium/commit/3575cc5b1f196203cdd440146497da50b71fb0d8))
* **mobile:** abertura rapida e anexos sob demanda ([b60182f](https://github.com/jose-guilherme93/dyarium/commit/b60182f50c23440b0cf97176e8794074f9a7de23))
* **mobile:** arvore de projetos com graficos por dia ([69aeb1c](https://github.com/jose-guilherme93/dyarium/commit/69aeb1ccf2b6095742a42f8f7236683151bdd563))
* **mobile:** cofre e login do Google Drive ([3068e69](https://github.com/jose-guilherme93/dyarium/commit/3068e69d8aee265d6d67318f3118e72ce6ecbb1c))
* **mobile:** conta Google, perfil e tipografia do sistema ([00d185b](https://github.com/jose-guilherme93/dyarium/commit/00d185bc1f3c7579e08542de6eb9269c6e0a7bb8))
* **mobile:** detalhe da entidade com grafo focado e margem no topo ([19dfb0f](https://github.com/jose-guilherme93/dyarium/commit/19dfb0f1103b5e6e09cbe0b68b86cf0b6cc531a3))
* **mobile:** detalhe da entidade em tela propria ao clicar no grafo ([d8f08a4](https://github.com/jose-guilherme93/dyarium/commit/d8f08a45f34899fabf4e48391225647ddc6ea8f4))
* **mobile:** development client instala como "dyarium - dev" ([6e1a7e9](https://github.com/jose-guilherme93/dyarium/commit/6e1a7e9002beefaa3454b298e04630b669568be6))
* **mobile:** diagnostico anonimo com opt-out ([6be9250](https://github.com/jose-guilherme93/dyarium/commit/6be92504dcf01e124fee02c00c154670c8dbdd4c))
* **mobile:** folha do mapa recolhe ao voltar da bola ([4f5214a](https://github.com/jose-guilherme93/dyarium/commit/4f5214a97b2f5dd8a212df8f99916b29b5e360f7))
* **mobile:** grafo estático na tela de detalhe e interactive prop ([ebe8504](https://github.com/jose-guilherme93/dyarium/commit/ebe8504bc6c08f2abf126e89a744d678e4c81749))
* **mobile:** gravacao, relogio e pecas da home sobre os tokens ([6371b48](https://github.com/jose-guilherme93/dyarium/commit/6371b4830057d246a82cd1ba39fdc1bc6705b621))
* **mobile:** liga o Sentry no build do app ([be6a93c](https://github.com/jose-guilherme93/dyarium/commit/be6a93c8c0a027566688532bafe85789c2486110))
* **mobile:** livros e capitulos no app, com sync dos metadados ([f0a420b](https://github.com/jose-guilherme93/dyarium/commit/f0a420b7a49536ff6249421bdfe933e1a0fbc285))
* **mobile:** mapa em Skia, substitui SVG por renderizacao GPU ([a7996e6](https://github.com/jose-guilherme93/dyarium/commit/a7996e6c853a7fe80c34e095bf43181420f409aa))
* **mobile:** paleta pigmentada do mapa, paridade com o web ([9ea7331](https://github.com/jose-guilherme93/dyarium/commit/9ea733143771ccddd21aa1c05ce6ce54d12b386f))
* **mobile:** recentes e home sobre os tokens ([9eb647e](https://github.com/jose-guilherme93/dyarium/commit/9eb647e2daa34103ef9654836377b0317a132265))
* **mobile:** retrato v2 no Drive, uniao e sair apaga o cache ([86c3e6b](https://github.com/jose-guilherme93/dyarium/commit/86c3e6be088426faf13b4b5438f41b17453fa941))
* **mobile:** rótulos do mapa mostram nome inteiro ou nada ([0c1e60d](https://github.com/jose-guilherme93/dyarium/commit/0c1e60d853a94f988f803bdfd5600fb9dad09825))
* **mobile:** rotulos do mapa sempre abaixo da bola ([d03eb63](https://github.com/jose-guilherme93/dyarium/commit/d03eb63d859fc09795b9c572672fc25ca09008bc))
* **mobile:** tela do livro e capitulo em paginas ([90f6ae4](https://github.com/jose-guilherme93/dyarium/commit/90f6ae43eb151e033208e89995f64461f8a6a5f6))
* **mobile:** telas do Drive e reconexao ([1eb4dac](https://github.com/jose-guilherme93/dyarium/commit/1eb4dac748267a40913c2f8ef214c5a8d6ebcf07))
* **mobile:** tema usa ícone de quebra-cabeca nas bolas do grafo ([907dbe9](https://github.com/jose-guilherme93/dyarium/commit/907dbe9edea3e39d09dfca84d41e6355ed1dfec9))
* **projetos:** parser de sessao v2 e arvore compartilhada ([27d5904](https://github.com/jose-guilherme93/dyarium/commit/27d590491072fc22eb0849e4f5e696309b8d5c40))
* **web:** abrir o cofre do Drive com etapas ([2cd34fc](https://github.com/jose-guilherme93/dyarium/commit/2cd34fc8feee91d8019f9fdb968d4449d49fa884))
* **web:** adiciona interruptor de diagnostico nas configuracoes ([3c6a6f8](https://github.com/jose-guilherme93/dyarium/commit/3c6a6f850eaabebf5521a98d4febc26d76b4d3da))
* **web:** analise da nota pelo provedor configurado no cofre local ([8c32340](https://github.com/jose-guilherme93/dyarium/commit/8c323400e32645aac5d83786cec42215bdda1f66))
* **web:** animacao big bang e zoom suave no mapa de relacoes ([d6912d8](https://github.com/jose-guilherme93/dyarium/commit/d6912d84ceb5f67b4e55299ab124119051693979))
* **web:** arvore de projetos e nota de sessao ([abc6c28](https://github.com/jose-guilherme93/dyarium/commit/abc6c28ba8f8441894c84e027839dcad1f346bdf))
* **web:** audio local grava, toca e transcreve no navegador ([d555eb3](https://github.com/jose-guilherme93/dyarium/commit/d555eb36ed4326294858e5b2b486808bcb2fc5a9))
* **web:** backup automatico do cofre na pasta escolhida ([051f01e](https://github.com/jose-guilherme93/dyarium/commit/051f01e21cbebd461c0f9e2a9dd7699c9307714e))
* **web:** backup em arquivo para navegador sem pasta ([e8567ab](https://github.com/jose-guilherme93/dyarium/commit/e8567ab244f64467894cb213fced9746d1f1740f))
* **web:** banco local no navegador com wa-sqlite em worker ([6bd5737](https://github.com/jose-guilherme93/dyarium/commit/6bd5737b521865b52ea1b12977cba7aa3a326f2a))
* **web:** build de desenvolvimento assina "dyarium - dev" em laranja ([9b2b858](https://github.com/jose-guilherme93/dyarium/commit/9b2b85865536fb9c8cce50e07f58261c9798922a))
* **web:** caderno e livro gravam no cofre local ([8b40129](https://github.com/jose-guilherme93/dyarium/commit/8b401293975fd9266403077009987bba54c3a210))
* **web:** calendario das notas ([8e28629](https://github.com/jose-guilherme93/dyarium/commit/8e28629e5402e387a101730aae0e2f8a030fa0dc))
* **web:** catalogo de modelos da configuracao ([72cfd30](https://github.com/jose-guilherme93/dyarium/commit/72cfd30e852600b981fe7155a3f027899e75d484))
* **web:** cofre com codigo de recuperacao e backup cifrado ([9407fbd](https://github.com/jose-guilherme93/dyarium/commit/9407fbd437c618d85d9d8a18e6a4caaa274fa8ba))
* **web:** cofre em pasta por tipo de caderno, cifrado e incremental ([c762995](https://github.com/jose-guilherme93/dyarium/commit/c7629951f1609a19bf6706017c6d4c1413df6f39))
* **web:** cofre no Google Drive como pasta ([714882f](https://github.com/jose-guilherme93/dyarium/commit/714882f9ee81c9d62a73a3e82ec8886a724e03b1))
* **web:** configuracao de projetos mcp e layout das configuracoes ([b225fba](https://github.com/jose-guilherme93/dyarium/commit/b225fba44ef4952eaf7c07aac36755b48677c4bb))
* **web:** configuracoes sobre os tokens com menu horizontal ([a7e90b4](https://github.com/jose-guilherme93/dyarium/commit/a7e90b470b1766d4c5ce6ef039c3dc44f7a6d492))
* **web:** conta Google, casca com trilho e abas de notas ([f56bf2e](https://github.com/jose-guilherme93/dyarium/commit/f56bf2e9f9f4bb9673cf486224a8aa946f168905))
* **web:** conta unida ao Drive e sair apaga o cache local ([39fd922](https://github.com/jose-guilherme93/dyarium/commit/39fd922deb20f407bb82eaddff189613cf4a5585))
* **web:** curadoria de entidades no mapa e na memoria ([a2c13be](https://github.com/jose-guilherme93/dyarium/commit/a2c13beb74fa528a1dd42e75d0c72b670c631704))
* **web:** detalhes recolhiveis e caderno mcp ([7bce57c](https://github.com/jose-guilherme93/dyarium/commit/7bce57cb7fd09a2923266c3ba76fcc0d9165b6a6))
* **web:** envia source maps do build ao Sentry ([f2534c7](https://github.com/jose-guilherme93/dyarium/commit/f2534c73c464e0ec0ab17e2f8a988e387d124797))
* **web:** gravacao mostra o percentual do envio ([1921ce0](https://github.com/jose-guilherme93/dyarium/commit/1921ce05474fe444edd974e0193bf35690ed9cb5))
* **web:** icones de atualizacao, usuario e onda ([26475fd](https://github.com/jose-guilherme93/dyarium/commit/26475fdba84a28b67f971166f289a2f185895603))
* **web:** imagem da nota no cofre local ([c3a1493](https://github.com/jose-guilherme93/dyarium/commit/c3a1493abaa0cb3ac41c264b1f83b5fed1cd2908))
* **web:** importa o acervo de uma instancia self-hosted ([5fbbdd6](https://github.com/jose-guilherme93/dyarium/commit/5fbbdd61c2ccd7dfd140e6e60177c77ff817a214))
* **web:** importar do servidor em segundo plano ([8c1fc45](https://github.com/jose-guilherme93/dyarium/commit/8c1fc4511c4ef20833a6c12600874f94743c6702))
* **web:** inicio com saudacao e analise estatica ([a1fe948](https://github.com/jose-guilherme93/dyarium/commit/a1fe948b2a7f99614b458a087fe30c28c75323d5))
* **web:** interface roda sem servidor, no cofre do navegador ([fc86461](https://github.com/jose-guilherme93/dyarium/commit/fc864618fb8b26457c2b65795b1387c662100ecc))
* **web:** itens com busca, filtro e personalizar em icones ([e6b4087](https://github.com/jose-guilherme93/dyarium/commit/e6b4087374515dae6f31789bd2b67cae4f49bd9a))
* **web:** liga o dashboard no Sentry ([cdd6390](https://github.com/jose-guilherme93/dyarium/commit/cdd6390615c10cbba218b7ca04e6dfd8521ee320))
* **web:** livro com campos avancados e capitulo que salva offline ([6417df1](https://github.com/jose-guilherme93/dyarium/commit/6417df1ca61e5007de8a8e776b69d165c1ce7013))
* **web:** mapa pelas analises locais ([e8c58b0](https://github.com/jose-guilherme93/dyarium/commit/e8c58b090ae86da6272078b022c07d5c97382796))
* **web:** menu novo com submenu no seletor de caderno ([5ee2c68](https://github.com/jose-guilherme93/dyarium/commit/5ee2c682f470693bf3cec39a966ea6d67d7cdc8f))
* **web:** metricas calculadas sobre as notas locais ([b0dde0f](https://github.com/jose-guilherme93/dyarium/commit/b0dde0fd6f6d301bfa0b0a4c7fe0bc7eb70c6394))
* **web:** modo escritor completo no cofre local ([4deaed8](https://github.com/jose-guilherme93/dyarium/commit/4deaed83b31d968f9a1f5def512762a56d1f8998))
* **web:** painel /admin, cofre na nuvem e lista limpa ([d895409](https://github.com/jose-guilherme93/dyarium/commit/d895409242a8a32e3b8e9a2a147e40ff07ba97db))
* **web:** primeira tela apresenta o produto e pergunta onde o cofre mora ([98cb126](https://github.com/jose-guilherme93/dyarium/commit/98cb126887f24e3492495febf5ba87723d93c2fe))
* **web:** projetos na lista da esquerda, sem chip na barra ([861f3b5](https://github.com/jose-guilherme93/dyarium/commit/861f3b5edefcecc20bcb7be347308e68dd05ea92))
* **web:** provedor e ajustes ficam guardados no cofre ([18c943c](https://github.com/jose-guilherme93/dyarium/commit/18c943cca2661439630eda58b1dbacee6e0b180c))
* **web:** redimensiona as colunas da tabela de itens ([71c898b](https://github.com/jose-guilherme93/dyarium/commit/71c898bc5d1dd2f898291f4fc5ee260a4a3a2342))
* **web:** renomear caderno padrao para Notas recentes e adicionar ordenacao ([1074694](https://github.com/jose-guilherme93/dyarium/commit/107469460a4904af535a40166c86f968d711eb24))
* **web:** retratos do cofre em backup.enc e state.enc ([6ee0e71](https://github.com/jose-guilherme93/dyarium/commit/6ee0e711b7ee0ea438286c75f9d27df033c4cc47))
* **web:** secao do cofre nas configuracoes ([c639922](https://github.com/jose-guilherme93/dyarium/commit/c6399228355708763cc333ec29a44762310977e3))
* **web:** superficie Projetos com itens e projetos ([60d0e32](https://github.com/jose-guilherme93/dyarium/commit/60d0e32e77eee7561fe13935c1e451ef0955b0d0))
* **web:** tabela de itens larga e customizavel ([7a6995f](https://github.com/jose-guilherme93/dyarium/commit/7a6995fa7f2e63bc3b6e99a7217a90098ae4c277))
* **web:** transcricao por provedor quando o motor nao acompanha o build ([8f61c30](https://github.com/jose-guilherme93/dyarium/commit/8f61c30178a6b288b2f965c28c831662332a71e3))
* **web:** trava de conta, abertura rapida e abas explicitas ([c6462e8](https://github.com/jose-guilherme93/dyarium/commit/c6462e85a902971a299e8772cab3626c45d94343))


### Bug Fixes

* **analysis:** aplica nomes canonicos e rejeicoes na nota ([2dcff05](https://github.com/jose-guilherme93/dyarium/commit/2dcff05d86ec3df37d4ed7084c66138c2c4ed65d))
* **api:** erro 500 devolve mensagem generica e o detalhe vai para o log ([c21bfe3](https://github.com/jose-guilherme93/dyarium/commit/c21bfe36a479347d84be0b348b9cbb06cbe760df))
* **app:** bloqueia modelo de analise que nao cabe na RAM ([10c9629](https://github.com/jose-guilherme93/dyarium/commit/10c962969fd99f6656e68619ffca3ad87ceb9a00))
* **app:** card de audio para de mudar de altura entre estados ([25fc57b](https://github.com/jose-guilherme93/dyarium/commit/25fc57beed0bf821f463ff26cba095081b565402))
* **app:** completa mergeEntitiesInto e o teste de analise ([5f40c77](https://github.com/jose-guilherme93/dyarium/commit/5f40c77f20c0bb91d2cd2c537b43b3e3e045a3c3))
* **app:** completa tipos e estilos da memoria do mapa ([2278150](https://github.com/jose-guilherme93/dyarium/commit/22781502f278954714a5c9e0d4cfd3221e11fa1c))
* **app:** copia audio compartilhado vindo de content:// ([c861e7f](https://github.com/jose-guilherme93/dyarium/commit/c861e7f2f1b36047218ea0d00b1d909abb3b0d72))
* **app:** fecha a tag do botao de editar entidade no mapa ([074685a](https://github.com/jose-guilherme93/dyarium/commit/074685ad23d024c2e25e8ee35251636018bd3314))
* **app:** fila de envio para de retentar a cada 15 s sem servidor ([847575c](https://github.com/jose-guilherme93/dyarium/commit/847575c433b7f3bbdbe1542d82df02b6d9e8e08f))
* **app:** mapa com cabecalho na area segura e aba Humor de verdade ([72b202c](https://github.com/jose-guilherme93/dyarium/commit/72b202cc90980f2fe316058a2397f8afc1378f68))
* **app:** modelo baixado dispensa o interruptor da etapa ([aa7c40b](https://github.com/jose-guilherme93/dyarium/commit/aa7c40bc6356cbd5b6f9cd164bf03d2952936b30))
* **app:** nao derruba o Painel quando a analise nao tem resumo ([cfeb975](https://github.com/jose-guilherme93/dyarium/commit/cfeb975b66073c5f71f4f7968e7580bdc34f74f5))
* **app:** ordena as notas pela data do evento ([03c43bc](https://github.com/jose-guilherme93/dyarium/commit/03c43bca727e6cb2b8b601efb00fa926445bc29a))
* **app:** preferencias locais saem do cofre para o SQLite ([503be02](https://github.com/jose-guilherme93/dyarium/commit/503be02f5d87fb31bbd013bea959ef3faf043353))
* **app:** reaplica o HTML rico no Android ao abrir a nota ([496160a](https://github.com/jose-guilherme93/dyarium/commit/496160a888bb6361bbcd4cb303a73d5058f2382a))
* **app:** seek sobrevive a troca de fonte do player ([e1e8182](https://github.com/jose-guilherme93/dyarium/commit/e1e8182bed88f0bae1067c834cd21035be0ee5e0))
* **app:** tira a transcricao do laco infinito e deixa o botao resolver ([9a903fe](https://github.com/jose-guilherme93/dyarium/commit/9a903fe30afc6fb364877c94ce5ca48c499f1c21))
* **app:** traz summary_detail do servidor no pull ([0e18b2e](https://github.com/jose-guilherme93/dyarium/commit/0e18b2e91de6e6b0bf13d78ef07f3409cba84f19))
* **backup:** restauracao recusa caminho no manifesto e entidade invalida ([e5e3025](https://github.com/jose-guilherme93/dyarium/commit/e5e3025c5e76eccf0988d487979a16f8f89c13ca))
* conclui pendencias de analise, backup, integridade e mapa ([00b802c](https://github.com/jose-guilherme93/dyarium/commit/00b802c7f1d14f1dd597f19700b87178f995528c))
* **map:** nao reler a biblioteca nem derivar a cada abertura ([40dde89](https://github.com/jose-guilherme93/dyarium/commit/40dde8980ed2278e40a78a453fff4d91959e61fa))
* **mobile:** corrige grafo no detalhe e travamento de transcrição ([c88310e](https://github.com/jose-guilherme93/dyarium/commit/c88310e70aa78375b3f90110c781f56b69a981fd))
* **mobile:** derivacao do mapa nao depende de runAfterInteractions ([77306ba](https://github.com/jose-guilherme93/dyarium/commit/77306babb2dda9cc961cd88040b699fda19c34fe))
* **mobile:** detalhe da entidade com grafo visível e sem FlatList aninhado ([2cd3dd3](https://github.com/jose-guilherme93/dyarium/commit/2cd3dd3b5aec001b5f11938d723e156635d141b1))
* **mobile:** detalhe da entidade com humor primeiro e grafo no final ([3709a17](https://github.com/jose-guilherme93/dyarium/commit/3709a17bd45fa760f0ddc606c95b6330b1e82f58))
* **mobile:** detalhe da entidade com margem no topo e grafo visível ([f047dda](https://github.com/jose-guilherme93/dyarium/commit/f047ddadbcfa390931e79feaa5514c963da4adc1))
* **mobile:** folha nao muda o espaco do grafo ao abrir relacao ([369cafa](https://github.com/jose-guilherme93/dyarium/commit/369cafacaee834479d93ed7d57a963f06d07d759))
* **mobile:** garante que o grafo apareça no final da tela de detalhe ([490dadf](https://github.com/jose-guilherme93/dyarium/commit/490dadf61897f1946c96f4ea2fe7fc23c1fb5a50))
* **mobile:** garante que o grafo apareça no final da tela de detalhe da entidade ([459f0b9](https://github.com/jose-guilherme93/dyarium/commit/459f0b90636d2531da5342cecb3bfc897adb8824))
* **mobile:** grafo da relacao aparece como ultima secao da tela ([0db810c](https://github.com/jose-guilherme93/dyarium/commit/0db810c9508344a4420e8b60631df3cd37de8a81))
* **mobile:** humor aparece primeiro na tela de detalhe do grafo ([ed51dc1](https://github.com/jose-guilherme93/dyarium/commit/ed51dc121b3d2fd5454c8ec8de471f6778e7b847))
* **mobile:** labelWidth marca worklet para rodar na thread de UI ([68017e3](https://github.com/jose-guilherme93/dyarium/commit/68017e355535928d5774709de5ebc2a9eddb59d8))
* **mobile:** leituras de UI nao travam esperando o pull do banco ([0969e48](https://github.com/jose-guilherme93/dyarium/commit/0969e48c9bcd83d38ffe6aad0cff95aa4290d598))
* **mobile:** loading progressivo na tela de detalhe do grafo ([ed452a0](https://github.com/jose-guilherme93/dyarium/commit/ed452a0843e4d52606c18868f172bcf22516ed3e))
* **mobile:** tema usa uma peca de quebra-cabeca no icone da bola do grafo ([b15774c](https://github.com/jose-guilherme93/dyarium/commit/b15774c7c851c1800ea26d06011f2b0c32483c26))
* **mobile:** tira a faixa do Drive do commit de docs ([065c58b](https://github.com/jose-guilherme93/dyarium/commit/065c58bd539233362a91c2ff2ba687fc34b68b2f))
* **mobile:** vincula nota restaurada do Drive ao servidor ([c728b3e](https://github.com/jose-guilherme93/dyarium/commit/c728b3ec295276f7c03d8c6215573c52f8d46107))
* **sync:** reassert so enfileira nota recriada e troca apenas o que falta ([d7e0300](https://github.com/jose-guilherme93/dyarium/commit/d7e0300278bfca913bd755bdea12d62a46247a45))
* **web:** aviso de erro se distingue e o botao de ordenar fala a mesma lingua ([3cf0330](https://github.com/jose-guilherme93/dyarium/commit/3cf0330daa5c09f62c8f51d4920baef9a9497c77))
* **web:** aviso de offline reserva a propria altura ([6a50f70](https://github.com/jose-guilherme93/dyarium/commit/6a50f7076412b694108454eb67d3a59a76b9b243))
* **web:** build hospedado volta a caber no limite de asset do Cloudflare ([043733b](https://github.com/jose-guilherme93/dyarium/commit/043733bacff096906eb48640808aad4d5e317f03))
* **web:** chips de kind nao encolhem ao abrir a busca ([c415c10](https://github.com/jose-guilherme93/dyarium/commit/c415c1018b2a18c3f99f4d8827fd14348452786d))
* **web:** comentario CSS matava a regra do painel da nota do projeto ([1cff06b](https://github.com/jose-guilherme93/dyarium/commit/1cff06bb4de157d46e4217a8a93ac06d082516ac))
* **web:** corrigir layout do dashboard e adicionar fade-in ao mapa ([950044f](https://github.com/jose-guilherme93/dyarium/commit/950044f20af95a41e74a5bf1809e0513f58b1239))
* **web:** declara o e-mail da conta na privacidade ([315ab89](https://github.com/jose-guilherme93/dyarium/commit/315ab895284a427383cf89f9359e9b224e300967))
* **web:** destrava o build sem o prop de contagem do livro ([d1c5b78](https://github.com/jose-guilherme93/dyarium/commit/d1c5b784017b492c2466e62e465f34c6b51a744b))
* **web:** editor do mapa nao fecha ao receber foco de uma nota ([f360aed](https://github.com/jose-guilherme93/dyarium/commit/f360aedc53ec5b3577fd6be6f44668007eff5430))
* **web:** estado vazio do mapa nao cobre mais o no central ([325eda3](https://github.com/jose-guilherme93/dyarium/commit/325eda306f25e017aa4fd9098a30ca8d059b57f5))
* **web:** explica por que a importacao nao alcanca o servidor ([580da40](https://github.com/jose-guilherme93/dyarium/commit/580da40fb7d64bac6a9e0516845c8213a1b1e7d8))
* **web:** foco preso no dialogo de importacao do Notion ([27fa659](https://github.com/jose-guilherme93/dyarium/commit/27fa6596aab2180cdae3f0fd77138e539aa4f9bd))
* **web:** graficos de estatisticas nao estouram mais a pagina ([9cf5a7e](https://github.com/jose-guilherme93/dyarium/commit/9cf5a7ec0ecc7c66d74e862e0ba2ee2cc6a52220))
* **web:** guias da arvore de projetos e seta de expansao ([38339ca](https://github.com/jose-guilherme93/dyarium/commit/38339cade23f7cea1658ab1f1cc20ced4ab3fa01))
* **web:** import do Notion volta a gravar o titulo da pagina ([bee53ee](https://github.com/jose-guilherme93/dyarium/commit/bee53ee155c21a1c97e2b1d4beb333596e4ba257))
* **web:** linha da nota nao mostra a previa duas vezes ([dada857](https://github.com/jose-guilherme93/dyarium/commit/dada8573cbb86c185adbbba6bb421dc3104df14b))
* **web:** ordena as notas pela data do evento ([a52ffa5](https://github.com/jose-guilherme93/dyarium/commit/a52ffa52bf6ff96ca550ad07aae32165f984cea2))
* **web:** permitir injetar data atual em pace para testes ([567bb48](https://github.com/jose-guilherme93/dyarium/commit/567bb48493b1bc1d6d9be9e34d21f6b49e2b8226))
* **web:** permitir selecao multipla de notas para arquivar e apagar ([db66236](https://github.com/jose-guilherme93/dyarium/commit/db6623610f6447d3f44184e2bf4dd1714f05f22f))
* **web:** pilulas de palavra longa nao estouram mais o cartao ([edf6969](https://github.com/jose-guilherme93/dyarium/commit/edf6969dbe66c756ab03c10028dbd269375a478a))
* **web:** popup do Google e CORS no desenvolvimento ([c289098](https://github.com/jose-guilherme93/dyarium/commit/c28909837bfb496176cb14b95d83cf9f4699e0ee))
* **web:** preservar digitacao ao sair da nota (flush no unmount) ([164b494](https://github.com/jose-guilherme93/dyarium/commit/164b4946701cb63809eb30cf2bfd1d0044d5538c))
* **web:** privacidade fala do que nao coletamos e nao cita o painel ([1cc12b1](https://github.com/jose-guilherme93/dyarium/commit/1cc12b1449a8f272527d271ac2de9bba184ab7f3))
* **web:** re-sela o retrato do cofre a cada sincronizacao ([bd8a266](https://github.com/jose-guilherme93/dyarium/commit/bd8a266ed9568cd2c20673462d689ac2ed8a30a0))
* **web:** redimensionar coluna acompanha o cursor e vale na Item ([3ea691f](https://github.com/jose-guilherme93/dyarium/commit/3ea691f18b7ca588a3611096aa6c730f4638e571))
* **web:** remove o _redirects que conflita com o SPA do Workers ([a79c197](https://github.com/jose-guilherme93/dyarium/commit/a79c197fe1f8ccc33e2534cb4391a135f9ce5a9e))
* **web:** sem servidor, leitura vazia em vez de erro de JSON ([c87758f](https://github.com/jose-guilherme93/dyarium/commit/c87758f67abfd2732257b350f55b4eba59e281d8))
* **web:** so destrava em silencio quando a foto ja esta em cache ([dc01b08](https://github.com/jose-guilherme93/dyarium/commit/dc01b08d2719bf449f71c710cea0dfd867587782))
* **web:** tabela de itens preenche a altura da area util ([1185c72](https://github.com/jose-guilherme93/dyarium/commit/1185c726f9b8365eca07c7ebb7bc6764f5fa637a))
* **web:** tipo do teste de details ([63b9c65](https://github.com/jose-guilherme93/dyarium/commit/63b9c653248d80a0da3ab295ec46cf5e030103c1))
* **worker:** motivo de falha na transcricao nao repassa texto de banco ([44cd5ce](https://github.com/jose-guilherme93/dyarium/commit/44cd5cef1ea07d6e6af5d66e4e0de2374046e474))


### Performance Improvements

* **app:** concatenacao de audio cede a thread a cada 8 MiB ([8de4b7e](https://github.com/jose-guilherme93/dyarium/commit/8de4b7e39661e0585258af37388e6dacc4bfa5a1))
* **app:** parar a gravacao navega antes de anexar o audio ([d8ad3c9](https://github.com/jose-guilherme93/dyarium/commit/d8ad3c905d70997cfca84c96a46306f1bcb89c81))
* **app:** progresso do upload grava so quando o percentual muda ([33ed856](https://github.com/jose-guilherme93/dyarium/commit/33ed856fdedd5ec6e2420657651de5a752bd6e2c))
* **app:** rotacao de segmento reabre o microfone antes de gravar no banco ([a331744](https://github.com/jose-guilherme93/dyarium/commit/a3317448515c96de9675da0a1e62090c30f4013d))
* **app:** sincroniza o boot em serie e cacheia a biblioteca ([160b5b6](https://github.com/jose-guilherme93/dyarium/commit/160b5b654c3051b02580a6190c490a0afad22e9f))
* **ingest:** complete nao decifra duas vezes nem segura a resposta ([47a5cd3](https://github.com/jose-guilherme93/dyarium/commit/47a5cd3b3c7bdf324bf8a543e94f071a69d2566b))
* **map:** leitura da biblioteca em uma linha JSON e recorte em cache ([9babe31](https://github.com/jose-guilherme93/dyarium/commit/9babe3171aec1f2683cbdac4d96bd81a86acca7f))
* **map:** tira a hidratacao de painel que ninguem exibia ([c8e0e94](https://github.com/jose-guilherme93/dyarium/commit/c8e0e94baf8f4a1a1eb368c6b85a2fb14fa0cf1a))
* **map:** zoom so de camera e nomes em pixels de tela ([8ec4e39](https://github.com/jose-guilherme93/dyarium/commit/8ec4e39db1e143e29276cae938d610808bcadb29))
* **mobile:** desenha arestas e nós diretamente no Skia sem converter SVG ([193c72d](https://github.com/jose-guilherme93/dyarium/commit/193c72ddecbfd82e8ea5f8a5050cd907fdce38f8))

## [0.6.0](https://github.com/jose-guilherme93/dyarium/compare/v0.5.1...v0.6.0) (2026-11-01)


### Features

* **analise:** deriva entidades com a mesma regra nos dois lados ([08d8b74](https://github.com/jose-guilherme93/dyarium/commit/08d8b74854d2ffd8d4bb80e1cbd2737fce510dbc))
* **api:** folha, ritmo, fontes e capa do modo escritor ([d92a836](https://github.com/jose-guilherme93/dyarium/commit/d92a8360f63d8644ed83460880e92e9583e8a407))
* **entities:** expoe updated_at, aliases e owner_aliases ([f9badad](https://github.com/jose-guilherme93/dyarium/commit/f9badad5501c32166f2000bb750364b6bcb3a8b4))
* **mobile:** a camera voa ate a bola escolhida ([2ccbba4](https://github.com/jose-guilherme93/dyarium/commit/2ccbba42a4f31ed7e682c55b24f0c3ccc887658d))
* **mobile:** a ligacao nao tem cor, a grossura mostra a proximidade ([3c106a8](https://github.com/jose-guilherme93/dyarium/commit/3c106a8bb20730b81816d653e2fee906c5f745da))
* **mobile:** abrir uma bola escurece a cena e volta sem piscar ([bcfceb7](https://github.com/jose-guilherme93/dyarium/commit/bcfceb72bd7a797cc971cf4030c8974ca74f9c1b))
* **mobile:** abrir uma bola mostra so as relacoes dela ([9529a33](https://github.com/jose-guilherme93/dyarium/commit/9529a3317437f46498bfc2dc2cb38b5692804cb9))
* **mobile:** as bolas preenchem o espaco que ja existe ([1006861](https://github.com/jose-guilherme93/dyarium/commit/100686161132a3e01bdbfd5e899444a50f665f0e))
* **mobile:** dados locais do mapa de relacoes ([11aaae6](https://github.com/jose-guilherme93/dyarium/commit/11aaae677d77e6541d97cb343c9f6fc515e1e841))
* **mobile:** esconde livros e preserva cor da imagem ([1f77e0c](https://github.com/jose-guilherme93/dyarium/commit/1f77e0cffab72539fc7ff1aa26069f664f6c90c0))
* **mobile:** lista alfabetica, humor da entidade e voltar do Android ([dbcae75](https://github.com/jose-guilherme93/dyarium/commit/dbcae7505e35f62dc87a31b9849b2beb62e37cb9))
* **mobile:** o nome ocupa o primeiro vao livre da bola ([49c1a92](https://github.com/jose-guilherme93/dyarium/commit/49c1a9298bd6b5fa97d6d9a230ee22c34db885e3))
* **mobile:** os nomes voltam a entrar conforme o espaco abre ([6d4bfa3](https://github.com/jose-guilherme93/dyarium/commit/6d4bfa3185bc441e98f381ac08dc4766f9789f06))
* **mobile:** reativa o mapa de relacoes, sem nada animado ([5fc9162](https://github.com/jose-guilherme93/dyarium/commit/5fc9162387f5af5f13bea00ae5d74203d455eb25))
* **mobile:** reconcilia ambientes independentes por id ([be55a4a](https://github.com/jose-guilherme93/dyarium/commit/be55a4a81484ea06515182ae3a01b26f5b03fe38))
* **mobile:** teia em vez de leque de raios ([90bb690](https://github.com/jose-guilherme93/dyarium/commit/90bb690ab3f6b4742daee647eeda0dc384d42265))
* **mobile:** tela de mapa de relacoes ([c80e384](https://github.com/jose-guilherme93/dyarium/commit/c80e384b647d2e43fa2d7228617511c3dd36df57))
* **mobile:** troca de cena do mapa desliza como abrir uma nota ([677c6fa](https://github.com/jose-guilherme93/dyarium/commit/677c6faff0c00b564760963f1a816072b8b1f676))
* **server:** adiciona modo escritor com livros e capitulos ([cf93f66](https://github.com/jose-guilherme93/dyarium/commit/cf93f6652794dd8a72e80e059e49c4d42f23a1aa))
* **server:** ambientes independentes com identidade, tombstones e HLC ([1f79905](https://github.com/jose-guilherme93/dyarium/commit/1f7990502a42c924d8c27c445a8c2d3865031141))
* **server:** desfazer edicoes de entidade e preservar pronomes na prosa ([10e3697](https://github.com/jose-guilherme93/dyarium/commit/10e3697e5c33fdd25ccb2d7b1cad482465a425f6))
* **web:** analise parcial ao vivo e notificacoes com progresso ([a5a8bbe](https://github.com/jose-guilherme93/dyarium/commit/a5a8bbefb43be9fd5afcd63a868c553a291f0389))
* **web:** cria componentes do modo escritor ([36c459c](https://github.com/jose-guilherme93/dyarium/commit/36c459c1f0568af0777eced9eda206a0e4f06ce6))
* **web:** dados de pagina, fonte, capa e impressao do livro ([1b5c57e](https://github.com/jose-guilherme93/dyarium/commit/1b5c57e1506555614b7f070d348aa0613b0ab67a))
* **web:** desfazer edicao de entidade no mapa ([4514c59](https://github.com/jose-guilherme93/dyarium/commit/4514c5907107de6b6d4ce7a700eff57623442c3e))
* **web:** editar e capturar trechos da transcricao ([e1c608d](https://github.com/jose-guilherme93/dyarium/commit/e1c608d315231f159919f6d528d3a271c3c1ae76))
* **web:** fontes de livro auto-hospedadas ([3e5b716](https://github.com/jose-guilherme93/dyarium/commit/3e5b71691b9bc2fa33b73665d51068fff91817a2))
* **web:** grafo das relacoes da nota e ajustes do painel da entidade ([62b2398](https://github.com/jose-guilherme93/dyarium/commit/62b239822a4dd894748bc0e654c67f8b77ded30a))
* **web:** integra livros e capitulos ao dashboard ([903c92c](https://github.com/jose-guilherme93/dyarium/commit/903c92c576509ce91a8c2c45b091a4211810fa21))
* **web:** laboratorio compacto com controles de processamento ([df77f50](https://github.com/jose-guilherme93/dyarium/commit/df77f50e1ceb273e34bf24857ce0d846f5bab7ac))
* **web:** lixeira reconhece tombstone purgado e entrada ganha origem ([d758b5f](https://github.com/jose-guilherme93/dyarium/commit/d758b5f139ed44cbabac2a6274d355aadc808daf))
* **web:** melhora processamento local e edicao de trechos ([34c958c](https://github.com/jose-guilherme93/dyarium/commit/34c958c1f9b3ac8de240988e5c2d7f0bf3000112))
* **web:** move processamento local para as configuracoes e remove botao da nota ([0a43260](https://github.com/jose-guilherme93/dyarium/commit/0a432601186698d3616384ffed9ef83d8628d83d))
* **web:** novo workspace do escritor, casa do livro e capa ([4fd9f5e](https://github.com/jose-guilherme93/dyarium/commit/4fd9f5ee1301a1ad9757a80cdf56fa929c56b9e4))
* **web:** processamento local nas configuracoes e botao removido da nota ([7d8f80f](https://github.com/jose-guilherme93/dyarium/commit/7d8f80f1e80f1a6b77fd8ae774e0449632e4f0bb))


### Bug Fixes

* **api:** isola o dashboard e permite editar trecho da transcricao ([fbeb958](https://github.com/jose-guilherme93/dyarium/commit/fbeb958886ae73a49c3fb33890c3096969413d4e))
* **auth:** manter login quando o navegador bloqueia storage ([beb4262](https://github.com/jose-guilherme93/dyarium/commit/beb42622ab90ae4a326a534ddb169e6d949b66e9))
* **mobile:** o nome do mapa volta ao encaixe com a camera certa ([fb6346c](https://github.com/jose-guilherme93/dyarium/commit/fb6346c45d44a0369a3687603f5655e859c9c9ee))
* **mobile:** o nome e texto de tela, nao desenho ampliado ([8682048](https://github.com/jose-guilherme93/dyarium/commit/86820481b91a433d61ac586086b48b195e07064a))
* **mobile:** zoom nao pisca, lista desliza e desenho escurece ([a035304](https://github.com/jose-guilherme93/dyarium/commit/a035304a279db7c5a3fd8b7e8a2d4392a4e2b849))


### Performance Improvements

* **mobile:** abrir e escolher nao remonta nem consulta o banco ([311548a](https://github.com/jose-guilherme93/dyarium/commit/311548a83e378c4c7b6a9d49a4e3270185e353d7))
* **mobile:** arrasto da folha do mapa roda na thread de UI ([7ae8d47](https://github.com/jose-guilherme93/dyarium/commit/7ae8d47b2a38a3edcbc93b6753e441206a69e89e))
* **mobile:** filtrar por tipo e so desenho, nao refaz o grafo ([8ba6a6b](https://github.com/jose-guilherme93/dyarium/commit/8ba6a6bfaf1819b094244e1bd4d26e973f20d4d5))
* **mobile:** o mapa e um desenho so, o zoom nao passa pelo React ([0f3b046](https://github.com/jose-guilherme93/dyarium/commit/0f3b046e7daafbe9a7a0ea7cce835effc5956a90))
* **mobile:** o nome do mapa nao redesenha a cena a cada quadro ([a6c309c](https://github.com/jose-guilherme93/dyarium/commit/a6c309c765c1149a6550cb8e3d50c840f9a9474f))
* **mobile:** o zoom nao remonta icones nem redesenhos ([2b3e8df](https://github.com/jose-guilherme93/dyarium/commit/2b3e8dff77f158e388d53a41c3fd638436328f98))
* **mobile:** voltar ao mapa nao remonta a lista inteira ([11231be](https://github.com/jose-guilherme93/dyarium/commit/11231beb7e68c6536324fc67cfd25640b5da7925))
* **web:** usa os nucleos reais e guarda modelos no IndexedDB ([6d87c9a](https://github.com/jose-guilherme93/dyarium/commit/6d87c9a659fc0bb611ce80b62f9291c127a6b466))

## [0.5.1](https://github.com/jose-guilherme93/dyarium/compare/v0.5.0...v0.5.1) (2026-10-29)


### Bug Fixes

* **deploy:** copia a configuracao do pnpm no build web ([64f30ed](https://github.com/jose-guilherme93/dyarium/commit/64f30edb6bcefa3aa97c6c2a22f729c96853c839))

## [0.5.0](https://github.com/jose-guilherme93/dyarium/compare/v0.4.0...v0.5.0) (2026-10-29)


### Features

* **analise:** leitura por bloco e contrato compartilhado ([37e6372](https://github.com/jose-guilherme93/dyarium/commit/37e637217970c6b5f9166410aecf1e7c662e5b36))
* **api:** analise local, worker do navegador e entidades ([6d554b5](https://github.com/jose-guilherme93/dyarium/commit/6d554b5ccda77b758382247e5b492e06716b5656))
* **mobile:** analise local e novo layout da nota ([71a181a](https://github.com/jose-guilherme93/dyarium/commit/71a181a9aad970cb58d8be36435befd6fc5f9147))
* **web:** processamento local, nota fixa e carregamento ([8173983](https://github.com/jose-guilherme93/dyarium/commit/8173983c144995898a38d6998f3476d3cfc57f38))


### Bug Fixes

* **mobile:** mantem a numeracao de listas separadas por linha em branco ([ceeed81](https://github.com/jose-guilherme93/dyarium/commit/ceeed81fcf9740f0ad7b7d5df04ceb9e4ddb7cbc))
* **web:** le o nucleo mobile sem o tsconfig do Expo ([7c0883a](https://github.com/jose-guilherme93/dyarium/commit/7c0883a7c4d52f7fe58bcdaf417f4e05e4dfc1c5))

## [0.4.0](https://github.com/jose-guilherme93/dyarium/compare/v0.3.1...v0.4.0) (2026-10-28)


### Features

* adiciona análise local embutida com llama.cpp ([58f21f8](https://github.com/jose-guilherme93/dyarium/commit/58f21f816279d8669ae58f6a18b15df67a152474))
* **web:** importar export do Notion para as notas ([11609b7](https://github.com/jose-guilherme93/dyarium/commit/11609b794c1875e19e13c2e8c8533d9ac786f3bc))
* **web:** ler export HTML do Notion ([6185c58](https://github.com/jose-guilherme93/dyarium/commit/6185c583a59df5bf8f215871948f92dd89a20681))
* **web:** tela de importacao do Notion ([fd05a00](https://github.com/jose-guilherme93/dyarium/commit/fd05a00cce9d108885b97ef7d2d136cf0742dc00))

## [0.3.1](https://github.com/jose-guilherme93/dyarium/compare/v0.3.0...v0.3.1) (2026-10-28)


### Bug Fixes

* **api:** restaura chave mestra e primeiro acesso ([c28ee10](https://github.com/jose-guilherme93/dyarium/commit/c28ee109356a8c1801d135e897593620fd18b2f3))
* hotfix 0.3.1 de upgrade e primeiro acesso ([ce3e9e5](https://github.com/jose-guilherme93/dyarium/commit/ce3e9e586cae1a5c49d9f778ae938ba7a560eda0))
* **store:** reconcilia migracoes da linha 0.2.1 ([9f7641a](https://github.com/jose-guilherme93/dyarium/commit/9f7641a8ad6238c21c65729d8c5fc6c658241665))
* **web:** restaura o wizard de primeiro acesso ([61d6cb4](https://github.com/jose-guilherme93/dyarium/commit/61d6cb4604fc5221d79b315e269269f1b7434035))

## [0.3.0](https://github.com/jose-guilherme93/dyarium/compare/v0.2.1...v0.3.0) (2026-10-28)


### Features

* adicionar loading/feedback ao abrir screens de configurações e armazenamento ([eef0675](https://github.com/jose-guilherme93/dyarium/commit/eef0675b543cb908bc805a8b7599c81c3d7d8662))
* analise da nota nas propriedades do app ([fea0ca4](https://github.com/jose-guilherme93/dyarium/commit/fea0ca48aec15ebd0433e5c636e61cbd32b85699))
* analise local em um clique com Ollama ([0dcea50](https://github.com/jose-guilherme93/dyarium/commit/0dcea5003dc09d11938a0f2b755d18699fd12602))
* **analysis:** analise no aparelho e origem do resultado ([ce2423f](https://github.com/jose-guilherme93/dyarium/commit/ce2423f466e9757589fec46aec60a89a0cd7e141))
* **api:** aceita o id temporal do cliente ao criar entradas e notas ([8e9eba7](https://github.com/jose-guilherme93/dyarium/commit/8e9eba7a7348ae60da768d513251d0f07b3bd8bc))
* **api:** adiciona previa em prosa e repara transcricoes locais ([8bb8642](https://github.com/jose-guilherme93/dyarium/commit/8bb8642bd3a7e7b5810fd67ad8e2cad840a49b4b))
* **api:** autor do diario e nomes canonicos de entidades ([da45a93](https://github.com/jose-guilherme93/dyarium/commit/da45a937dff4aae59ca264586fe0d1daf6c592fe))
* **api:** complete do upload devolve o attachment_id ([40a3382](https://github.com/jose-guilherme93/dyarium/commit/40a338216ab89c18dbab576caedd0efc000fbdae))
* **api:** limite opcional na listagem de entradas ([e8bb792](https://github.com/jose-guilherme93/dyarium/commit/e8bb792792e9919f3be4e4000f592aa3045646d5))
* **api:** lista processos concluidos para notificacoes ([19abef9](https://github.com/jose-guilherme93/dyarium/commit/19abef9adc1140a93e1f3cb4092bddae91b3235d))
* **api:** mapa de relacoes de entidades ([cf08690](https://github.com/jose-guilherme93/dyarium/commit/cf08690d76ce9df48bb6053ab9d5a3d499e59f49))
* **api:** revisa a transcricao e analisa por secao ([951f46f](https://github.com/jose-guilherme93/dyarium/commit/951f46f72f6437d89e5840c6986a82501528399d))
* **api:** transcricao local no aparelho ([c607d64](https://github.com/jose-guilherme93/dyarium/commit/c607d64022da568c2667b80b86eb4faacfb90200))
* armazenamento detalhado no app ([045fbb8](https://github.com/jose-guilherme93/dyarium/commit/045fbb86973ec8476093b2e6a989e98151c9a2d7))
* **backend:** cadernos, tags, metadados de upload e diagnosticos ([95b526e](https://github.com/jose-guilherme93/dyarium/commit/95b526ef06189326da0f6bc155c126d14650c624))
* corpo da nota em markdown e versao por campo ([64e4cd4](https://github.com/jose-guilherme93/dyarium/commit/64e4cd466ce2a8d5c8f3758119d59df6fac0273e))
* desliga analise local por feature flag ([fc20e4c](https://github.com/jose-guilherme93/dyarium/commit/fc20e4c86fbeba6e0eb15b643aa95481c0612b34))
* edicao feita no dashboard chega ao app ([5ec1aa6](https://github.com/jose-guilherme93/dyarium/commit/5ec1aa69545eabb138afb51a618fd5da0edca8dc))
* implementar carga parcial de notas grandes ([00a7d96](https://github.com/jose-guilherme93/dyarium/commit/00a7d96c913088c76e98dfdd5a7b4c57b8633fe6))
* insights analisam todo o conteudo da nota ([fbea959](https://github.com/jose-guilherme93/dyarium/commit/fbea9590728e473d5e9c2978290d1408c088ccda))
* insights do servidor no painel de escrita do app ([50686eb](https://github.com/jose-guilherme93/dyarium/commit/50686eb090ff9672a72587cd349d8bd778f81b46))
* **links:** vincula notas entre si e a URLs externas ([b2d60eb](https://github.com/jose-guilherme93/dyarium/commit/b2d60ebb37406946a90f87822a23fcf87e3c5bd2))
* markdown no corpo da nota, com a largura da imagem inteira ([954ead0](https://github.com/jose-guilherme93/dyarium/commit/954ead034d461fe340e865800f4b421900aef408))
* menu lateral focado nas notas, com lixeira nas configuracoes ([83562ec](https://github.com/jose-guilherme93/dyarium/commit/83562ecac308a081463befe67c15ec8df93db3a1))
* metricas de escrita no servidor e no painel web ([2a9b3cd](https://github.com/jose-guilherme93/dyarium/commit/2a9b3cd3bb5c61ef79d36bc79ffd247059f4de1b))
* **mobile:** adiciona centro de atividade das tarefas pesadas ([cdb2375](https://github.com/jose-guilherme93/dyarium/commit/cdb2375efc21d408cadabd63bf60a25c79e30305))
* **mobile:** adiciona modelos de analise maiores e aviso de RAM ([e60bdc6](https://github.com/jose-guilherme93/dyarium/commit/e60bdc6b0ad7cfda307ca00812ff857241c4bd18))
* **mobile:** adiciona temas claro, escuro e preto ([3407abf](https://github.com/jose-guilherme93/dyarium/commit/3407abf47a0898e58dfa1e4d0b48926949fb4a9f))
* **mobile:** adota a fonte Inter no app ([43edda5](https://github.com/jose-guilherme93/dyarium/commit/43edda5ec402a515e610537c2ff2ade49373402b))
* **mobile:** anexos de imagem e audio por entrada ([ad69e5c](https://github.com/jose-guilherme93/dyarium/commit/ad69e5c5f84d20896a00eac12fb075f4181f3577))
* **mobile:** arquivadas por caderno e lixeira de 7 dias ([125d71d](https://github.com/jose-guilherme93/dyarium/commit/125d71d024f6973ed11dcee1201a97684e8b7030))
* **mobile:** autor da nota e contrato do mapa ([db14a92](https://github.com/jose-guilherme93/dyarium/commit/db14a921554bd7eb284d2fb0e7e63bcdb1e77484))
* **mobile:** avisa quando transcricao e analise estao desligadas ([5bd7d15](https://github.com/jose-guilherme93/dyarium/commit/5bd7d15dcd5d85326ff2f79934d84a11ae1d63f6))
* **mobile:** backup local em pasta escolhida, com restaurar ([eccfbc9](https://github.com/jose-guilherme93/dyarium/commit/eccfbc94ba1b4831fbca2ef81abdfe4f9591c0fe))
* **mobile:** backup local verificado e a prova de interrupcao ([0bea968](https://github.com/jose-guilherme93/dyarium/commit/0bea9689831be788a3c3fed1eedf0f11a7836279))
* **mobile:** calibra a onda da gravacao pela faixa do microfone ([48be64a](https://github.com/jose-guilherme93/dyarium/commit/48be64af4e517a258eec572e404a52e10b273d7c))
* **mobile:** centro de atividade com botoes de parar e historico persistente ([8eecc95](https://github.com/jose-guilherme93/dyarium/commit/8eecc9516b6bcc15e16c89773562a37bddcb5e3a))
* **mobile:** constancia e novos graficos no painel ([a7514c9](https://github.com/jose-guilherme93/dyarium/commit/a7514c96ffcfbe31f5ec40676cf96241a7e8d1fd))
* **mobile:** corpo da nota em nos nativos de texto, foto e audio ([4e372d6](https://github.com/jose-guilherme93/dyarium/commit/4e372d689cdf44b665782c83ab4bd9e32136a1d4))
* **mobile:** corpo da nota nativo, em blocos de texto e foto ([42bf586](https://github.com/jose-guilherme93/dyarium/commit/42bf586aa6c50d17fe6c25e5d5e6a2b1b060ee49))
* **mobile:** desenha a onda do audio da nota e pula por trecho ([6c7fba5](https://github.com/jose-guilherme93/dyarium/commit/6c7fba5ac44bf37b3eaa2483f271d5c80f086764))
* **mobile:** documento da nota em nos de texto, foto e audio ([5868645](https://github.com/jose-guilherme93/dyarium/commit/5868645076213228103960ce347ead9b842a9ece))
* **mobile:** editor rico, imagens e menu da nota ([1294545](https://github.com/jose-guilherme93/dyarium/commit/12945458982c79397e1b7211ba41105bdb4eb074))
* **mobile:** editor TenTap, cadernos, tags e metricas ([b53ae7d](https://github.com/jose-guilherme93/dyarium/commit/b53ae7d58482dfcce0b105f92b1027cfad3d6322))
* **mobile:** fortalece e mensura a analise local ([2e9bc1d](https://github.com/jose-guilherme93/dyarium/commit/2e9bc1dcfe5a6d393402cab6d1fa6f664d537aaf))
* **mobile:** graficos no painel (palavras por semana e historico de escrita) ([5f79f2c](https://github.com/jose-guilherme93/dyarium/commit/5f79f2cadf4ce7b84c86110c088fdd429b44d9fb))
* **mobile:** gravacao com pausa e waveform a 60 fps ([f49fe16](https://github.com/jose-guilherme93/dyarium/commit/f49fe164c88b33339120c6e39f6045b2138dcf03))
* **mobile:** gravacao com player unico e audio no cursor ([4ea1ff9](https://github.com/jose-guilherme93/dyarium/commit/4ea1ff9cad4269da6b19b66727bcd9824d95dece))
* **mobile:** inicia a transcricao local ao abrir a nota ([ab9ff43](https://github.com/jose-guilherme93/dyarium/commit/ab9ff43fa487fb35e39684e1e08a9c1ad40b6d82))
* **mobile:** leitura da transcricao, capturas e ordem das notas ([b34d9ed](https://github.com/jose-guilherme93/dyarium/commit/b34d9ed2e8ef78b39b30d0e35687c0928e2dd3b8))
* **mobile:** lembretes de escrita por notificacao (sequencia e meta) ([675b777](https://github.com/jose-guilherme93/dyarium/commit/675b7776b23284c5c655d1b99446aa1e7068a476))
* **mobile:** mantem tarefas pesadas vivas em primeiro plano ([4886c3d](https://github.com/jose-guilherme93/dyarium/commit/4886c3dd761c535ac75622146456a30f10286d43))
* **mobile:** mostra carregamento em opcoes e armazenamento ([bf8ee18](https://github.com/jose-guilherme93/dyarium/commit/bf8ee1815dfcb7edbd64d8f8d39edcaf0f31362f))
* **mobile:** mostra esqueleto e miniatura borrada ao inserir foto ([c2eb6f5](https://github.com/jose-guilherme93/dyarium/commit/c2eb6f5877699c4594e49b01d84617b75e25167e))
* **mobile:** nota com previa de transcricao sincronizada ([09766cd](https://github.com/jose-guilherme93/dyarium/commit/09766cd4370f586b527476d2640942aeceb94a42))
* **mobile:** nota com titulo/audio/transcricao/imagem, home nova e sync local-first ([6b49e3c](https://github.com/jose-guilherme93/dyarium/commit/6b49e3c33c505834d6eccb94d0729ef70a353525))
* **mobile:** nota local-first, menu da nota e barra contextual ([2c7fb12](https://github.com/jose-guilherme93/dyarium/commit/2c7fb1255133acc8f00c753498933bdc9bc71282))
* **mobile:** painel com evolução mensal, mapa dia x hora, humor local e meta semanal ([7643c5e](https://github.com/jose-guilherme93/dyarium/commit/7643c5eb859e298b0de7a2dd3aeb6811111f906d))
* **mobile:** painel com metricas da escrita e insights ([71e1c17](https://github.com/jose-guilherme93/dyarium/commit/71e1c1765d6e8b49878278bc394b8a4e1657131c))
* **mobile:** player unico de audio e animacoes mais rapidas ([3e7566d](https://github.com/jose-guilherme93/dyarium/commit/3e7566dd328ac4e00bc5e8c5e418a781fef70475))
* **mobile:** processamento explicito no aparelho e no servidor ([adb9b47](https://github.com/jose-guilherme93/dyarium/commit/adb9b474628a6b4b91d49490ca14d82c792c1c33))
* **mobile:** progresso da transcricao no card e na notificacao ([e39afdc](https://github.com/jose-guilherme93/dyarium/commit/e39afdc473e4df51ce961fe7e0679152410cfdcf))
* **mobile:** redesenha a home com paginas recentes ([8e6fe48](https://github.com/jose-guilherme93/dyarium/commit/8e6fe48ab29307b45aa52a37cf66f7b93f9dbc9e))
* **mobile:** reformula a experiencia de audio da nota ([1d457b6](https://github.com/jose-guilherme93/dyarium/commit/1d457b653f39cb9d943eb30f578e8d035e681b63))
* **mobile:** reformula a tela inicial, os cards e as opcoes da nota ([7cd047f](https://github.com/jose-guilherme93/dyarium/commit/7cd047f45159b16c6ec2a5664875bdab4126f685))
* **mobile:** retoma transcricao e melhora nota, audio e painel ([4f46b99](https://github.com/jose-guilherme93/dyarium/commit/4f46b9916e9cc947fde68248dff6ed2264547ab0))
* **mobile:** revisa, analisa e transcreve em segundo plano ([7b5e3a8](https://github.com/jose-guilherme93/dyarium/commit/7b5e3a8b7508343d9ad3d82fe3e3135313e7d2ee))
* **mobile:** sincroniza exclusao (app&lt;-&gt;servidor) e melhora imagens (bloco, largura, ordem) ([c019998](https://github.com/jose-guilherme93/dyarium/commit/c019998a4046ffef738e80aa88fb10a59f748d8f))
* **mobile:** tela da nota sem esqueleto e sem rolagem manual ([fe51873](https://github.com/jose-guilherme93/dyarium/commit/fe518735c99be3db9bfa2bb8df313aef0650a99a))
* **mobile:** tipografia do editor e preferencias de transcricao ([44ca9c8](https://github.com/jose-guilherme93/dyarium/commit/44ca9c856d53a68d87e6538f9b0ebd96476e7936))
* **mobile:** transcricao local no aparelho (whisper.rn) ([4e0be2f](https://github.com/jose-guilherme93/dyarium/commit/4e0be2fa2baf0e8529eb9539d6d4385c7c9bcc69))
* modelos locais de analise no app ([1f269f3](https://github.com/jose-guilherme93/dyarium/commit/1f269f3a107e24165d1430926971132c2e21a074))
* o app fala markdown, guarda versoes e avisa conflito ([08d2ee3](https://github.com/jose-guilherme93/dyarium/commit/08d2ee3317f9191349135aaa18d8837d06a16ff4))
* o dashboard grava markdown, flutua as propriedades e limpa o CSS ([4a571c9](https://github.com/jose-guilherme93/dyarium/commit/4a571c9925d3d5eea897b7b3270233ded742dcf0))
* o editor do celular escreve em qualquer lugar e nao perde bloco ([4be186e](https://github.com/jose-guilherme93/dyarium/commit/4be186e6e74882891cc002f0032e86cdfa1f6811))
* o JSON do BlockNote sai do contrato ([2ff6c09](https://github.com/jose-guilherme93/dyarium/commit/2ff6c0915b70ce2c2c9af576a1a8fa1b449e9114))
* painel oferece Ollama, OpenCode Zen e Go ([7b95f9d](https://github.com/jose-guilherme93/dyarium/commit/7b95f9d31445b7333d1e4a5b1b4000cb36d33799))
* **server:** arvore de notas e titulo automatico sem data ([481d937](https://github.com/jose-guilherme93/dyarium/commit/481d937b7ed15f83108f7d589b7f04788d02c9f8))
* **server:** titulo automatico semantico para novas notas ([a7dd3e2](https://github.com/jose-guilherme93/dyarium/commit/a7dd3e22360541d0639833787789eed35bb797fb))
* **server:** varios audios por nota com transcricao por audio ([175fc84](https://github.com/jose-guilherme93/dyarium/commit/175fc84ae11b3120cc4b22ddd4602d811af02801))
* **store:** comando dedupe para notas duplicadas do mesmo audio ([0c65fe9](https://github.com/jose-guilherme93/dyarium/commit/0c65fe9f761d534ef13d50431e8efef75fbefa75))
* **web:** adota a tipografia Inter no dashboard ([6c14022](https://github.com/jose-guilherme93/dyarium/commit/6c140226764861bdecaa25a4ab803806029bf31e))
* **web:** arvore de notas, cabecalho de midia e historico por dia ([3920c36](https://github.com/jose-guilherme93/dyarium/commit/3920c367f3d08b40536df0af3d72bb991139999e))
* **web:** autor da nota e configuracoes do diario ([8f3a290](https://github.com/jose-guilherme93/dyarium/commit/8f3a2907f58eee486a958ab635c534b9334b8c00))
* **web:** cadernos, tags e metricas no dashboard ([fdd0f4e](https://github.com/jose-guilherme93/dyarium/commit/fdd0f4e37d4970e18188cc4db8de879ac1f0b58d))
* **web:** comando /link no editor e remove o painel de vinculo ([1c88153](https://github.com/jose-guilherme93/dyarium/commit/1c88153179b0828c7d133b9eaa25681209d20f75))
* **web:** decisoes nos insights ([db347f4](https://github.com/jose-guilherme93/dyarium/commit/db347f4ab1c76442314758bb724c7ca7202da31c))
* **web:** identidade visual "tinta e papel" ([5a56889](https://github.com/jose-guilherme93/dyarium/commit/5a56889eb3c620e5a03c3702826c53f6724c5359))
* **web:** mapa de relacoes no dashboard ([edc3731](https://github.com/jose-guilherme93/dyarium/commit/edc373114c54044f74a59303fa133c4730848902))
* **web:** mostra revisao, leitura por secao e apaga audio ([3c75fe5](https://github.com/jose-guilherme93/dyarium/commit/3c75fe58d2e7d9383e1da9119600dcb055bc6db3))
* **web:** notifica processos concluidos e usa modelos sem raciocinio ([8fb8671](https://github.com/jose-guilherme93/dyarium/commit/8fb867108ba160bd14c14f295213c83e28b0f5f2))
* **web:** redesenha a coluna compacta e a navegacao ([6971141](https://github.com/jose-guilherme93/dyarium/commit/6971141382ea1eb8dbf1859a23e2d47d367d3311))
* **web:** redesign do app (documento unico, painel esquerdo e opcoes) ([de6acbf](https://github.com/jose-guilherme93/dyarium/commit/de6acbfb8eb999e948a01c81a130819d2e4868d4))
* **web:** refina o editor, o audio e o carregamento das fotos ([fdf4fc7](https://github.com/jose-guilherme93/dyarium/commit/fdf4fc7ec524a6e1fc8c38c13c745c31a8e362bb))
* **web:** transcricao em texto e origem da analise ([d903ebf](https://github.com/jose-guilherme93/dyarium/commit/d903ebf45d7aafa78885829d563825614eb71d85))
* **web:** varios audios por nota e adicionar audio ([439868e](https://github.com/jose-guilherme93/dyarium/commit/439868e09a28c4b7e208e5007f308c10f22dff93))
* **worker:** job de limpeza remove os objetos da entrada apagada ([da825b2](https://github.com/jose-guilherme93/dyarium/commit/da825b22829e0250697c925323f41ac295820f6b))


### Bug Fixes

* a nota rola para a linha atual quando o usuario digita ([a889d50](https://github.com/jose-guilherme93/dyarium/commit/a889d503be1a5fda4dc4230865a3f5e38512b79b))
* abrir a nota nao a marca como suja e sobrescreve o servidor ([ece32cc](https://github.com/jose-guilherme93/dyarium/commit/ece32cc06c45f32d6deb479921643aa560ba392e))
* alinha o app consolidado ao modelo da release-oss ([e4bc602](https://github.com/jose-guilherme93/dyarium/commit/e4bc602fa4f950b6858cc3d98bd67a12343fcc07))
* analise de nota escrita le o markdown do corpo ([59de641](https://github.com/jose-guilherme93/dyarium/commit/59de641dbcd37bca3f298c5b3a09a99a9a8b5d42))
* analise no OpenCode Go e falha cedo demais ([1b61491](https://github.com/jose-guilherme93/dyarium/commit/1b61491972e4402370c4d336cf5c09289930c388))
* **analyze:** secao da transcricao com tempos e sem momento inventado ([8bb4c37](https://github.com/jose-guilherme93/dyarium/commit/8bb4c375bc21c168c6a171edb18731030dc34e2c))
* **api:** apaga audio de verdade e cancela jobs pelo payload ([88827d5](https://github.com/jose-guilherme93/dyarium/commit/88827d5c3b1f25a68afc2349a3860fe4ec78cb54))
* **api:** cacheia respostas e leitura parcial de anexos ([80dd73e](https://github.com/jose-guilherme93/dyarium/commit/80dd73e471db9cec12be2b4f486ab0f89bda2118))
* **api:** complete de upload idempotente e dedupe por conteudo ([973d5a2](https://github.com/jose-guilherme93/dyarium/commit/973d5a2a2e83b4de70978c4ae9367cf2e55d31d0))
* **api:** invalida a analise quando o audio e apagado ([155525b](https://github.com/jose-guilherme93/dyarium/commit/155525bc52c069868f2a5a7e077b25b53fe8346f))
* **api:** liga transcricao local ao audio da entrada ([324fc1f](https://github.com/jose-guilherme93/dyarium/commit/324fc1fd1b3bec37c713f3a3d4965ecc0509fc05))
* **api:** pagina entradas e aceita data do evento na criacao ([8e37987](https://github.com/jose-guilherme93/dyarium/commit/8e379877381c4b2a0f7c6ae87b2c61bba84f6ebb))
* **api:** registra o estado da passada de revisao no servidor ([99c0563](https://github.com/jose-guilherme93/dyarium/commit/99c056309c04aa75e85677cc55a2ebe93c652a3c))
* corpo trocado por fora reidrata o editor ([c68f0eb](https://github.com/jose-guilherme93/dyarium/commit/c68f0eb937568b13048ef575d28d2a3a30e602a5))
* fila volta a reivindicar retries e expira backlog antigo ([8dae79c](https://github.com/jose-guilherme93/dyarium/commit/8dae79c208953cac7924db9921e39cb078db52fe))
* imagem da nota nao vira HTML com token, e insights mais claros ([b8c0761](https://github.com/jose-guilherme93/dyarium/commit/b8c07610f1cda69c975a9a1a8767091e99d7ef2c))
* **jobs:** usa a mesma chave na analise automatica e na manual ([44eeb9f](https://github.com/jose-guilherme93/dyarium/commit/44eeb9f3c4e91e7c403c3056f267caed33733f41))
* limpar o corpo da nota deixa de ser recusado ([e4d5fea](https://github.com/jose-guilherme93/dyarium/commit/e4d5fead84463d134e81115b15de8ca689da78c7))
* linha de digitacao vai para o meio da tela ([369c900](https://github.com/jose-guilherme93/dyarium/commit/369c900eaf07f1ccb973d5cb408580045742cfac))
* manter o meu nao deixa o conflito voltar ([efecefe](https://github.com/jose-guilherme93/dyarium/commit/efecefe02b1c051dffc50bd895c6bbebac68bf13))
* mencao a outra nota nao se perde mais no markdown ([2533990](https://github.com/jose-guilherme93/dyarium/commit/2533990396a39054bfe23184dbc1a83cababa292))
* **mobile:** acompanha a revisao do servidor e retoma passadas interrompidas ([2d8caf3](https://github.com/jose-guilherme93/dyarium/commit/2d8caf3f82edb7c7dfb49fd7db167bdddb95df5e))
* **mobile:** adota a transcricao refeita no servidor em vez de sobrescrever ([84ee5e6](https://github.com/jose-guilherme93/dyarium/commit/84ee5e65bb07192245f00f0f4151237ce1ea9b4f))
* **mobile:** analisa o texto revisado e mostra secoes e corte honesto ([239e478](https://github.com/jose-guilherme93/dyarium/commit/239e478f1f656bf36715a35add35cea16397d8b9))
* **mobile:** analise local divide a CPU com a interface ([732db6b](https://github.com/jose-guilherme93/dyarium/commit/732db6bcfe9372de35f95e7763fe7e76df83d0b7))
* **mobile:** backup local usa a API SAF legacy do expo-file-system ([c0b2e8a](https://github.com/jose-guilherme93/dyarium/commit/c0b2e8a289913e516c75f173def113f17e4b4707))
* **mobile:** corrige o arrasto do menu da nota ([40ca6fe](https://github.com/jose-guilherme93/dyarium/commit/40ca6fef5fafe70e397165eb50bc588a0b3a7785))
* **mobile:** divide o orcamento da analise local entre as secoes ([dd00652](https://github.com/jose-guilherme93/dyarium/commit/dd006521e6483d4589220dcefd3e331774e3fc82))
* **mobile:** editor da nota nao cresce mais sem parar ([0a8affe](https://github.com/jose-guilherme93/dyarium/commit/0a8affe480993ec049860c2e1dede3d5c80ef6cb))
* **mobile:** editor preenche a area da nota e permite digitar acima/abaixo de imagem ([b78a418](https://github.com/jose-guilherme93/dyarium/commit/b78a4181138d6e622b4a9a711784e0981daa0963))
* **mobile:** falha permanente (4xx) nao retenta infinitamente ([535319e](https://github.com/jose-guilherme93/dyarium/commit/535319ebc4a0c9053ccc1de11f38469ac538e50c))
* **mobile:** fecha o contrato de sincronizacao com o servidor ([5359d08](https://github.com/jose-guilherme93/dyarium/commit/5359d08e7a8de07b0eb5c8a7a4e64fc241ee7fd4))
* **mobile:** fila sem retry/reconsulta infinitos e reconciliacao ([b23db66](https://github.com/jose-guilherme93/dyarium/commit/b23db663288ac7f6c69e14909535251da4b33185))
* **mobile:** foco para digitar ao lado da imagem e alca de redimensionar maior ([9dbcef8](https://github.com/jose-guilherme93/dyarium/commit/9dbcef84d8a4033bae8f8f56ff48a9ab8f27619c))
* **mobile:** fundo preto na janela e marcadores de diagnostico ([1fa5639](https://github.com/jose-guilherme93/dyarium/commit/1fa563930847ae990966bd7a9d2273016cfb9b31))
* **mobile:** gravacao nao falha sem permissao de notificacao ([1a5b1f3](https://github.com/jose-guilherme93/dyarium/commit/1a5b1f357c2b6bedeedddac798ea9b2a9468ddfe))
* **mobile:** mantem a transcricao visivel na previa do audio ([b679430](https://github.com/jose-guilherme93/dyarium/commit/b67943014232ea82fff4706dce4069f3c92ffd8d))
* **mobile:** nao marca a nota como recente ao abrir ([54e1369](https://github.com/jose-guilherme93/dyarium/commit/54e13696cf7b331b27aeb3e6840eea9a2a89be1e))
* **mobile:** nota de texto ganha entryId, entao corpo e imagens sincronizam ([7fc2ace](https://github.com/jose-guilherme93/dyarium/commit/7fc2acec062591d92cc6631e5dbab5680fefe31b))
* **mobile:** nunca refaz sozinho a transcricao que ja existe ([6e51ae2](https://github.com/jose-guilherme93/dyarium/commit/6e51ae201563179d94cce16e1e414e049e068cf2))
* **mobile:** parar pelo centro nao vira erro de analise ([60aa961](https://github.com/jose-guilherme93/dyarium/commit/60aa9613e748745d8b3bd6ee2000f2d103e8b76b))
* **mobile:** permite recolher e fechar a folha da nota ([6ea6515](https://github.com/jose-guilherme93/dyarium/commit/6ea6515faa3292263deae5dcd2aaaac61260c6f9))
* **mobile:** preserva o texto ao retomar a transcricao local ([472592a](https://github.com/jose-guilherme93/dyarium/commit/472592ac764bc00472e20f251316eb208fa608d1))
* **mobile:** recorta o ripple pela forma do alvo ([59f1e5d](https://github.com/jose-guilherme93/dyarium/commit/59f1e5de58a3350311b81e9432cfe63675f33acf))
* **mobile:** seletor de foto registra o launcher no boot e devolve dimensoes ([c6e03b2](https://github.com/jose-guilherme93/dyarium/commit/c6e03b298826f213a2365f44739f252c31773cc6))
* **mobile:** serializa a revisao com as outras tarefas pesadas ([403db4a](https://github.com/jose-guilherme93/dyarium/commit/403db4a1304c206de3044318355ec7811902f9ae))
* **mobile:** sobe modais acima do teclado e suaviza as folhas ([94b91eb](https://github.com/jose-guilherme93/dyarium/commit/94b91ebee8bbdec0f1ba0979890dea412ee50142))
* **mobile:** toque repetido nao empilha telas ([5695278](https://github.com/jose-guilherme93/dyarium/commit/569527870c3556a7991512e35ad46759d1871a8a))
* **mobile:** transcricao local sob demanda, com parar, sem travar a nota ([e0e7984](https://github.com/jose-guilherme93/dyarium/commit/e0e79842334ba533f4456c6172e4b220675b9c34))
* **mobile:** transcricao logo abaixo do audio, texto depois ([4d940a5](https://github.com/jose-guilherme93/dyarium/commit/4d940a527aefe427347148987562fb44a9aee17f))
* nota nova ja nasce com versao de titulo e data ([e668c7c](https://github.com/jose-guilherme93/dyarium/commit/e668c7c79cb1f522dfcbea2539b8359645eb5706))
* nota restaurada de um backup nao e mais apagada pelo servidor ([757a68a](https://github.com/jose-guilherme93/dyarium/commit/757a68aba69a17fdca2236b0852620a17bf0e429))
* nota sem linha vazia no topo e audio proprio sem duplicar ([a6a2f86](https://github.com/jose-guilherme93/dyarium/commit/a6a2f86bd556808f6de858a75f39cd984b7480d3))
* remove o token da API dos corpos e revisoes antigos ([21f793a](https://github.com/jose-guilherme93/dyarium/commit/21f793ae2a083dedc4d1b999718f60c8e38b3a94))
* **store:** status de processamento nao altera updated_at ([12a176e](https://github.com/jose-guilherme93/dyarium/commit/12a176e0d23e6a1a98fddf1ed34c23cbe00851a5))
* teclado nao cobre mais a linha que esta sendo escrita ([88c6761](https://github.com/jose-guilherme93/dyarium/commit/88c67617d0caf459ae75aaa211fd5b539b51ea12))
* **transcribe:** entrada vira falha so na ultima tentativa ([2769edd](https://github.com/jose-guilherme93/dyarium/commit/2769edd489ced0508e16f6e571e098960392ba84))
* ultima edicao vence e chega ao app ([afd533f](https://github.com/jose-guilherme93/dyarium/commit/afd533ffdb763965d9fe36883b63fd0910acb4f1))
* **web:** autosave da nota sem perder digitacao nem duplicar ([7e84289](https://github.com/jose-guilherme93/dyarium/commit/7e84289d85eb7ebb2eee8c956bb555a59ade590d))
* **web:** mostra a revisao em streaming e avisa na aba os processos concluidos ([89133e2](https://github.com/jose-guilherme93/dyarium/commit/89133e2d67bf8c3233a7c26fe97abcc455ff95a7))
* **web:** repete GET quando o proxy responde 502 ([7d19bbd](https://github.com/jose-guilherme93/dyarium/commit/7d19bbd0008c41874ac76157001b0f82f5f75a9d))
* **web:** transcricao do audio em ~4 linhas, sem esticar a nota ([b1f8c95](https://github.com/jose-guilherme93/dyarium/commit/b1f8c9575a9095bba63ceec400538284ea40411d))
* **web:** valida o token antes de entrar e ao carregar ([f369094](https://github.com/jose-guilherme93/dyarium/commit/f3690947de6b453b7dde45bb856e2093c62e497f))


### Performance Improvements

* **mobile:** abertura de nota sem esperar o audio e instrumentacao em dev ([38ae9cf](https://github.com/jose-guilherme93/dyarium/commit/38ae9cf9ea4ae8c68e29ea9df9e6eda7d03df306))
* **mobile:** abre a nota com preview e adia a midia ([e0fc057](https://github.com/jose-guilherme93/dyarium/commit/e0fc057eed9c2965fb040ebeaa43c9199d26ffe2))
* **mobile:** aquecer fatos em blocos e devolver a lista mesclada ([85e9de2](https://github.com/jose-guilherme93/dyarium/commit/85e9de2ac52b8c502a5e97c673452839fccaca83))
* **mobile:** cache de fatos por nota no painel de metricas ([712125b](https://github.com/jose-guilherme93/dyarium/commit/712125bdf36d5242ea9d5bed9fba62760bbc3edd))
* **mobile:** cacheia busca, tags, titulo e resumo dos cadernos ([33251a7](https://github.com/jose-guilherme93/dyarium/commit/33251a73adb37540b55ef27e52443729c6bf5faa))
* **mobile:** card da lista memoizado com callbacks estaveis ([3cdd745](https://github.com/jose-guilherme93/dyarium/commit/3cdd74517bff49bc9c67717ec4a5e4592f87bad5))
* **mobile:** carrega home e notas sob demanda ([1e8267c](https://github.com/jose-guilherme93/dyarium/commit/1e8267c2e5991ceb4e7f95d032f0c11759aaedc3))
* **mobile:** corta re-render desnecessario na gravacao, transcricao e nota ([ade77f9](https://github.com/jose-guilherme93/dyarium/commit/ade77f943e96571546bb197afb0bc21cb70115b4))
* **mobile:** evita varredura da biblioteca ao iniciar gravacao ([0fb9ffd](https://github.com/jose-guilherme93/dyarium/commit/0fb9ffdd78600bd0220cfd38f5cd8004b6a67199))
* **mobile:** le a nota em markdown nativo e corrige insercao de foto ([5304432](https://github.com/jose-guilherme93/dyarium/commit/53044321464e07915e00533ac837d6888393a970))
* **mobile:** lista da home estavel e sync que nao re-renderiza a toa ([a0476a9](https://github.com/jose-guilherme93/dyarium/commit/a0476a9940c92573eb3ce30494bf9f47bb18d6e2))
* **mobile:** mantem a nota montada e evita retrabalho ao abrir ([da35ce5](https://github.com/jose-guilherme93/dyarium/commit/da35ce5eb49857dc2be267fccc7c58ca0d9f47c1))
* **mobile:** monta o editor so depois da transicao da nota ([858ccf9](https://github.com/jose-guilherme93/dyarium/commit/858ccf91b320db6b575c68f77bcd566bbb2fec77))
* **mobile:** montar o snapshot uma vez por abertura do painel ([daca6e7](https://github.com/jose-guilherme93/dyarium/commit/daca6e786ef287653fb2fd776d1798d5d1f65221))
* **mobile:** previa instantanea do texto ao abrir a nota ([03b1011](https://github.com/jose-guilherme93/dyarium/commit/03b1011860f6ffc678526cecbcec4cc6f4ac0cc8))
* **mobile:** reduz e recomprime a foto ao adicionar ([20d1ceb](https://github.com/jose-guilherme93/dyarium/commit/20d1ceb342ea5d7d2f3c11e89addd7be527224b2))
* **mobile:** so o card alterado re-renderiza e a previa para de seguir cada tick ([0310d53](https://github.com/jose-guilherme93/dyarium/commit/0310d53f0f1102fd0e583f849c4fc8c6ebbddb63))
* **web:** abre nota do cache e escopa invalidacao por entrada ([07909cc](https://github.com/jose-guilherme93/dyarium/commit/07909cc40a664be84bcd37ecdd7b1432e8888897))

## [0.2.1](https://github.com/jose-guilherme93/dyarium/compare/v0.2.0...v0.2.1) (2026-10-12)


### Bug Fixes

* **web:** menu recolhido nao escondia de fato ([e262f56](https://github.com/jose-guilherme93/dyarium/commit/e262f56bf1594022b3db52dd153f6aa4d891f2a7))

## [0.2.0](https://github.com/jose-guilherme93/dyarium/compare/v0.1.1...v0.2.0) (2026-10-11)


### Features

* **web:** menu lateral recolhivel, painel de insights e criacao de nota ([63cc494](https://github.com/jose-guilherme93/dyarium/commit/63cc49477704c120e5070b0787fb1c5a8ae70b61))


### Bug Fixes

* **deploy:** forca o pull da imagem no compose ([9a4d8a9](https://github.com/jose-guilherme93/dyarium/commit/9a4d8a9b87a9c9a0be740c701732727ed762f791))
* **mobile:** tolera trava momentanea do sqlite ao abrir o banco ([e2b7a6e](https://github.com/jose-guilherme93/dyarium/commit/e2b7a6e7c2ff39901515b7804918198b0366c953))

## 0.1.0 (2026-10-11)

Primeira versao publica do dyarium.

### Funcionalidades

- Diario falado self-hosted com transcricao local via whisper.cpp.
- Audio original imutavel e cifrado em repouso (AES-256-GCM em streaming).
- Upload resumivel com validacao de integridade por SHA-256 e dedupe.
- Fila de jobs com leases, retentativas com backoff e idempotencia.
- Dashboard com entradas, transcricao, humor, busca, notas e configuracoes.
- Analise de texto opcional por API compativel com OpenAI (ex.: Ollama local).
- Modulos opcionais: Telegram e backup com Litestream.
- App Android de captura: gravacao com a tela bloqueada, importacao de audios
  compartilhados, fila persistida e envio automatico.
- Deploy turnkey: imagem multi-arch no GHCR, sem variavel de ambiente
  obrigatoria, primeiro acesso guiado por wizard em `/setup`.
