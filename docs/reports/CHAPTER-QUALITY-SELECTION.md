# Seleção de fonte por qualidade — como guardar a melhor versão de um capítulo

| Campo | Valor |
|-------|-------|
| **Status** | 🟡 Em andamento — F1 a F5 implementadas, com as diferenças das seções 2.6 e 2.7; falta conferir comparações reais (seção 5) |
| **Cobertura** | 100 % do código (6 de 6 tarefas); a conferência em produção continua aberta |
| **Esforço** | 10,5–14,5 dias-dev para o escopo completo; 2–2,5 d para o mínimo viável |
| **Depende de** | Nada para F1 e F2; F3 depende de F1, de F2 e da issue #114 |

---

## 1. Estado atual — evidências

### O que existe

Cada livro guarda várias URLs em `originalUrl` (`book.entity.ts:85-89`), e a atualização pede um
*scrape* para cada uma cujo site esteja ativo (`book-content-update.service.ts:124-164`). O primeiro
resultado que chega cria o capítulo. Os seguintes são descartados quando o par idioma e índice já
existe (`book-content-update.service.ts:213-222`), o que o banco também impõe
(`chapter.entity.ts:28`).

A URL descartada não é gravada: `Chapter.originalUrl` guarda uma só (`chapter.entity.ts:47-52`).
Um *upgrade* posterior não teria de onde baixar.

### O que não existe

```bash
git grep -nE "compareQuality|bestSource|qualityScore" 5d4f8a0 -- src
# → 0 resultados
```

### ⚠️ Parte do `Page.metadata` não descreve a fonte

O `file-processor` recodifica tudo em WebP antes de medir, com qualidade 80 por padrão
(`file-processor/internal/processor/config.go:94`):

| Campo | O que mede de fato | Onde | Serve para comparar? |
|---|---|---|---|
| `width`, `height` | A imagem da fonte | `file-processor/internal/processor/metadata.go:83-84` | Sim |
| `sizeBytes` | O **nosso** WebP; em reprocessamento de um arquivo que já é WebP, o arquivo como estava (`engine.go:145-164`) | `file-processor/internal/processor/engine.go:189` | Sim, como medida de detalhe |
| `formatOrigin` | O formato da fonte | `file-processor/internal/processor/metadata.go:85` | Pouco |
| `entropy` | *Bytes* do arquivo comprimido: da fonte em página normal, do nosso WebP em fatia | `metadata.go:65`, `engine.go:247` | **Não** |

Páginas enviadas à mão começam com o `sizeBytes` do arquivo original e sem `formatOrigin`
(`book-upload.service.ts:560-566`). Isso dura só até o processamento terminar: `saveBufferFile` também
publica o arquivo para o `file-processor`, e o resultado substitui o `metadata` inteiro
(`typeorm-page-repository.adapter.ts:133-138`). Depois disso, **nada as distingue** de uma página
raspada.

### Medição

Seis páginas reais de um mesmo capítulo, convertidas para WebP com qualidade 80 pelo ImageMagick.
Uma execução; a codificação é determinística, e o tamanho não depende de carga da máquina.

| Versão | Largura | WebP (kB) | *Bytes* por pixel | Entropia |
|---|---|---|---|---|
| Original | 1.832 | 7.850 | 0,275 | 7,974–7,985 |
| Reduzida a 50 % | 916 | 1.953 | 0,273 | 7,977–7,983 |
| Reduzida e ampliada de volta | 1.832 | 4.041 | 0,141 | 7,972–7,982 |
| Recomprimida em JPEG 25 | 1.832 | 7.162 | 0,251 | 7,938–7,971 |
| Em tira, fatiada em outra altura | 1.832 | 7.893 | 0,276 | 7,937–7,953 |

A entropia é praticamente **a mesma** em todas as versões e fica fora da fórmula. Os *bytes* por
pixel caem pela metade na imagem ampliada, que a largura sozinha tomaria por original.

### Precedentes no código

- `typeorm-page-repository.adapter.ts:143-182` — troca as páginas em uma transação, com trava no
  capítulo. **divergir, porque…** ele abre a própria transação (`:147`), e o *upgrade* precisa reler,
  comparar, guardar as páginas antigas e trocar sob a mesma trava.
- `chapter-scraping.shared.ts:207-221` — uma falha não altera capítulo `READY`. **reutilizar**.
- `chapter-scraping.job.ts:57-87` — ignora capítulo `READY`. **divergir, porque…** o *upgrade* age
  exatamente sobre capítulos prontos e precisa de um envio próprio.
