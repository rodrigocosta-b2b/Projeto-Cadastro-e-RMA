# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Comandos

```bash
npm install      # instala dependências
npm run dev      # servidor de desenvolvimento (Vite) — modo local, usa localStorage (sem worker)
npm run build    # build de produção em fornecedores/dist/
```

Não há testes, linter ou formatador configurados. A UI e os textos são em português (pt-BR). (`npm run dev:fornecedores` / `npm run build:fornecedores` são apelidos dos mesmos comandos.)

**Deploy (GoDeploy):** app `gocase-cadastro-fornecedores` (id `e424e2ab`, visibilidade **pública** — a separação de acesso é feita no worker). O cliente **precisa ser pré-buildado** (`npm run build`) — o bundler de cliente do GoDeploy estoura o tempo com este SPA (react + recharts), então suba o `fornecedores/dist/`. O worker (`fornecedores/src/server.js`) compila instantaneamente no GoDeploy.

Fluxo (numa máquina com Node):
```bash
npm install && npm run build     # gera fornecedores/dist/index.html + fornecedores/dist/assets/*
# 1) getUploadToken → { uploadToken, uploadUrl }
# 2) subir o dist e o worker (os caminhos da esquerda são os publicados):
curl -X POST -H "Authorization: Bearer $TOKEN" \
  -F "index.html=@fornecedores/dist/index.html" \
  -F "assets/<hash>.js=@fornecedores/dist/assets/<hash>.js" \
  -F "src/server.js=@fornecedores/src/server.js" "$UPLOAD_URL"
# 3) updateApp({ appId: "e424e2ab", uploadId, entrypoint: "src/server.js",
#               assets: ["index.html", "assets/<hash>.js", ...] })
```
Sem `assetConfig.not_found_handling: "single-page-application"` — o app não usa roteamento por URL, e o SPA-fallback sombrearia as rotas `/api/*`. Segredo do app: `SEED_ADMIN_PASSWORD` (senha inicial das contas de equipe — ver **Senhas**).

> ⚠️ **Nunca faça deploy a partir de código não-mergeado.** O deploy no GoDeploy só acontece a partir da branch `main` já atualizada (após `git pull`) e com o PR da mudança **mergeado**. Ver seção **Fluxo de trabalho com Git**.

## Plataforma de Cadastro de Fornecedores (`fornecedores/`)

Portal de **cadastro/homologação de fornecedores** da gocase: pasta `fornecedores/` (`index.html`, `src/App.jsx`, `src/main.jsx`, `src/server.js`, `vite.config.js`), publicada em https://gocase-cadastro-fornecedores.devgogroup.com/ com **banco próprio** (`env.DB`, SQLite do GoDeploy). O front-end está quase todo em `fornecedores/src/App.jsx` (seções demarcadas por `/* ===== ... ===== */`); o backend é `fornecedores/src/server.js`. Tailwind via CDN, ícones `lucide-react`, gráficos `recharts` (carregado sob demanda).

> **Histórico:** este repositório nasceu como Service Desk / RMA + Cadastro num só app. Em 10/2026 o Service Desk foi para o repositório [rodrigocosta-b2b/gocase-service-desk](https://github.com/rodrigocosta-b2b/gocase-service-desk) e o app GoDeploy `gocase-service-desk` (`4ff9134d`) passou para a Beatriz Nogueira. Aqui ficou só a plataforma de fornecedores.

- `fornecedores/src/App.jsx` nasceu do `src/App (1).jsx` do Service Desk (hoje no repositório `gocase-service-desk`), sem RMA: sem Troca/Garantia, Histórico pós-venda, Manuais e Normas, pré-análise por IA nem relatórios de RMA.
- **Dois acessos no mesmo app (público no GoDeploy):**
  - **Fornecedor — aberto, sem conta:** a página inicial é o formulário de Solicitação de Cadastro; obrigatórios: **CNPJ** (com validação dos dígitos), **e-mail do solicitante** (`emailSolicitante` — contato e chave de acompanhamento; pode ser diferente do e-mail do CNPJ na Receita, que fica em `dados.email`) e a IE. Ao digitar os 14 dígitos, `consultarCNPJ()` busca os dados na Receita Federal (CNPJá → CNPJ.ws → BrasilAPI, direto do navegador) e define a **Inscrição Estadual**: número (contribuinte), `ISENTO` (fonte confirma que não há IE ativa) ou "não verificada" (fornecedor preenche ou marca isento). Só o **CNPJ.ws** informa IE (o CNPJá aberto não traz) e ele limita ~3 consultas/min por IP. Há também "Acompanhar solicitação": basta **um** entre **e-mail do solicitante, CNPJ e protocolo** (com mais de um, todos precisam bater) e qualquer um deles dá acesso completo — documentos liberados e chat (decisão do negócio). Como o protocolo é sequencial, `GET /api/public/status` tem limite de **40 consultas a cada 15 min por IP** (`consultaLimitada()`, 429; reusa a tabela `login_attempts` com a chave `consulta:<ip>`; sem IP conhecido não limita).
  - **Equipe — login e senha validados no servidor:** portal interno (Dashboard, Cadastros, Clientes, Acervo, Usuários, Relatórios, Configurações, Minha conta — "Clientes" são as empresas que pedem o cadastro da BB Indústria/Go Comércio como fornecedora; a tela é o componente `Clientes`, view `clientes`). Sessão em cookie HttpOnly `gcf_session` (12 h; o token também vai em `Authorization: Bearer`). Toda rota fora de `/api/public/*`, `/api/health`, `/api/login` e `/api/logout` devolve 401 sem sessão de equipe — inclusive `/api/files/:id`.
- **Reseller (Datamart `raw.webgex_clientes_gocase`)**: consultado só no detalhe do chamado, pela equipe (`GET /api/reseller-lookup`, traz razão social, IE e contribuinte ICMS). O proxy de dados do GoDeploy só responde com a sessão GoDeploy do visitante, então não funciona para o formulário público.
- **Senhas:** a senha padrão antiga (publicada neste repositório, que é público) é recusada; contas que ainda a usam são trocadas no servidor pela do segredo `SEED_ADMIN_PASSWORD` (`setAppSecret`), que também semeia os admins num banco vazio. Senhas novas: mínimo 8 caracteres. Login tem limite de 8 erros a cada 15 min por e-mail. As contas `SEED_USERS` do cliente só valem no modo local.
- **Acervo de documentos:** cada documento tem arquivo e/ou link do Drive — **os dois são opcionais** (basta o arquivo) — e a opção **Envio automático**. Documentos com envio automático ficam disponíveis para download na tela de confirmação (e em "Acompanhar solicitação") assim que o fornecedor envia o pedido, via `/api/public/entrega/:token/:docId` (token aleatório por solicitação; o servidor relê o acervo a cada acesso, então desligar o envio automático ou excluir o documento revoga o download). Os demais ficam no chamado para a equipe enviar após a análise. Os pedidos do chamado (`docsEnviados[]`) acham o documento pelo `docId` e, se ele foi recriado no Acervo com outro id, por documento + empresa (`docDoAcervo()` no cliente e no worker). Formato do documento: `{ id, nome, descricao, arquivo: {url,name,type}|null, link, envioAutomatico }` (+ `tipo`/`url`/`arquivoNome`/`arquivoType` do formato antigo, ainda aceitos — ver `acervoPartes()` no cliente e no worker).
- **Lista colada:** no passo Documentos, o fornecedor pode colar a lista de documentos que precisa; `casarListaDocumentos()` marca as caixas sozinho (sem acento/pontuação, com sinônimos como CND/certidão negativa, RFB/federal; empates marcam todos). Itens sem correspondência vão no chamado como `docsNaoEncontrados`, junto com o texto original (`listaDocumentos`).
- **Regra de empresa gocase (BB Indústria × Go Comércio):** fornecedor **isento de IE** ou **venda de Gift** (a palavra "gift" na mensagem) → documentos da **Go Comércio**; fornecedor **com IE** → **BB Indústria**. O passo 1 exige a IE (número ou "isento"). Vale para todo documento que existe nas duas empresas — o par é reconhecido pelos campos `empresa`/`documento` do acervo (ver abaixo); o da outra empresa aparece como "não se aplica" e, se vier pela lista colada, é trocado pelo equivalente. Documentos que só existem numa empresa (ex.: CNDs da BB) seguem disponíveis. Na lista colada, empates entre BB e Go ficam só com a empresa da regra. O worker aplica a mesma regra (`empresaDoFornecedor`/`docForaDaRegra` em `server.js`) antes de liberar qualquer envio automático e grava `empresaGocase` e `docsEnviados[].foraDaRegra` no chamado.
- **Pares BB/Go por construção:** no Acervo, cada documento tem **Documento** (sem a empresa) + **Empresa gocase** (BB Indústria, Go Comércio ou nenhuma) e o nome exibido é sempre `Documento — Empresa`; a lista mostra "✓ par" ou "+ criar versão …" e impede duplicar o mesmo documento/empresa. O pareamento usa os campos `empresa`/`documento` (`empresaDe()`/`baseDe()`, no cliente e no worker); itens antigos são lidos do nome. Na primeira requisição o worker padroniza uma vez os documentos antigos (`normalizarAcervo()`, ex.: "CARTÃO CNPJ BB INDUSTRIA" → "CARTÃO CNPJ — BB Indústria", guardando `nomeOriginal`).
- **Envio manual pela equipe:** no chamado, cada documento pedido tem "Enviar ao solicitante" (usa o arquivo/link atual do acervo) ou "Anexar arquivo e enviar"; grava `docsEnviados[].liberado`, `liberadoTs`, `liberadoPor` e `arquivoEnviado`, cria o `entregaToken` se faltar e registra na linha do tempo. O fornecedor baixa em "Acompanhar solicitação" (com o CNPJ); "Cancelar envio" revoga na hora (a entrega pública usa `cache-control: no-store`). "Copiar aviso para o solicitante" copia o texto com o link, protocolo e CNPJ. O botão "Solicitar ajuste" saiu do chamado.
- **Quadro de Cadastros (Kanban):** os cards podem ser arrastados entre colunas (`moverStatus()` na raiz); a **coluna inteira** (altura do quadro) recebe o card — não só a área dos cards — e não há limite de cards por status. **Status** (`STATUS`, na ordem das colunas): Nova, Em análise, Aguardando devolutiva (`AGUARDANDO`), Submetido ao Jurídico/Fiscal/Financeiro, Concluída e **Recadastro**. Aprovada/Negada saíram: o worker migra uma vez os chamados nesses status para Concluída com um movimento explicando (`migrarStatusAntigos()`), o `PUT` converte se uma tela antiga mandar, e eles só aparecem no histórico (`STATUS_HIST`). O chamado não tem mais Aprovar/Negar: tem o seletor **Mudar status** (todos os status, inclusive em Concluída → Recadastro) que usa o mesmo `moverStatus()`. Status que pedem informação (Aguardando, Concluída, Recadastro, setores) abrem o modal da ação; os demais mudam direto. **Recadastro** é um novo ciclo: grava `cicloTs`, novo `prazo` (hoje + SLA padrão) e o SLA recomeça. Toda mudança passa por `confirmModal(status, obs, reqId)`, que registra movimento e notificação.
- **Consulta no Cadastros:** campo de busca acima dos filtros (vale para cards e lista) por solicitante (empresa, razão social, e-mail ou nome), nº do cadastro (ex.: "8", "008" ou o protocolo) ou CNPJ (com ou sem pontuação). A regra é `casaBusca()`, também usada na busca global do topo.
- **SLA calculado na hora:** use sempre `slaDe(r)` (de `calcSLAMetrics()`), nunca `r.sla` — esse campo é gravado como "DENTRO" na abertura e não muda. O prazo é a data `prazo` até o fim do dia (abertura + **SLA padrão**, gravado na solicitação como `slaDias`). O prazo **para de correr na conclusão** (`SLA_PARADO`: Concluída, e Aprovada/Negada dos movimentos antigos); conta a partir de `cicloTs` (recadastro) ou da abertura; `paradaSLA()` pega o início da sequência atual desses status nas movimentações (aprovada no dia 3 e concluída no dia 9 → cumpriu), e voltar para análise volta a contar; sem movimentações usa `aprovadoTs`/`finalizadoTs`/última atualização. Aberto: vencido se passou do prazo, "próximo" a menos de 24 h. **Concluída não mostra selo de SLA** (`slaSelo()` em cards, lista e cabeçalho; o card "Fora do SLA" do dashboard operacional ignora concluídas) — o resultado fica no histórico: painel do chamado ("Histórico: …"), dashboard gerencial, "Cumprim. SLA" e relatórios.
- **SLA padrão configurável:** Configurações → Regras de negócio → "SLA padrão (dias)" (inteiro de 1 a 90, padrão 7). Fica em `kv` (`config`), vem no `/api/bootstrap` (`config`) e é gravado por `PUT /api/config` — só ADMIN/GESTOR (o cliente desabilita o campo para os demais). Vale para as solicitações **abertas a partir da mudança** (o worker lê `getConfig()` em `POST /api/public/cadastro`); as já abertas mantêm o prazo que receberam. Os botões "Salvar SLA" e "Salvar configurações" gravam o valor; as caixas de "Notificações" da mesma tela ainda são só visuais.
- **Protocolo curto:** `CAD-AAAA-NNN` (3 dígitos no mínimo). Os do formato antigo de 6 dígitos (`CAD-2026-000008`) são renomeados uma vez no banco (`encurtarProtocolos()` no `ensureSchema`, inclusive nas notificações) e o formato longo continua aceito na consulta pública e no `PUT /api/requests/:id` (`protocoloCurto()`), para links e telas antigas.
- **Chat com o solicitante:** na consulta (por qualquer um dos três dados), cada solicitação traz um `acesso` (token aleatório de 48 hex, criado na primeira consulta e guardado em `acessoToken`) e o botão "Abrir chamado e chat" (`ChamadoFornecedor`): status, datas, documentos liberados e o chat — **sem** linha do tempo interna nem dados cadastrais. Rotas `/api/public/chamado/:acesso` (+ `/mensagens`, `/arquivo/:fileId`, que só serve anexos daquele chat). Mensagem do solicitante vai como `role: "cliente"`, reabre chamado Concluído/Negado e gera notificação interna. O `ChatPanel` é o mesmo dos dois lados (`fornecedor` liga o modo público); no portal interno o chat avisa que é visível ao solicitante e o `App()` recarrega solicitações/notificações a cada 45 s. Como a tela da equipe grava o chamado inteiro, o `PUT /api/requests/:id` **mescla** com o banco (`mesclarChamado()`: une chat e movimentos — na mesma mensagem vence a de `alteradoTs` mais recente —, preserva tokens) para não apagar mensagens enviadas enquanto a tela estava aberta. As mensagens ficam só no chat: a **linha do tempo** do chamado (`buildTimeline()`) mostra apenas movimentações de status e envios de documentos.
- **Editar/excluir no chat:** cada um edita ou exclui só as **próprias** mensagens — o solicitante as dele (`PATCH`/`DELETE /api/public/chamado/:acesso/mensagens/:msgId`, só `role: "cliente"`), a equipe as dela (`autorEmail`, ou o nome em mensagens antigas; grava pelo `PUT` do chamado). Editar grava `editadaTs` (aparece "· editada"); excluir marca `excluida` e esvazia texto/anexos (aparece "Mensagem apagada" e o anexo deixa de ser servido). Toda alteração grava `alteradoTs`, que decide a versão no `mesclarChamado()`.
- **"Solicitante" em vez de "fornecedor":** nos textos da plataforma quem pede o cadastro é o **solicitante** (o nome "Cadastro de Fornecedores" da plataforma ficou). O autor das mensagens dele é o nome tirado do e-mail do solicitante (`nomeDoEmail()`/`nomeSolicitante()`, no cliente e no worker: `karliene.oliveira@gocase.com` → "Karliene Oliveira"; ignora números e o `+tag`, conectivos como "da/de/dos" ficam minúsculos). O modal de Aprovar tem só "Observações internas" (o campo de código do fornecedor no ERP saiu).
- **Chamado jurídico no GoService:** no chamado (e sozinho ao submeter ao Jurídico) o modal `ChamadoJuridicoGoService` monta o pedido do formulário **Jurídico – Contratos** do GoService (GLPI/Formcreator, formulário 60) **a partir do próprio chamado** (`analisarDocsJuridico()`): lê os documentos do solicitante (anexos do formulário e do chat; texto dos PDFs via pdf.js carregado sob demanda + nome do arquivo), classifica cada um (`classificarDocumento()`: Código de Conduta, NDA, Ordem de Compra, Contrato ou outro) e o de maior prioridade define o **objeto** (NDA → Acordo de Confidencialidade, Código de Conduta → Código de Conduta, demais → Contratos com Clientes); o **tipo** compara o documento principal com a **minuta padrão do Acervo** (documento com "minuta" no nome, precisa ter **arquivo**): mesmo arquivo (SHA-256) ou texto ≥ 80% igual (Jaccard de palavras, `SEMELHANCA_MINUTA`) → "minuta modelo GoGroup"; diferente → "minuta da outra parte"; sem documento do cliente → modelo GoGroup (sem minuta com arquivo no Acervo, fica "outra parte" com aviso); no empate de prioridade vale o documento que não é a minuta; a **empresa** vem de `empresaGocase` com o CNPJ da matriz; o maior valor em R$ encontrado (documentos, mensagem, lista colada, chat do cliente) sugere a faixa. Tudo editável antes de abrir. Fixos: área B2B, gestor `igor.morais`, aditivo "Não" (`GOSERVICE_FIXOS`). O pedido vai por `window.postMessage` para a **extensão do Chrome** em `extensao-goservice/` (instalação no LEIAME da pasta), que abre o formulário e preenche — **nunca envia**; quem está logado confere e clica em Enviar. A plataforma detecta a extensão pelo atributo `data-gcf-goservice` do `<html>` e grava `goserviceJuridico` + um movimento no chamado. Se o formulário do GoService mudar, ajuste os ids `formcreator_field_*` no topo de `goservice-preencher.js`.
- `fornecedores/src/server.js` documenta todas as rotas no cabeçalho.

## Fluxo de trabalho com Git (OBRIGATÓRIO)

**Toda mudança de código passa por branch → PR → merge → deploy.** Nunca comite direto na `main`, nunca faça deploy de trabalho não-mergeado. Este fluxo é obrigatório — siga-o sem precisar perguntar.

- **O Claude executa os comandos Git/`gh` diretamente** (via a ferramenta Bash/PowerShell), sem pedir ao usuário para rodá-los. Faça o ciclo completo por conta própria — criar branch, commitar, `push`, abrir o PR (`gh pr create`), dar `pull` antes do merge e mergear (`gh pr merge`) — e só pare para confirmação em ações destrutivas ou irreversíveis (ex.: `push --force`, apagar branch remota, deploy em produção). Não é preciso pedir permissão a cada `git`/`gh` de rotina.
- **Repositório:** [rodrigocosta-b2b/Projeto-Cadastro-e-RMA](https://github.com/rodrigocosta-b2b/Projeto-Cadastro-e-RMA) (remote `origin`, branch padrão `main`).
- **Git já está configurado globalmente:** `user.name`/`user.email` definidos e `credential.helper=manager` (Git Credential Manager) cuida da autenticação no push.
- **`gh` (GitHub CLI) instalado e autenticado globalmente.** Use-o para criar e mergear PRs por linha de comando: `gh pr create --fill --base main`, `gh pr merge --squash --delete-branch`, `gh pr status`. O `gh` também serve de credential helper do Git para HTTPS.

**Passo a passo de cada mudança:**

```bash
# 1) Partir da main atualizada
git checkout main
git pull origin main                    # SEMPRE dê pull antes de começar

# 2) Criar a branch da mudança (prefixos: feat/, fix/, chore/, docs/)
git checkout -b feat/descricao-curta

# 3) Fazer as alterações, commitar
git add -A
git commit -m "mensagem descritiva em pt-BR"

# 4) Publicar a branch e abrir o PR
git push -u origin feat/descricao-curta
gh pr create --fill --base main         # abre o Pull Request pela CLI

# 5) ANTES do merge: SEMPRE dar pull para integrar o que entrou na main
git checkout main
git pull origin main
git checkout feat/descricao-curta
git merge main                          # resolver conflitos aqui, se houver
git push                                # atualiza o PR

# 6) Mergear o PR na main
gh pr merge --squash --delete-branch    # merge + remove a branch já integrada

# 7) SÓ ENTÃO fazer o deploy — a partir da main mergeada e atualizada
git checkout main
git pull origin main
npm install && npm run build            # ver seção Deploy (GoDeploy)
```

**Regras invioláveis:**
1. Nenhum commit direto na `main` — toda mudança nasce numa branch.
2. Toda branch vira um **Pull Request** antes de entrar na `main`.
3. **Sempre `git pull` antes do merge** (passo 5) — a `main` precisa estar integrada na branch antes de mergear.
4. O PR precisa estar **mergeado na `main`** antes de qualquer deploy no GoDeploy.
5. Não versionar `node_modules/`, `dist/` nem segredos (`.env*`) — ver `.gitignore`.


## Arquitetura e convenções

- **Raiz `App()`** (fim de `App.jsx`): sem sessão mostra o acesso público (`PublicShell` → `ExtNovaCad` / `ConsultaStatus` / `Login`); com sessão de equipe mostra o `Shell` do portal interno. `view` é a tela atual e `nav(view, id)` troca de tela — ao criar uma tela, registre-a no mapa de `view` do `App()` e no `MENU.interno`.
- **Sessão expirada (12 h) com a tela aberta:** `apiJSON()` chama `_aoSessaoExpirada` em todo 401 de rota da equipe, e o `App()` mostra `SessaoExpirada` (senha por cima da tela). `db.saveRequest()`/`saveNotification()` **nunca descartam em silêncio**: o que não gravou fica em `_pendentes` (por cima do que vier no polling via `db.comPendentes()`) e `db.gravarPendentes()` regrava depois do novo login (o `PUT` mescla chat/movimentos). `db.uploadFile()` lança erro em vez de guardar base64 no chamado.
- **Persistência:** módulo `db` do `App.jsx` fala com o worker. O modo é detectado uma vez (`GET /api/health`): com worker → remoto; sem worker (dev/preview) → `localStorage` (chaves `gocase_forn_*`). Cada mutação atualiza o estado React e persiste só a entidade tocada (`db.saveRequest`, `db.saveAcervoDoc`, …). Ao criar rota nova, adicione o método no `db` (com o ramo local) e a rota no `server.js` — e decida se é pública (`/api/public/*`) ou de equipe.
- **Arquivos:** o formulário público (e o chat do solicitante) aceita **qualquer documento** até 10 MB — Word, Excel, PDF, imagens, ZIP etc. — validado **pela extensão**: só programas, scripts e páginas web são recusados (`PUBLIC_FILE_BLOQUEADAS` no cliente = `EXTENSOES_BLOQUEADAS` no worker; 415). `tipoArquivoPublico()` grava o tipo canônico da extensão (`TIPO_POR_EXTENSAO`; desconhecida → `application/octet-stream`; no Windows um .csv chega como `application/vnd.ms-excel` ou sem tipo). Ao servir (`fileResponse()`), só imagens, vídeos MP4/MOV e PDF abrem no navegador (`TIPOS_INLINE`); o resto vai como download, com `nosniff`, e tipos ativos (HTML, SVG, XML, JS — `TIPO_ATIVO`) saem como octet-stream — vale também para arquivos enviados pela equipe. `db.uploadFile()` (equipe) e `db.uploadPublicFile()` (formulário) guardam o arquivo no banco e devolvem `{ id, name, type, size, url: "/api/files/:id" }`; não guarde base64 no objeto da solicitação. Para abrir um documento use `abrirDoc(refOuUrl)` (visualizador embutido `DocViewer`), nunca `window.open`.
- **Tema:** paleta mutável `C` reescrita por `applyPalette()` a partir de `LIGHT`/`DARK` (altere essas, não `C`); `resolveTheme` trata `"auto"`. As duas paletas são azuis: `coral` é só o nome histórico da cor de destaque (claro `#3F7FE0`, escuro `#3A6FC4`) — não volte o rosa. `page` é o fundo da página (branco no claro) e `bg` o preenchimento suave de chips, colunas do quadro e balões; `danger` é o vermelho semântico.
- **Logo:** `LogoMarca` (ficha de cadastro com selo de check, cores fixas) no cabeçalho público, no portal interno e no login; o mesmo SVG é o favicon embutido (data URI em base64) no `index.html` — mudou um, mude o outro.
- **Estilo:** Tailwind utilitário + `style={{ color: C.x }}`. Átomos: `Pill`, `Card`, `StatCard`, `Btn`, `Field`, `FileUpload`.
- **Avisos no canal do Slack:** tudo vai para o canal da equipe (`config.canalSlack`, padrão `cadastro-fornecedor-b2b`, editável em Configurações; nome ou id). Na **abertura** (`POST /api/public/cadastro` → `avisarAbertura()`) sai a mensagem principal do chamado (cliente, CNPJ, solicitante, empresa gocase, prazo) e o worker grava `req.slackThread` `{canal, ts}`. Cada **mudança de etapa**, **documento liberado** e (opcional) **mensagem da equipe no chat** vira resposta na conversa dessa mensagem (`PUT /api/requests/:id` → `avisarSolicitante()` compara com a versão do banco); chamado sem mensagem principal ganha uma na primeira atualização. Toda mensagem **marca o solicitante** (`<@id>` por `users.lookupByEmail` no e-mail da abertura, guardado em `req.slackUsuarioId`; sem conta no Slack vai o e-mail em texto). Cada tipo liga/desliga em `config.avisosSlack` (padrão: abertura, etapa e documentos ligados; chat desligado). Token de bot (`xoxb-…`) só no segredo **`SLACK_API`** do GoDeploy (aceita também `SLACK_BOT_TOKEN`; sem token de bot nada é enviado — link de webhook não serve). O bootstrap só informa `slackConfigurado` e `slackTipo` (`bot`/`webhook`/`desconhecido`), nunca o valor; em Configurações, **Testar conexão** chama `POST /api/slack/teste` (`auth.test`, não posta nada). Escopos do app do Slack — só estes: `users:read` + `users:read.email` (`slackUsuarioPorEmail()`) e `chat:write` (`slackPostar()`); o app precisa estar no canal (`/invite`). Cada aviso fica em `req.avisos` (com `chave`, sem repetir); `slackThread`, `slackUsuarioId` e `avisos` são só do servidor (`mesclarChamado()` preserva). `SLACK_API_BASE` só aponta para um Slack falso em teste local.
- **E-mail:** `notifyEmail()` só funciona com `NOTIFY_API` preenchido (vazio por padrão). Chaves de terceiros vão por `setAppSecret`, nunca no cliente.
- **Teste local de ponta a ponta:** sem wrangler; dá para rodar o worker real sobre SQLite com `sql.js` num servidor Node simples que serve `fornecedores/dist/` e encaminha `/api/*` para o `fetch` do `server.js`.