- `books-image-update.strategy.ts:84-107` — entrega o resultado do processamento a páginas e capas.
  **reutilizar**, com as páginas candidatas como terceiro destino.
- `chapter-scraping.shared.ts:319-352` — junta à página o resultado que chegou antes ou durante a
  gravação. **reutilizar**: o *scraper* pede o processamento antes de publicar a conclusão.

### Não-objetivos

- Combinar páginas de fontes diferentes no mesmo capítulo.
- Avaliar tradução, créditos ou censura.
- Substituir páginas enviadas à mão.

---

## 2. As cinco decisões de design

### 2.1 Como escolher a fonte

| Opção | Requisições extras | Armazenamento extra | Acerto | Base | Veredicto |
|---|---|---|---|---|---|
| Prioridade por site, definida pelo administrador | 0 | 0 | Erra quando a fonte preferida publica um capítulo ruim [modelado] | `book-content-update.service.ts:127` já carrega o site | **Recomendada** como filtro |
| Amostragem antes do *download* | 1 abertura da página no navegador, mais a amostra, por capítulo candidato [modelado] | 0 | Vê o arquivo da fonte, mas só parte das páginas [modelado] | [modelado] | Rejeitada: a lista de imagens só existe depois da extração, que é a parte cara |
| Comparação após o *download* | 1 *scrape* completo por capítulo candidato | 1 versão a mais até o fim do prazo de desfazer | 9 de 10 pares da seção 2.3 | Medição da seção 1 | **Recomendada** como decisão final |

As duas recomendadas se completam: a prioridade decide **se vale baixar**, e a medição decide **se
troca**. Só há *download* extra quando a prioridade da candidata é maior que a da fonte atual.
`triedAt` registra a última comparação de cada fonte: o administrador a vê e pode pedir outra, e um
futuro disparo automático não repete a mesma fonte. Com todas as prioridades em zero, nada muda.

### 2.2 Fórmula

Para cada página válida (não apagada, com `width`, `height` e `sizeBytes` maiores que zero):

- **página dupla:** `width ≥ 1,6 × largura mediana` e `width > height`. Conta como duas páginas;
- **comprimento** `L = Σ (height / width)`, com peso 4 na página dupla;
- **largura efetiva** `W = √(Σ (width × height) / L)`, limitada a 2.000;
- **densidade** `D = Σ sizeBytes / Σ (width × height)`;
- **nota** `S = W × D × F`, com `F = 0,9` se a maioria das páginas vier de GIF, senão 1.

`L` não muda quando a mesma tira é fatiada em outra altura, nem quando **menos da metade** dos arquivos
é de páginas duplas. Com metade ou mais, a mediana vira a largura da página dupla, `L` cai e o par sai
como incomparável: o erro é para o lado seguro. A contagem de páginas não entra na nota.

A candidata é **melhor** somente se **todas** valerem:

1. `|L(candidata) − L(atual)| ≤ min(0,5 × mediana(height / width) da atual; 0,7)`;
2. `W(candidata) ≥ 0,95 × W(atual)`;
3. `S(candidata) ≥ 1,15 × S(atual)`;
4. as duas têm `formatOrigin` em todas as páginas, e nenhuma ainda está em `processing/`;
5. o capítulo não tem páginas enviadas à mão (`manualPages`, seção 2.4).

A regra 1 é absoluta de propósito: equivale a cerca de meia página. Um limite percentual deixaria
passar uma página faltando em capítulos longos (3 % de 40 páginas é mais que uma página). Fora dela o
par é **incomparável**; se só a 2 ou a 3 falhar, a candidata é **pior**.

O administrador vê as duas versões e pode aplicar uma candidata incomparável ou pior, com confirmação
explícita. É assim que uma fonte completa substitui um capítulo ao qual **já faltam** páginas: a regra 1
sempre recusa esse par.

As regras 4 e 5 não podem ser ignoradas. A regra 5 e a parte da regra 4 que trata da versão atual são
conferidas **antes** de pedir o *download*. Se uma das duas falhar na comparação, não há decisão: o
*upgrade* termina em `failed`, com o motivo, e `triedAt` não é gravado.

### 2.3 Calibração

Consulta do apêndice executada em MySQL 8.4. Os sete primeiros pares usam os metadados medidos na
seção 1; os três últimos são páginas sintéticas, para testar capítulos longos e páginas de alturas diferentes:

| Atual → candidata | Diferença de `L` (limite) | Razão de `S` | Decisão | Correta? |
|---|---|---|---|---|
| Reduzida → original | 0,00 (0,70) | 2,01 | Troca | ✅ |
| Ampliada → original | 0,00 (0,70) | 1,94 | Troca | ✅ |
| Reduzida → ampliada | 0,00 (0,70) | 1,03 | Mantém | ✅ |
| Original → em tira | 0,00 (0,70) | 1,01 | Mantém | ✅ |
| Original → com página dupla | 0,00 (0,70) | 1,00 | Mantém | ✅ |
| Original → sem uma página | 1,42 (0,70) | 1,01 | Incomparável | ✅ |
| JPEG 25 → original | 0,00 (0,70) | 1,10 | Mantém | ⚠️ Não |
| 40 páginas de 900 px → 40 de 1.400 px | 0,00 (0,70) | 1,56 | Troca | ✅ |
| 40 páginas de 900 px → 39 de 1.400 px | 1,42 (0,70) | 1,56 | Incomparável | ✅ |
| 10 páginas baixas e 1 alta → 9 e 1, com o dobro da largura | 0,60 (0,30) | 2,00 | Incomparável | ✅ |

O par do JPEG 25 é uma **cegueira conhecida**: depois da nossa recodificação, a compressão forte da
fonte quase não aparece. Nos arquivos de entrada a diferença é de 2,3 vezes (8.390 kB contra
3.679 kB). Corrigir exige que o `file-processor` publique o tamanho do arquivo recebido (F5).

### 2.4 Modelo de dados e contrato

| Onde | Mudança | *Migration* |
|---|---|---|
| `websites` | `chapterPriority int not null default 0` | Sim |
| `chapter_sources` | **novo**: `id`, `chapterId`, `url`, `listedIndex`, `specificSelector`, `scanGroups` (JSON, como veio da raspagem), `failedAt`; único em `chapterId` + `url`. `triedAt` entra com F3 | Sim |
| `chapter_upgrades` | **novo**: `id`, `chapterId`, `sourceId` (nulo se a fonte deixar de ser do capítulo), `status`, `decision`, `failureReason`, `previousUrl`, `previousSelector`, `previousScanGroupIds`, `expiresAt` | Sim |
| `chapter_upgrade_pages` | **novo**: `upgradeId`, `role` (`candidate` ou `previous`), `index`, `path`, `metadata`; índice em `path` | Sim |
| `chapters` | `manualPages boolean not null default false`, verdadeiro nos envios (`book-upload.service.ts`) e falso quando `replaceChapterPages` troca todas as páginas; o índice único de `chapter.entity.ts:28` permanece | Sim |
| Kafka, API ↔ *scraper* | Nenhum campo novo | Não |
| Kafka, `image.processing.completed` | `sourceSizeBytes` opcional, só em F5 | Não |

As páginas candidatas ficam em linhas, e não em JSON, porque o resultado do processamento procura a
página pelo `path` e uma imagem alta vira várias páginas. Em linhas, isso reaproveita a lógica de
`updateBatch` e `expandPage`, e dois resultados simultâneos não se sobrescrevem.

`manualPages` não alcança o passado: os envios anteriores à coluna **não podem ser identificados**.
Por isso o disparo começa manual.

O contrato com o *scraper* não muda. A lista de capítulos do livro já traz `url` e `scanGroups`
(`books-kafka.consumer.ts:46-75`), que é tudo o que `chapter_sources` guarda. E o `jobId` do pedido já volta na conclusão
(`books-kafka.consumer.ts:85-101`; no *scraper*, `internal/models/models.go:79-85`). O pedido de
*upgrade* usa `upgrade-<id>`; o normal usa `chapter-<id>-<data>` (`chapter-scraping.shared.ts:122`).

### Ciclo do upgrade

| Status | Entra quando | Sai para |
|---|---|---|
| `requested` | A linha é gravada **antes** de emitir o pedido, sem o `specificSelector` da fonte antiga | `staged`, `failed`, `expired` |
| `staged` | A conclusão chega: grava as páginas candidatas e junta os resultados que chegaram antes | `compared`, `failed`, `expired` |
| `compared` | Nenhuma candidata está mais em `processing/`; quem grava o último resultado compara, copia as páginas atuais como `previous` e grava `decision` (`better`, `worse` ou `incomparable`) | `applied`, `closed` |
| `applied` | O administrador confirma e a troca é feita | `reverted`, `closed` |
| `failed`, `expired`, `reverted` | — | `closed` |

`closed` é o fim, e só ele apaga arquivos:

| Vem de | Quando | Arquivos apagados |
|---|---|---|
| `compared` | O administrador recusa, ou 30 dias sem resposta [modelado] | `candidate` |
| `failed`, `expired`, `reverted` | Na próxima execução do *job* | `candidate` |
| `applied` | 30 dias após a troca [modelado] | `previous` |

- **O prefixo decide o caminho.** Uma mensagem `upgrade-` nunca chega a `finalizeChapterScraping`,
  mesmo que a linha não seja encontrada; nesse caso, registra o erro e para. O mesmo vale para
  `scraping.chapter.failed` (`books-kafka.consumer.ts:628`), que só encerra o *upgrade*.
- **As leituras usam `force_master`**, como em `chapter-scraping.job.ts:70`, por causa da réplica.
- **Um *upgrade* por capítulo.** Só se cria outro quando o anterior está em `closed`, verificado com o
  capítulo travado. Dois encadeados poderiam desfazer para arquivos já apagados.
- **O capítulo precisa estar em `READY`, sem pedido normal pendente** (`pendingChapterRequestKey`). Vale ao
  criar o *upgrade* e, com o capítulo travado, na troca e ao desfazer. Um *reset* só muda o status e
  mantém as páginas (`chapter.service.ts:187-207`): sem essa regra, a conclusão dele chegaria depois e
  gravaria por cima, deixando páginas de uma fonte com a URL e os créditos de outra.
- **A troca é uma transação só:** trava o capítulo, relê as páginas, refaz a cópia `previous` e a
  comparação, troca, e atualiza `Chapter.originalUrl`, o seletor e os créditos de `scanGroups`. Se a
  decisão mudou desde a confirmação, não troca. Sem atualizar a URL, um *reset* baixaria a fonte antiga
  de novo; sem atualizar os créditos, o capítulo creditaria o grupo errado para sempre, porque
  `creditChapters` só completa capítulos sem crédito.
- **Desfazer só vale se nada mudou depois da troca.** Com o capítulo travado, os `path` de `pages` ainda
  são os de `candidate` e `manualPages` é falso. Se houve envio manual, *reset* ou exclusão de páginas,
  o pedido é recusado.
- **As páginas salvas pelos leitores mudam de página antes.** `saved_pages` guarda anotações e é apagada
  em cascata com a página (`saved-page.entity.ts:31-33`), e `replaceChapterPages` apaga todas quando a
  contagem muda (`typeorm-page-repository.adapter.ts:168-180`). Na mesma transação, na troca e ao desfazer:
  grava as páginas novas, aponta cada salva para a página na mesma fração de `L` e só então apaga as
  antigas. Se duas do mesmo leitor caem na mesma página, viram uma, com os dois comentários, e só é
  pública se as duas eram. Desfazer devolve a posição aproximada e não separa as que se juntaram.
- **Antes de apagar um arquivo**, o *job* confirma que nenhuma linha de `pages` nem de um *upgrade* fora de
  `closed` usa o `path`. As linhas dos fechados ficam como histórico, sem proteger arquivos; contá-las
  impediria para sempre a exclusão de versões já trocadas. Nenhuma limpeza automática atual apagaria esses arquivos: a das 3 h só lista órfãos
  (`file-cleanup.cron.ts:47-77`).
- **`expired`:** 24 h sem conclusão ou sem processamento [modelado], pelo agendador de recuperação.

### 2.5 O que não fazer

- **Não passar a candidata por `finalizeChapterScraping`.** Ele substitui as páginas sem comparar
  (`chapter-scraping.shared.ts:282`), e a proteção de `:207-221` cobre apenas falhas.
- **Não guardar a candidata só no Redis.** O resultado do processamento expira em uma hora
  (`books-image-update.strategy.ts:97-98`).
- **Não trocar sem confirmação na primeira versão.** A comparação roda sozinha; a troca, não.
- **Não aprender a prioridade automaticamente agora.** Sem os dados de `chapter_upgrades`, seria
  um palpite.

### 2.6 O que a implementação mudou em relação à proposta

- **A prioridade também vale no primeiro *download*.** O campo se chama `chapterPriority`, porque a capa
  ganhou a sua, `coverPriority`. Um capítulo sem páginas é baixado do site com o maior valor.
- **Espera de até 60 s.** Se um site com prioridade maior ainda não listou o capítulo, o *download*
  espera, e depois usa o melhor site conhecido.
- **Uma falha troca de site.** `failedAt` guarda a última falha de cada fonte, e a próxima tentativa usa
  outra. Só conta a resposta do *scraper*: uma falha do Kafka não diz nada sobre o site. Um
  *download* concluído apaga as falhas.
- **Sem `websiteId`.** O site sai do *host* da URL, como no resto do código, e acompanha uma mudança de
  cadastro.
- **Com `listedIndex`.** O índice com que o site listou a página. Se ele muda depois, o site corrigiu a
  numeração: a página deixa de ser fonte do capítulo antigo e vai para o certo, que é criado se faltar.
  Enquanto um capítulo usa a página, nada muda; a correção vale quando ele passar para outra. A página
  que criou um capítulo antes desta mudança não tem o índice guardado, então a correção dela não é vista.
  Um *upgrade* aberto feito de uma página corrigida continua existindo, mas não pode mais ser aplicado.
- **Com `specificSelector`.** Sem ele, voltar a uma fonte perderia o seletor do capítulo. O pedido de
  *upgrade* usa o seletor da fonte candidata.
- **Prazos em um *job* próprio.** `ChapterUpgradeCron` roda de hora em hora. Ele encerra um vencido só na
  execução seguinte, para uma imagem atrasada ainda achar a sua página.
- **Decisão desatualizada.** Se a comparação mudou, a troca é recusada, e a decisão nova fica gravada para
  o administrador ver.

### 2.7 O tamanho do arquivo recebido (F5)

A proposta trocava `sizeBytes` por `sourceSizeBytes` na nota quando as duas versões o tivessem. ⚠️ A
medição mostrou que isso criaria trocas erradas, então o campo **confirma** a nota, e não a substitui.

Seis páginas do mesmo título da seção 1, com o ImageMagick: razão de `S` (candidata sobre atual) com o
nosso WebP e com o arquivo recebido. Uma execução; a codificação é determinística.

| Atual → candidata | Nosso WebP | Recebido | Só com o recebido (1,15) | Regra adotada | Correta? |
|---|---|---|---|---|---|
| JPEG 15 → original | 1,19 | 3,23 | Troca | Troca | ✅ |
| JPEG 25 → original | 1,09 | 2,27 | Troca | Troca | ✅ |
| JPEG 50 → original | 1,05 | 1,56 | Troca | Mantém | ⚠️ Não |
| JPEG 35 → original | 1,02 | 1,78 | Troca | Mantém | ⚠️ Não |
| JPEG 15 → JPEG 25 | 1,10 | 1,43 | Troca | Mantém | ⚠️ Não |
| JPEG 25 → o mesmo, regravado em 95 | 1,00 | 2,87 | Troca errada | Mantém | ✅ |
| Original → o mesmo, regravado em 95 | 1,00 | 1,56 | Troca errada | Mantém | ✅ |
| Original → JPEG 25 regravado em 95 | 0,92 | 1,27 | Troca errada | Mantém | ✅ |
| Reduzida → ampliada em JPEG 98 | 1,03 | 1,99 | Troca errada | Mantém | ✅ |
| Reduzida → ampliada em PNG | 1,03 | 2,59 | Troca errada | Mantém | ✅ |

**Regra 3, completa:** `S(candidata) ≥ 1,15 × S(atual)`; ou `≥ 1,07`, se a razão com os arquivos recebidos
também for de 1,5 ou mais, com todas as páginas das duas versões no mesmo formato e com o tamanho.

- O par do JPEG 25 da seção 2.3 passa a ser decidido certo. Os três erros que restam são para o lado
  seguro: a versão atual fica, e o administrador ainda pode trocar.
- Os limites 1,07 e 1,5 vêm de **um único título**, como o de 1,15 (seção 6).
- O `file-processor` omite o campo no reprocessamento, que pode ler o nosso próprio arquivo. A API então
  mantém o tamanho e o formato de origem que a página já tinha.
- Uma fatia recebe a parte do arquivo proporcional à sua altura.
- Os capítulos já guardados não têm o campo, e seguem com a regra de 1,15.

---

## 3. Plano de implementação

| Fase | Conteúdo | Esforço |
|---|---|---|
| **F1** | `chapterPriority`, `chapter_sources` e `manualPages` (marcar e limpar); `syncChapters` grava a URL e os grupos hoje descartados | 2–2,5 d |
| **F2** | Função pura no domínio: nota por capítulo e decisão por par | 1–1,5 d |
| **F3** | *Upgrade* pedido pelo administrador, com filtro de prioridade: baixa, compara e mostra o resultado **sem trocar**; recusa, prazos e *job* que apaga os arquivos | 3,5–4,5 d |
| **F4** | Confirmar a troca e desfazer, com páginas salvas e progresso de leitura; recusar conclusão normal antiga | 3–4 d |
| **F5** | `file-processor` publica `sourceSizeBytes` e a API o grava; a nota usa o campo **só se as duas versões** o tiverem em todas as páginas | 1–2 d |

**Mínimo viável:** F1 ≈ 2–2,5 d. Já evita perder as fontes alternativas.
**Escopo completo:** F1–F5 ≈ 10,5–14,5 d.

A ordem importa: F1 antes de tudo, porque cada dia sem ela descarta URLs que não se recuperam sem
um novo *scrape* do livro.

### Tarefas prontas para abrir

```bash
gh issue create --title "books: keep the alternate source URLs of a chapter" \
  --body "Boundary: chapterPriority on websites, chapter_sources table, manualPages on chapters set by uploads and cleared when every page is replaced, syncChapters writes the source it skips, with its scan groups. No download, no replacement. Refs #223"
gh issue create --title "books: score and compare chapter versions from Page.metadata" \
  --body "Boundary: pure domain functions with the formula and rules of docs/reports/CHAPTER-QUALITY-SELECTION.md section 2.2 and the ten pairs of 2.3 as tests. No query of pairs: they only exist after the next task. Refs #223"
gh issue create --title "books: download a better source of a chapter and compare it" \
  --body "Boundary: chapter_upgrades and chapter_upgrade_pages, admin trigger, chapterPriority filter, triedAt as information for the admin, who may ask again, one open upgrade per chapter, only for READY chapters with no pending request, rules 4 and 5 checked before the request, upgrade- job ids, late and split images, copy of both versions, refusal, expiry and file deletion. Shows the result and never replaces pages. Depends on the two above and on #114. Refs #223"
gh issue create --title "books: apply and undo the upgrade of a chapter" \
  --body "Boundary: replacement in one transaction with previous pages, originalUrl, selector and scan group credits; explicit override of rules 1 to 3; undo for 30 days, refused when the pages changed since; both only for READY chapters with no pending request; saved pages and reading progress move to the same fraction of the chapter in the same transaction; a stale ordinary completion of a READY chapter is ignored by jobId. Refs #223"
gh issue create -R gatuno-manga/file-processor --title "metadata: publish the size of the received file" \
  --body "Boundary: sourceSizeBytes next to sizeBytes in image.processing.completed. Refs gatuno-manga/api#223"
gh issue create --title "books: score chapters by the size of the received files" \
  --body "Boundary: sourceSizeBytes in ImageMetadata and in the score, only when both versions have it on every page; new calibration of the 1.15 threshold. Depends on the file-processor task. Refs #223"
```

### Perguntas da issue

1. **Evitar o *download* ou permitir *upgrade*?** *Upgrade*, filtrado por prioridade.
2. **Prioridade manual ou aprendida?** Manual; `chapter_upgrades` acumula os dados para rever isso.
3. **Contagem de páginas diferente?** Comparar `L`, não a contagem.
4. **Capítulos já prontos?** Sim, por ação do administrador e com confirmação. *Job* automático só depois de medir a
   taxa de acerto em produção.

---

## 4. Armadilhas

| Armadilha | Mitigação |
|---|---|
| A limpeza de órfãos só consulta páginas e capas, e compara `/data/<chave>` com chaves gravadas sem o prefixo (`file-cleanup.service.ts:93-114`) | Corrigir a #114 antes de F3 e incluir `chapter_upgrade_pages`, com `candidate` **e** `previous`, dos *upgrades* fora de `closed` |
| O resultado do processamento pode chegar antes, durante ou depois de gravar as candidatas | Juntar pelo Redis antes e depois de gravar, como `chapter-scraping.shared.ts:268-288` |
| Uma imagem alta volta como várias partes | Expandir a página candidata, como `expandPage` (`typeorm-page-repository.adapter.ts:185-215`) |
| Mensagem reentregue após a troca | Mudar o `status` por `UPDATE` condicional, na mesma transação da troca |
| Uma conclusão **normal** reentregue desfaz o *upgrade* em silêncio, porque `finalizeChapterScraping` não olha o `jobId` | Em capítulo `READY`, ignorar a conclusão cujo `jobId` não seja o do pedido pendente (`chapter-scraping.shared.ts:137-144`) |
| O progresso de leitura guarda a posição pela página, e o novo fatiamento muda a numeração | Converter a posição pela fração de `L` já lida, na transação da troca e ao desfazer |
| Apagar uma página apaga as salvas e as anotações dos leitores | Mudar as salvas de página antes, na mesma transação (seção 2.4) |
| Uma fonte colorida tem mais *bytes* que a mesma em preto e branco | Confirmação manual |
| Livro sem prioridade configurada | Prioridade igual não gera *download* |

---

## 5. Verificação

**Automatizável (`npx jest src/books src/files src/users` e, com um MySQL, `npm run test:e2e -- test/chapter-upgrade`):**
- [ ] Os dez pares da seção 2.3 produzem a decisão da tabela, inclusive o falso negativo.
- [ ] Uma página a menos em 40 é incomparável, mesmo com nota maior.
- [ ] Uma candidata que falha, vence o prazo ou perde na nota deixa `pages` idêntico ao anterior.
- [ ] Uma conclusão `upgrade-` sem linha correspondente não altera nenhuma página.
- [ ] Desfazer restaura páginas, `originalUrl`, seletor e créditos, e os arquivos ainda existem.
- [ ] Desfazer é recusado após envio manual, *reset* ou exclusão de páginas.
- [ ] Páginas salvas e anotações sobrevivem à troca e ao desfazer, com mais, menos ou o mesmo número de
      páginas. O teste usa um banco real, porque a cascata é da chave estrangeira.
- [ ] O progresso de leitura fica na mesma fração do capítulo.
- [ ] Criar, trocar e desfazer são recusados com um *reset* em andamento.
- [ ] Uma conclusão normal reentregue depois da troca não altera as páginas.
- [ ] Uma candidata com metadados incompletos termina em `failed` e não grava `triedAt`.
- [ ] Um capítulo enviado à mão e depois raspado de novo volta a aceitar *upgrade*.
- [ ] Um segundo *upgrade* do mesmo capítulo é recusado enquanto o primeiro não está em `closed`.
- [ ] Uma candidata incomparável só é aplicada com confirmação explícita; com `manualPages`, nunca.
- [ ] O *job* não apaga um arquivo usado em `pages` ou em um *upgrade* aberto.
- [ ] Depois de uma comparação recusada e outra aplicada, a versão antiga é apagada no prazo.
- [ ] Uma comparação fechada por falta de resposta pode ser pedida de novo.
- [ ] A limpeza de órfãos mantém os arquivos `candidate` e `previous` dos *upgrades* abertos.
- [ ] Um capítulo com `manualPages` não aceita *upgrade*.
- [ ] Com todas as prioridades em zero, `syncChapters` não emite nenhum pedido novo.

**Só com dados de produção, depois de F3:**
- [ ] Conferir à mão ao menos 20 comparações reais antes de liberar F4. `chapter_upgrade_pages` guarda os
      metadados dos dois lados, e os arquivos da candidata ficam até 30 dias. Antes de F3 não há pares: o banco guarda só uma versão de cada capítulo.

---

## 6. Riscos

1. **O limiar de 1,15 vem de um único título.** Seis páginas de um capítulo não representam
   *webtoons*, páginas em preto e branco nem digitalizações com ruído.
2. **Ruído pode ganhar da imagem limpa.** Uma digitalização granulada gasta mais *bytes* por pixel.
   É o motivo para começar com disparo manual.
3. **O armazenamento cresce durante o *upgrade*.** As duas versões coexistem por até 60 dias:
   30 à espera da resposta e 30 para desfazer.
4. **Comparar imagens codificadas de formas diferentes engana a nota.** Acontece se `WEBP_QUALITY`
   mudar, ou com páginas que entraram já em WebP e foram só reprocessadas (seção 1).

---

## 7. Arquivos tocados

| Arquivo | Mudança |
|---|---|
| `src/websites/infrastructure/database/entities/website.entity.ts` | `chapterPriority` |
| `src/books/infrastructure/database/entities/chapter-source.entity.ts` | **novo** |
| `src/books/infrastructure/database/entities/chapter-upgrade.entity.ts` | **novo** |
| `src/books/infrastructure/database/entities/chapter-upgrade-page.entity.ts` | **novo** |
| `src/books/infrastructure/database/entities/chapter.entity.ts` | `manualPages` |
| `src/books/domain/` | **novo**: funções de nota e decisão |
| `src/books/application/ports/` e `src/books/infrastructure/database/adapters/` | **novo**: repositório do *upgrade*, com a troca transacional; `replaceChapterPages` limpa `manualPages` |
| `src/users/application/ports/` e `src/users/infrastructure/database/` | Mudar de página as salvas e o progresso, dentro da transação da troca |
| `src/books/application/services/book-content-update.service.ts` | Grava a fonte descartada |
| `src/books/application/services/book-upload.service.ts` | Marca `manualPages` |
| `src/books/infrastructure/jobs/` | **novo**: envio do pedido e *job* que apaga os arquivos; prazo no agendador de recuperação |
| `src/books/infrastructure/jobs/chapter-scraping.shared.ts` | Ignora a conclusão normal antiga |
| `src/books/infrastructure/messaging/books-kafka.consumer.ts` | Encaminha conclusão e falha pelo prefixo do `jobId` |
| `src/books/infrastructure/http/controllers/` | **novo**: rotas do administrador |
| `src/websites/application/dto/` | `chapterPriority` |
| `src/common/domain/value-objects/image-metadata.vo.ts` | `sourceSizeBytes` (F5) |
| `src/files/application/strategies/image-update/books-image-update.strategy.ts` | Atualiza as páginas candidatas |
| `src/files/application/services/file-cleanup.service.ts` | Reconhece `chapter_upgrade_pages` |
| `src/infrastructure/database/migrations/` | **novo**: duas *migrations* |

### Apêndice — consulta de calibração

Para os pares reais de F3, mudar só o primeiro bloco: ler `CONCAT(upgradeId, ':', role) AS chapterId` de
`chapter_upgrade_pages` e tirar o filtro `deletedAt`.

```sql
WITH valid_pages AS (
  SELECT chapterId,
         CAST(metadata->>'$.width' AS DECIMAL(10,2)) AS w,
         CAST(metadata->>'$.height' AS DECIMAL(10,2)) AS h,
         CAST(metadata->>'$.sizeBytes' AS DECIMAL(14,2)) AS b,
         metadata->>'$.formatOrigin' AS formatOrigin
  FROM pages
  WHERE deletedAt IS NULL AND metadata->>'$.width' > 0
    AND metadata->>'$.height' > 0 AND metadata->>'$.sizeBytes' > 0
), ranked AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY chapterId ORDER BY w) AS widthPosition,
            ROW_NUMBER() OVER (PARTITION BY chapterId ORDER BY h / w) AS ratioPosition,
            COUNT(*) OVER (PARTITION BY chapterId) AS total
  FROM valid_pages
), medians AS (
  SELECT chapterId,
         AVG(IF(widthPosition IN (FLOOR((total + 1) / 2), CEIL((total + 1) / 2)), w, NULL)) AS medianWidth,
         AVG(IF(ratioPosition IN (FLOOR((total + 1) / 2), CEIL((total + 1) / 2)), h / w, NULL)) AS pageRatio
  FROM ranked GROUP BY chapterId
), normalized AS (
  SELECT r.*, m.pageRatio, (r.w >= 1.6 * m.medianWidth AND r.w > r.h) AS isSpread
  FROM ranked r JOIN medians m USING (chapterId)
), measured AS (
  SELECT chapterId, COUNT(*) AS validPages,
         SUM(IF(isSpread, 4, 1) * h / w) AS length,
         SUM(w * h) / SUM(IF(isSpread, 4, 1) * h / w) AS squaredWidth,
         LEAST(0.5 * MAX(pageRatio), 0.7) AS lengthTolerance,
         SUM(b) / SUM(w * h) AS bytesPerPixel,
         IF(SUM(formatOrigin = 'gif') > COUNT(*) / 2, 0.9, 1) AS formatFactor
  FROM normalized GROUP BY chapterId
)
SELECT chapterId, validPages, ROUND(length, 3) AS length,
       ROUND(lengthTolerance, 3) AS lengthTolerance,
       ROUND(LEAST(SQRT(squaredWidth), 2000)) AS width, ROUND(bytesPerPixel, 3) AS bytesPerPixel,
       ROUND(LEAST(SQRT(squaredWidth), 2000) * bytesPerPixel * formatFactor, 1) AS score
FROM measured ORDER BY chapterId;
```

---

## 8. Fontes consultadas

Nenhuma fonte externa sustenta as decisões: elas vêm do código da API (`5d4f8a0`), do *scraper*
(`f200aba`), do `file-processor` (`d7f980e`) e da medição da seção 1. O custo da amostragem antes
do *download* ficou [modelado], porque nenhuma fonte real foi consultada.

---

> Nenhum item deste relatório foi executado em produção. A análise vem da leitura do código no
> *branch* `develop` (commit `5d4f8a0`) e de uma medição local com seis páginas de um único
> capítulo, mais pares sintéticos. A distribuição real de `pages.metadata` não foi consultada, e a validação da seção 5
> está pendente.
