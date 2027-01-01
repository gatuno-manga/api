# Scraping de capítulos de texto — contrato, sanitização e agendamento

| Campo | Valor |
|-------|-------|
| **Status** | ❌ Não iniciado — especificação da issue #225; nenhum código de produção foi escrito |
| **Cobertura** | ~0 % (0 de 6 tarefas) |
| **Esforço** | 10,5–14 dias-dev na API; o *scraper* é estimado em `gatuno-manga/scrapper#24` |
| **Depende de** | F1, F3 e F5 dependem da correção da #224; F5 só tem efeito com o *scraper* atualizado |
| **Atenção** | O leitor web confia no HTML sem filtrar: a sanitização (F1) vale mesmo sem *scraping* |

---

## 1. Estado atual — evidências

### O que existe

- `scheduleAllPendingChapters` seleciona só capítulos `IMAGE` (`chapter-scraping.service.ts:79-85`), mas hoje
  **nada a chama**. Quem enfileira são os eventos de `book.scraping.events.ts` e a recuperação.
- O pedido não diz o tipo de conteúdo (`chapter-scraping.shared.ts:121-132`).
- A conclusão sem lista de páginas é recusada (`books-kafka.consumer.ts:389-394`).
- O texto manual já dispara o espelhamento de imagens pela `text-processing-queue`
  (`chapter-management.service.ts:139-146`, `content-uploaded.listener.ts:29`).

### O que não existe

```bash
git grep -nEi "sanitize-html|dompurify|sanitizeHtml" 5d4f8a0 -- src package.json
# → 0 resultados
```

### ⚠️ Defeito encontrado: HTML guardado vira script no leitor

O leitor web entrega o texto a `bypassSecurityTrustHtml`
(`web/src/app/features/reading/components/readers/text-reader/text-reader.component.ts:184`,
commit `7bd2e51`), que desliga a proteção do Angular. Como a API não sanitiza, um `onerror` em
`chapters.content` executa no navegador do leitor. O repositório *web* já o registra como S-02
(`web/docs/reports/2026-10-04-auditoria-repositorio.md:289`), com roubo de sessão como impacto. Hoje só quem envia capítulos pode explorar isso;
com *scraping*, **qualquer site de origem** poderia.

### ⚠️ Defeito encontrado: capítulos de texto já entram na fila

A regra "texto não é agendado" existe em um lugar só. Estes caminhos não olham o `contentType`:

| Caminho | O que faz |
|---|---|
| `chapter.service.ts:187-207` e `:323-342` | O *reset* marca `PROCESS` e emite `chapters.updated` |
| `book.scraping.events.ts:48-66` | Enfileira qualquer capítulo em `PROCESS` |
| `scraping-recovery.scheduler.ts:97-111` | Reenfileira qualquer capítulo em `ERROR` |
| `scraping-recovery.scheduler.ts:235-255` | Reenfileira qualquer capítulo parado em `PROCESS` |
| `chapter-management.service.ts:358-365` com `book.scraping.events.ts:82-90` | Corrigir os índices marca **todos** os capítulos do livro como `PROCESS` |

Um capítulo de texto que chega ao *scraper* por aí é raspado como imagem. Se a conclusão vier com
páginas, `finalizeChapterScraping` as grava e marca `READY`, sem olhar o tipo
(`chapter-scraping.shared.ts:247-293`). Nada disso foi causado por esta issue; F2 corrige.

### Precedentes no código

- `chapter-scraping.job.ts:57-65` — `UPDATE` condicional que não toca em `READY`. **reutilizar**
  como ponto único da regra de elegibilidade.
- `website.entity.ts:78-87` — `chapterExtractScript` recebe `{ targetUrl }`. **reutilizar** para texto.
- `content-uploaded.listener.ts:29` — aciona o espelhamento. **reutilizar** após gravar o texto.

### Não-objetivos

- PDF e EPUB por *scraping*.
- Vários capítulos de texto por mensagem.
- Converter HTML em Markdown.
- Extração de texto por seletor, sem script. `gatuno-manga/scrapper#24` cita essa alternativa; aqui,
  um site `text` **exige** `chapterExtractScript`, que pode buscar a página e ler o DOM por conta própria.

---

## 2. As seis decisões de design

### 2.1 Quem define que o capítulo é de texto

| Opção | O que é | Custo | Base | Veredicto |
|---|---|---|---|---|
| Campo no site | `Website.contentType`, `image` por padrão | 1 *migration* | `website.entity.ts` já concentra a configuração | **Recomendada** |
| Script por item | O script do livro devolve o tipo de cada capítulo | Revisar todos os scripts | [modelado] | Rejeitada: nenhum site misto conhecido |

Os quatro caminhos que criam capítulo com URL copiam o tipo do site: `book-creation.service.ts:238-251`,
`book-content-update.service.ts:235-243` e `chapter-management.service.ts:71-78` e `:236-243`. O pedido leva o `contentType` **do capítulo**, que é o que fica gravado.

Os dois últimos hoje **não gravam status**, e a coluna fica `NULL` (`chapter.entity.ts:119-125`). Em site
`text`, eles precisam gravar `PROCESS` e emitir `chapters.updated`, que enfileira
(`book.scraping.events.ts:47-66`). Sem isso, o capítulo seria confundido com um enviado à mão (seção
2.5) e nunca seria baixado.

### 2.2 Retorno do script

O mesmo `chapterExtractScript`, validado pelo `contentType` do pedido: `string[]` para imagem e
`{ content, format, title? }` para texto. Um retorno do formato errado é falha, nunca conversão.
O teste de script recusa hoje qualquer retorno que não seja lista (`website.service.ts:130-132`): ele
precisa receber o tipo de conteúdo, para validar um script de texto antes de salvar.

Em `markdown`, o script devolve as URLs de imagem **absolutas**. A API só completa endereços em HTML, e o
espelhamento ignora o que não começa com `http` (`text-processing.processor.ts:169`). Uma imagem relativa
é falha de validação, no teste do script e na conclusão.

### 2.3 Transporte

| Opção | Custo | Base | Veredicto |
|---|---|---|---|
| *Inline* até um limite, S3 acima | Dois caminhos | [F1], [F2] | **Recomendada**, com o S3 só em F6 |
| Sempre S3 | Leitura e limpeza de objeto por capítulo | [modelado] | Rejeitada: custo fixo para um caso raro |

O *broker* roda `apache/kafka:4.0.2` sem alterar o limite (`docker-compose.common.yml:280-299`), então
vale o padrão de 1.048.588 *bytes* por lote [F1]. O produtor do *scraper* recusa antes, em 1.048.576
[F2]. O limite especificado é **900.000 bytes da mensagem serializada**, não do texto: o
`encoding/json` do Go troca cada `<`, `>` e `&` por seis *bytes* [F3], e HTML é feito deles.

Até F6, acima do limite o *scraper* publica `scraping.chapter.failed`. O código `CONTENT_TOO_LARGE`
precisa vir **no início de `message`**: a API registra `message` e só usa `error` na falta dele
(`books-kafka.consumer.ts:637`), então um código só em `error` nunca apareceria no *log*.

### 2.4 Sanitização

Na API, em um único ponto, para texto raspado **e** enviado à mão. No *scraper* ela não protegeria os
envios manuais. Biblioteca: `sanitize-html` 2.19.0, licença MIT, Node ≥ 22.12 (o CI usa 24.11.1).

| Opção | Custo | Veredicto |
|---|---|---|
| `sanitize-html` | 16 pacotes instalados; usa `htmlparser2` 12, e a API tem 10.1 (duas cópias) | **Recomendada** |
| `isomorphic-dompurify` 4.11.0 | Depende de `jsdom`, um DOM inteiro no processo | Rejeitada: peso sem ganho aqui |

### Regra por formato

| Formato resultante | Sanitizar? | Por quê |
|---|---|---|
| `html` | **Sim**, sempre | O leitor confia no conteúdo |
| `markdown` | Não | O sanitizador estraga Markdown (`> citação` vira `&gt; citação`), e o `ngx-markdown` já sanitiza ao renderizar (auditoria *web*, S-02) |
| `plain` | Não | O leitor mostra como texto |

"Resultante" é o formato **que fica gravado**, e não o do pedido. Hoje os dois divergem: `updateChapter`
passa `contentFormat` a `merge` (`chapter-management.service.ts:159-166`), mas o adaptador só copia
`title`, `languageCode`, `index` e `content` (`typeorm-chapter-repository.adapter.ts:356-373`) e descarta
o resto sem avisar. Um HTML enviado como `markdown` a um capítulo `html` escaparia do filtro e
continuaria a ser exibido como HTML. F1 precisa fazer `merge` gravar o formato, e trocar o formato para
`html` sanitiza o texto já guardado.

**Texto e formato são gravados sempre juntos**, no mesmo `UPDATE`, com o formato usado para decidir a
sanitização. Um pedido só com `content` lê o formato do *master* e o grava de novo. Se cada pedido gravasse
só o seu campo, um que muda o formato para `html` e outro que manda texto lido como `markdown` deixariam
HTML sem filtro.

**A rota de edição não valida nada hoje.** `PATCH books/:idBook/chapters` recebe `UpdateChapterDto[]` sem
`ParseArrayPipe` (`admin-books.controller.ts:162-170`), e o `ValidationPipe` ignora listas: `format: "HTML"`
passa, a comparação com `html` dá falso, e o MySQL grava `html` do mesmo jeito. F1 usa `ParseArrayPipe`, como
`createChaptersInBatch` (`:297-303`), e tira o `@ValidateIf` que desliga a validação de `format` sem `content`
(`update-chapter.dto.ts:62-64`). Só corrigir o DTO não teria efeito.

### Opções exatas

```js
const WIDGETS = new Set([
  'comments', 'comment-list', 'commentlist', 'comment-respond', 'respond', 'disqus_thread',
  'wpdiscuz', 'wpdcom', 'sharedaddy', 'jp-relatedposts', 'post-navigation', 'navigation',
  'nav-links', 'nav-previous', 'nav-next', 'breadcrumb', 'breadcrumbs', 'adsbygoogle',
]);
const isWidget = ({ class: c = '', id = '', role = '' }) =>
  role === 'navigation' ||
  `${c} ${id}`.toLowerCase().split(/\s+/).some((token) => WIDGETS.has(token));
const lazySrc = (a) => a['data-src'] || a['data-lazy-src'] || a.src;

const absolute = (url, baseUrl) => {
  if (!url) return url;
  if (baseUrl && URL.canParse(url, baseUrl)) return new URL(url, baseUrl).href;
  return url.startsWith('//') ? `https:${url}` : url;
};

const sanitizeOnce = (html, baseUrl) => sanitizeHtml(html, {
  allowedTags: [
    'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'q', 'cite', 'ul', 'ol', 'li',
    'dl', 'dt', 'dd', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'sub', 'sup', 'small', 'mark',
    'code', 'pre', 'ruby', 'rt', 'rp', 'span', 'div', 'figure', 'figcaption', 'picture', 'img', 'a',
    'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  ],
  allowedAttributes: {
    a: ['href', 'title'], img: ['src', 'alt', 'title', 'width', 'height'],
    th: ['colspan', 'rowspan'], td: ['colspan', 'rowspan'], '*': ['lang', 'dir'],
  },
  allowedSchemes: ['http', 'https'], allowProtocolRelative: false, nestingLimit: 100,
  // Removidos junto com o conteúdo.
  nonTextTags: [
    'script', 'style', 'textarea', 'option', 'noscript', 'template', 'form', 'button', 'select',
    'nav', 'header', 'footer', 'aside', 'iframe', 'object', 'embed', 'svg', 'math', 'video', 'audio',
    'title',
  ],
  transformTags: { '*': (tagName, attribs) => {
    if (isWidget(attribs)) return { tagName: 'aside', attribs: {} };
    if (tagName === 'a') {
      const { href, ...others } = attribs;
      const isLink = href && !href.startsWith('#');
      return { tagName, attribs: isLink ? { ...others, href: absolute(href, baseUrl) } : others };
    }
    if (tagName !== 'img') return { tagName, attribs };
    return { tagName, attribs: { ...attribs, src: absolute(lazySrc(attribs) ?? '', baseUrl) } };
  } },
  exclusiveFilter: ({ tag, attribs }) => tag === 'img' && !attribs.src,
});
const sanitize = (html, baseUrl) => sanitizeOnce(sanitizeOnce(html, baseUrl), baseUrl);
```

`baseUrl` é a URL do capítulo raspado e fica vazia no envio manual.

⚠️ **Widgets em `transformTags`, não em `exclusiveFilter`.** O filtro recebe os atributos **depois** da
lista de permitidos, sem `class` nem `id`, e deixou os widgets passar no teste. A transformação roda antes
[F4] e troca o elemento por `aside`, que sai com o conteúdo.

⚠️ **Comparar o nome inteiro da classe.** Uma versão com expressão regular casava `no-comments` e
`comments-open`, classes que o WordPress põe no bloco do **artigo**, e devolvia o capítulo vazio. Por
isso `social`, `share` e `related` ficam fora da lista: um widget que sobra é melhor que prosa apagada.

⚠️ **São duas passadas.** Tirar uma *tag* proibida pode deixar `<p>` dentro de `<p>`, que a leitura seguinte
reescreve. Com uma só, sanitizar de novo mudaria textos já seguros, e a simulação de F3 nunca ficaria
vazia. Em 692.613 entradas aleatórias, 15.707 mudaram na segunda passada e nenhuma na terceira.

Medido, com as duas passadas: 515 kB de HTML em mediana de 15,7 ms, máximo de 18,8 ms (n = 10, Node 24.14, um processo).

### Casos de teste

Base: `https://novel.test/cap/1`. Todas as saídas foram executadas.

| Entrada | Saída |
|---|---|
| `<p>A</p><script>alert(1)</script>` | `<p>A</p>` |
| `<style>p{color:red}</style><p>A</p>` | `<p>A</p>` |
| `<p>A</p><form><p>Assine</p><input></form>` | `<p>A</p>` |
| `<p>A</p><footer><p>Site <b>X</b></p></footer><p>B</p>` | `<p>A</p><p>B</p>` |
| `<nav><ul><li><a href="/2">Próximo</a></li></ul></nav><p>A</p>` | `<p>A</p>` |
| `<p>A</p><div id="comments"><div><p>primeiro!</p></div></div><p>B</p>` | `<p>A</p><p>B</p>` |
| `<p>A</p><div role="navigation"><a href="/2">2</a></div>` | `<p>A</p>` |
| `<div class="hentry no-comments"><p>Prosa</p></div>` | `<div><p>Prosa</p></div>` |
| `<article class="post related-post"><p>Prosa</p></article>` | `<p>Prosa</p>` |
| `<p>Antes.</p><div class="social"><p>Cena do baile.</p></div><p>Depois.</p>` | `<p>Antes.</p><div><p>Cena do baile.</p></div><p>Depois.</p>` |
| `<p>A<img src="https://c.x/a.jpg" onerror="alert(1)"></p>` | `<p>A<img src="https://c.x/a.jpg" /></p>` |
| `<a href="javascript:alert(1)">x</a>` | `<a>x</a>` |
| `<svg><a xlink:href="javascript:1"><text>x</text></a></svg><p>A</p>` | `<p>A</p>` |
| `<p><img src="https://c.x/a.jpg?w=8&amp;s=1" srcset="https://c.x/b.jpg 2x" alt="Mapa"></p>` | `<p><img src="https://c.x/a.jpg?w=8&amp;s=1" alt="Mapa" /></p>` |
| `<img src="data:image/gif;base64,R0" data-src="https://c.x/a.jpg">` | `<img src="https://c.x/a.jpg" />` |
| `<img src="/blank.gif" data-src="https://c.x/a.jpg">` | `<img src="https://c.x/a.jpg" />` |
| `<img src="https://c.x/a.jpg" data-src="">` | `<img src="https://c.x/a.jpg" />` |
| `<img src="/a.jpg">` | `<img src="https://novel.test/a.jpg" />` |
| `<p>A<img src="data:image/png;base64,AA"></p>` | `<p>A</p>` |
| `<p>A<img src="" alt="x"></p>` | `<p>A</p>` |
| `<a href="/cap/2">x</a>` | `<a href="https://novel.test/cap/2">x</a>` |
| `<p>A<a href="#fn1">1</a></p>` | `<p>A<a>1</a></p>` |
| `<p><em>“Olá”</em> — <strong>disse</strong>.</p><hr>` | `<p><em>“Olá”</em> — <strong>disse</strong>.</p><hr />` |
| `<p><font color="red"><p>Texto</p></font></p>` | `<p></p><p>Texto</p><p></p>` |
| `<p><q>oi</q></p><dl><dt>a</dt><dd>b</dd></dl>` | igual à entrada |

Sem `baseUrl`, como no envio manual e em F3:

| Entrada | Saída |
|---|---|
| `<img src="//c.x/a.jpg">` | `<img src="https://c.x/a.jpg" />` |
| `<a href="//c.x/a">x</a>` | `<a href="https://c.x/a">x</a>` |
| `<img src="/a.jpg">` | igual, com ` />` no fim |

Imagens embutidas em `data:` são perdidas de propósito, e as notas de rodapé perdem o link, porque `id`
não é permitido; o texto da nota fica. Um resultado sem texto nem imagem é recusado:
falha no *scraping*, erro 400 no envio manual. Em F3, a simulação o lista à parte e a *data migration*
não o altera, porque o texto se perderia: o administrador envia outro texto ou apaga o capítulo.

A ordem é sanitizar, gravar e só então enfileirar o espelhamento das imagens. Vale também para F3 e para
a troca só de formato, que hoje não enfileira: a sanitização pode revelar imagens externas novas, vindas de
`data-src` ou de `//host`.

### 2.5 Elegibilidade e retrocompatibilidade

O status passa a dizer a origem do texto: **`NULL` é conteúdo enviado à mão; `READY` é conteúdo
raspado**. O envio de texto já grava `NULL` (`book-upload.service.ts:809`). `createChapterManual` passa a
gravar `NULL` em vez de `READY` (`chapter-management.service.ts:130`), e `updateChapter` com `content`
grava `NULL` em capítulo de texto. Esse último passo exige corrigir também o `merge` do adaptador, que
hoje descarta `scrapingStatus` (seção 2.4).

Um capítulo só pode ser pedido ao *scraper* se:

```text
contentType = IMAGE  e  status em (PROCESS, ERROR)
contentType = TEXT   e  originalUrl não nulo  e  status em (PROCESS, ERROR)
```

Para imagem, isso é o que o SQL de hoje já faz: `status ≠ READY` exclui `NULL`. Imagem com `NULL`, que
inclui páginas enviadas à mão, continua fora.

| Ponto | Regra |
|---|---|
| Pedido (`chapter-scraping.job.ts:57-65`) | A condição acima, no `UPDATE`. Todos os caminhos da seção 1 passam por aqui |
| Agendamento e recuperação (`chapter-scraping.service.ts:79-85`, `scraping-recovery.scheduler.ts:97-111` e `:235-255`) | A mesma condição na **consulta**. Só no `UPDATE`, uma linha recusada voltaria à fila em toda execução, sem somar tentativas |
| *Reset*, individual e em lote (`chapter.service.ts:187-207` e `:323-342`) | Recusa `DOCUMENT`, texto com status `NULL` e texto sem `originalUrl`, na condição do `UPDATE`: a leitura anterior pode vir de uma réplica atrasada. No lote, ignora esses e informa quais |
| Correção de índices (`book.scraping.events.ts:82-90`) | Marca as imagens com `UPDATE` só de `scrapingStatus`, `retries` e `failureReportedAt`, `WHERE contentType = IMAGE AND scrapingStatus IS NOT NULL`, e enfileira só as marcadas. `NULL` inclui páginas enviadas à mão. Imagem em `READY` continua a ser baixada de novo, como hoje: é o que o administrador pede com esse comando. O `save()` de hoje parte de entidades lidas antes e poderia apagar ou enfileirar um texto recém-enviado |
| Gravação do texto | `UPDATE … WHERE contentType = TEXT AND scrapingStatus IN (PROCESS, ERROR)`. Um envio manual durante o *scraping* grava `NULL` e vence |
| Envio manual de texto ou documento (`book-upload.service.ts:705` e `:815`) | `UPDATE` explícito de `contentType`, dos campos de conteúdo e de documento, inclusive os que ficam vazios, e do status `NULL`. O `save()` compara com o banco e omite a coluna que uma réplica atrasada já mostra igual |
| `updateChapter` com `content` ou `format` (`chapter-management.service.ts:167`) | `UPDATE` explícito de `content` e `contentFormat` juntos, e status `NULL` se o capítulo for de texto e vier `content` |
| Editar título sem `content` nem `format`, reordenar, trocar, deslocar e corrigir índices (`chapter-management.service.ts:167`, `:311`, `:363`, `:396`, `:429` e `:450`) | `UPDATE` só das colunas alteradas, nunca `content`, `contentFormat` ou `scrapingStatus`. Hoje gravam a entidade inteira com `save()`: uma leitura antiga apagaria o texto manual e devolveria o capítulo a `PROCESS` |
| Extração das URLs de imagem (`text-processing.processor.ts`) | Ler do *master*. Enfileirada logo após a gravação, uma réplica atrasada mostraria `content` vazio ou antigo: o *job* terminaria com sucesso e as imagens ficariam externas |
| Gravação que parte do texto lido: espelhamento (`books-kafka.consumer.ts:691-762`), F3, troca só de formato e `content` sem `format` | Ler do *master* e gravar só se `content` e `contentFormat` não mudaram desde a leitura, em comparação binária; se mudou, reler e refazer |
| Conclusão com páginas para capítulo que não é `IMAGE` | Falha, sem gravar páginas. O tipo é conferido com o capítulo travado, na transação de `replaceChapterPages`. A gravação final de `READY` também exige `contentType = IMAGE` |

**Invariante:** texto com status `NULL` nunca é pedido nem sobrescrito, com ou sem `originalUrl`.

**Dados existentes.** Os defeitos da seção 1 já podem ter deixado textos e documentos em `PROCESS` ou
`ERROR`. Como nenhum texto foi raspado até hoje, uma *migration* comum em F2 grava `NULL` em **todo**
capítulo `TEXT` ou `DOCUMENT`. Não é uma *data migration*: basta um `UPDATE`, e assim ela roda uma vez só,
antes de a API atender. Repetida depois de F5, marcaria textos raspados como manuais.

### 2.6 O que não fazer

- **Não criar outro tópico.** Duplicaria limite por domínio, DLQ e métricas do *scraper*.
- **Não baixar imagens embutidas no *scraper*.** O espelhamento já existe e é corrigido na #224.
- **Não aceitar texto vazio do *scraper*.** Menos de 200 caracteres visíveis [modelado] **e** nenhuma
  imagem, contados **depois** de sanitizar, é falha. Antes, o menu e o logotipo de uma página de *login*
  contariam. Um capítulo só de ilustrações é válido.

---

## 3. Plano de implementação

### Contrato

`scraping.chapter.requested` ganha um campo opcional; ausente significa `image`:

```json
{
  "type": "object",
  "required": ["jobId", "chapterId", "targetUrl", "websiteId", "uploadTarget"],
  "properties": {
    "jobId": { "type": "string" },
    "chapterId": { "type": "string", "format": "uuid" },
    "bookId": { "type": "string", "format": "uuid" },
    "targetUrl": { "type": "string", "format": "uri" },
    "websiteId": { "type": "string", "format": "uuid" },
    "contentType": { "enum": ["image", "text"], "default": "image" },
    "chapterSpecificSelector": { "type": ["string", "null"] },
    "useFlareSolverr": { "type": "boolean" },
    "uploadTarget": {
      "type": "object",
      "required": ["bucket"],
      "properties": { "bucket": { "const": "processing" } }
    }
  }
}
```

`scraping.chapter.completed` para texto. O de imagem não muda:

```json
{
  "type": "object",
  "required": ["jobId", "chapterId", "contentType", "contentFormat"],
  "properties": {
    "jobId": { "type": "string" },
    "chapterId": { "type": "string", "format": "uuid" },
    "scrapedTitle": { "type": "string" },
    "contentType": { "const": "text" },
    "contentFormat": { "enum": ["html", "markdown", "plain"] },
    "content": { "type": "string", "minLength": 1 },
    "contentKey": { "type": "string", "pattern": "^processing/" }
  },
  "oneOf": [{ "required": ["content"] }, { "required": ["contentKey"] }]
}
```

`contentKey` só é produzido e aceito a partir de F6.

### Fases

| Fase | Conteúdo | Esforço |
|---|---|---|
| **F1** | Sanitizador por formato nos envios manuais; `merge` do adaptador grava `contentFormat`; validação da rota de edição; espelhamento lê do *master* e não sobrescreve edição simultânea | 2,5–3 d |
| **F2** | Elegibilidade em todos os pontos da seção 2.5, `merge` grava `scrapingStatus`, recusa de páginas em capítulo que não é de imagem e *migration* dos status; edições de título e índice gravam só as suas colunas | 2,5–3 d |
| **F3** | Comando que só lista o que a sanitização mudaria no HTML guardado e, em outra versão, a *data migration* que muda, sem sobrescrever edição simultânea, e enfileira o espelhamento | 1–1,5 d |
| **F4** | `Website.contentType`, DTOs, *migration*, teste de script de texto, tipo e status na criação de capítulos, conversão dos pendentes | 1,5–2 d |
| **F5** | `contentType` no pedido; conclusão de texto: validar o formato, sanitizar, conferir o mínimo, gravar, enfileirar imagens | 2–3 d |
| **F6** | `contentKey` no S3, só se `CONTENT_TOO_LARGE` aparecer em produção | 1–1,5 d |

**Mínimo viável:** F1–F3 ≈ 6–7,5 d. Corrige os dois defeitos atuais, sem depender do *scraper*. F1
sozinha protege só o conteúdo novo.
**Escopo completo:** F1–F6 ≈ 10,5–14 d.

### Implantação

1. **Correção da #224.** O sanitizador escreve `&` como `&amp;`, e o espelhamento atual só encontra a URL
   decodificada (`url.utils.ts:43-49`). Sem ela, F1 e F3 deixariam externas imagens que hoje são
   espelhadas.
2. **API com F1, F2 e o comando de simulação de F3.** Muda o comportamento atual: envios manuais em HTML
   perdem o que não é permitido, e o *reset* recusa conteúdo manual.
3. **Revisar a simulação e fazer *backup*.** Só então publicar a versão que registra a *data migration*
   de F3: o executor roda tudo que está registrado ao iniciar (`data-migration.runner.ts:25-28`), sem
   modo de simulação.
4. **API com F4 e F5, e depois o *scraper* com suporte a texto.** A ordem entre os dois não importa:
   nenhum site é `text`, e a falta de `contentType` significa imagem.
5. **Mudar um site para `text`** e acompanhar as falhas antes dos demais. Antes, conferir:
   - a *data migration* de F3 está registrada como executada, e o comando de simulação, rodado de novo, não
     lista nenhum texto pendente;
   - nenhum `TEXT` ou `DOCUMENT` tem status diferente de `NULL` (contagem 0), ou seja, nem
     `scheduleAllPendingChapters` nem a recuperação selecionam conteúdo manual.

O passo 5 sem o *scraper* novo faria todo pedido falhar: o antigo ignora o campo e recusa o objeto que o
script devolve, com `chapter script must return an array of image URLs`
(`scraping/internal/scraper/chapter_script.go`). Nada é gravado, mas os capítulos esgotam as tentativas e
precisam de *reset*. A recusa de páginas em F2 é a segunda barreira.

**Capítulos que já existem no site mudado.** O tipo é copiado na criação, então a troca do tipo converte,
na mesma transação, os capítulos `IMAGE` do site em `PROCESS`, `ERROR` ou `NULL` que não têm páginas nem
`content`, com tudo isso na condição do `UPDATE`. `DOCUMENT` nunca é convertido: um PDF enviado à mão também tem status `NULL` e `content` vazio
(`book-upload.service.ts:691-698`). A conversão grava também `PROCESS` e zera `retries`: `TEXT` com `NULL`
seria lido como envio manual, e um `ERROR` sem tentativas restantes não voltaria à fila. Os que já têm
páginas continuam `IMAGE`; um *reset* deles falhará, porque o script passou a devolver texto, e as páginas atuais ficam.

Depois do *commit*, a conversão emite `chapters.updated` com os convertidos, como na criação (seção 2.1).
Sem isso, só a recuperação os pediria, depois de 1 h parados e se `SCRAPING_RECOVERY_ENABLED` estiver
ligado, e o silêncio pareceria sucesso.

**Para voltar atrás:** desativar o site (`isActive = false`) interrompe os pedidos na hora
(`chapter-scraping.shared.ts:111-117`). Devolver o site para `image` converte de volta os `TEXT` em
`PROCESS` ou `ERROR` sem `content`, também com `PROCESS` e `retries` zerado: com o site desativado, cada
pedido vira `ERROR` e gasta uma tentativa. Reativar o site só depois da conversão, que
aqui **não** emite o evento: os pedidos saem pela recuperação, com o site já ativo. Os textos já raspados
continuam legíveis.

A proteção do espelhamento está em F1 porque F3 já depende dela: um espelhamento que leu o texto antes de F3
e gravou depois devolveria o HTML sem filtro, com F3 já dada como executada.

### Tarefas prontas para abrir

```bash
gh issue create --label bug --title "books: sanitize the HTML of text chapters on the server" \
  --body "Boundary: sanitizer with the options, the two passes and the fixtures of docs/reports/TEXT-CHAPTER-SCRAPING.md section 2.4, applied whenever the stored format is HTML, including format-only updates; the chapter repository merge must persist contentFormat; the PATCH chapters route validates its array with ParseArrayPipe, and UpdateChapterDto validates format even without content; content and contentFormat are always written in the same UPDATE; the image extraction and the mirroring completion read from the master, and the completion writes only if content and format did not change since (binary comparison). Depends on #224. Refs #225"
gh issue create --label bug --title "books: never queue or overwrite a text or document chapter sent by hand" \
  --body "Boundary: rules of section 2.5 in the job, scheduling, recovery, resets, index fix, manual uploads (explicit UPDATE instead of save()) and completion, always in the UPDATE condition; the chapter repository merge must persist scrapingStatus; ordinary migration that resets the statuses; title and index edits update only their own columns, never content or status; the index fix marks only IMAGE chapters whose status is not NULL, with a conditional UPDATE instead of save(). Refs #225"
gh issue create --label bug --title "books: sanitize the HTML already stored in chapters" \
  --body "Boundary: a read-only command that lists what would change, released first; the data migration goes in a later release, after the list is reviewed and a backup is made, because it runs on start and is one-way. It must not overwrite an edit made meanwhile, leaves texts that would become empty for a manual decision, and queues the image mirroring. Depends on the sanitizer and on #224. Refs #225"
gh issue create --label enhancement --title "websites: declare the content type of a site" \
  --body "Boundary: contentType on websites (migration, DTOs, chapterExtractScript required for text), script test for text, type and PROCESS status on the four paths that create chapters, and conversion of the pending IMAGE chapters (never DOCUMENT) when the type of a site changes, and back, always with PROCESS and retries zeroed; the way to text emits chapters.updated after the commit, the way back leaves it to the recovery. Refs #225"
gh issue create --label enhancement --title "books: request and store scraped text chapters" \
  --body "Boundary: contentType in scraping.chapter.requested, text variant of scraping.chapter.completed, minimum content checked after sanitizing, text-processing-queue trigger. Depends on the ones above, on #224 and on gatuno-manga/scrapper#24. Refs #225"
```

A F6 não tem rascunho de propósito: só deve ser aberta se o limite for atingido.

### Perguntas da issue

1. ***Inline* ou S3?** *Inline* até 900.000 *bytes* serializados; S3 só se for necessário.
2. **Tipo no site ou por item?** No site.
3. **Onde sanitizar?** Só na API.

---

## 4. Armadilhas

| Armadilha | Mitigação |
|---|---|
| Medir o tamanho do texto, e não da mensagem | Medir o JSON final; ou `SetEscapeHTML(false)` no codificador [F3] |
| `Not(READY)` em SQL ignora `NULL`, mas a comparação em TypeScript não | Listar os status aceitos em vez de negar `READY` |
| Sanitizar o HTML guardado não tem volta | Simulação e *backup* antes da versão com a *data migration* (implantação, passo 3) |
| `sanitize-html` usa `htmlparser2` 12, só em ESM: o Jest falha com `Cannot use import statement outside a module` | Incluir `sanitize-html`, `htmlparser2`, `domhandler`, `domutils`, `dom-serializer`, `domelementtype` e `entities` na exceção de `transformIgnorePatterns` (`package.json`). Sem `sanitize-html` na lista não funciona: a versão 12 fica aninhada na pasta dele |
| `merge` do repositório descarta campos em silêncio, e um teste com repositório simulado não percebe | Testar `updateChapter` com o adaptador real |
| A *collation* do banco ignora acentos e maiúsculas (`database/master/my.cnf`): `WHERE content = …` acha iguais “avó” e “avô”, e sobrescreveria uma correção de acento | Comparar com `BINARY` ou por *hash* |
| O tempo entre o pedido e a conclusão permite um envio manual | A condição está no `UPDATE`, não em uma leitura anterior |

---

## 5. Verificação

**Automatizável (`npx jest src/books src/websites`):**
- [ ] Cada caso da seção 2.4 produz a saída listada, e sanitizar de novo uma saída não a altera.
- [ ] Mudar só o formato de `plain` para `html` sanitiza o texto guardado; Markdown fica intacto.
- [ ] HTML enviado como `markdown` a um capítulo `html` nunca fica gravado como `html` sem filtro. O teste
      usa o adaptador real.
- [ ] `format: "HTML"` ou `2`, com e sem `content`, é erro 400. O teste passa pela rota HTTP: um teste só do DTO
      não percebe a falta de `ParseArrayPipe`.
- [ ] Mudar o formato para `html` e mandar só `content`, em sequência, no mesmo pedido ou ao mesmo tempo, nunca
      deixa HTML sem filtro.
- [ ] Corrigir índices não altera imagem com status `NULL`.
- [ ] Capítulo criado por URL em site `text` nasce em `PROCESS` e é pedido, nos quatro caminhos.
- [ ] Mudar o tipo do site nunca converte um `DOCUMENT`, na ida nem na volta.
- [ ] Mudar o tipo do site converte só os capítulos `IMAGE` sem páginas nem texto, inclusive os de status `NULL`, e
      eles são pedidos.
- [ ] Os capítulos convertidos, na ida e na volta, ficam em `PROCESS` com `retries` zerado.
- [ ] Reordenar capítulos, corrigir os índices ou editar o título durante um envio manual ou uma conclusão não altera texto nem
      status. O teste confere as colunas do `UPDATE`.
- [ ] Imagem com status `NULL` continua sem ser agendada.
- [ ] F3 não altera um texto cujo resultado seria vazio.
- [ ] Um envio manual feito durante o espelhamento ou durante F3 não é sobrescrito, mesmo
      que mude só um acento. O teste usa um MySQL real.
- [ ] Uma URL com `&` continua espelhada depois de sanitizada.
- [ ] Texto manual com `originalUrl` e status `NULL` não é pedido por nenhum dos cinco caminhos da
      seção 1, e o *reset* o recusa.
- [ ] Texto ou documento enviado à mão durante um *scraping* não é sobrescrito pela conclusão, de texto ou de
      páginas.
- [ ] Um capítulo recusado não volta à fila na recuperação seguinte.
- [ ] Capítulo de imagem gera o mesmo pedido de hoje, mais `contentType: "image"`.
- [ ] Conclusão de texto para capítulo de imagem, e de páginas para capítulo de texto, são falhas e não
      alteram nada.
- [ ] Falha preserva o `content` anterior. Texto vazio é falha; três imagens sem texto não são. Mais de
      200 caracteres só dentro de `<nav>` ou `<form>`, com imagem só no `<footer>`, também é falha.
- [ ] Gravar o texto enfileira um único *job* na `text-processing-queue`.

**Só com o *scraper* e o Kafka no ar:**
- [ ] Uma mensagem de 900.000 *bytes* chega à API, e uma maior vira `CONTENT_TOO_LARGE` [F1] [F2].

---

## 6. Riscos

1. **A lista de widgets vai deixar passar algum.** Ela é curta de propósito, para não apagar texto da
   história. O passo 5 da implantação liga um site por vez para ajustá-la.
2. **Sanitizar envios manuais muda um comportamento atual.** Quem usa `style` ou `class` nos capítulos
   perde essa formatação.
3. **Os textos que F3 pula continuam inseguros até a decisão manual.** Um capítulo só com `<svg onload>` ou
   um formulário fica vazio ao sanitizar e cai nesse grupo. F3 só termina quando a simulação não lista
   nenhum.
4. **O retorno do script é compartilhado com o *scraper*.** A seção 2.2 precisa ser aceita em
   `gatuno-manga/scrapper#24` antes de F5.

---

## 7. Arquivos tocados

| Arquivo | Mudança |
|---|---|
| `package.json` | `sanitize-html`, seus tipos e `transformIgnorePatterns` do Jest |
| `src/books/infrastructure/` | **novo**: adaptador do sanitizador, atrás de uma porta em `application/ports` |
| `src/books/application/services/chapter-management.service.ts` | Sanitiza; status `NULL` no texto manual; tipo e `PROCESS` na criação por URL; título e índices gravam só as suas colunas |
| `src/books/infrastructure/database/adapters/typeorm-chapter-repository.adapter.ts` | `merge` grava `contentFormat` e `scrapingStatus` |
| `src/books/application/services/book-upload.service.ts` | Sanitiza; `UPDATE` explícito nos envios de texto e de documento |
| `src/books/infrastructure/http/controllers/admin-books.controller.ts` | `ParseArrayPipe` na edição de capítulos |
| `src/books/application/dto/update-chapter.dto.ts` | Valida `format` mesmo sem `content` |
| `src/books/application/services/chapter.service.ts` | *Reset* recusa conteúdo manual |
| `src/books/application/services/book-creation.service.ts` | Tipo do site |
| `src/books/application/services/book-content-update.service.ts` | Tipo do site |
| `src/books/infrastructure/events/book.scraping.events.ts` | Corrigir índices marca só imagens com status, por `UPDATE` condicional |
| `src/books/infrastructure/jobs/scraping-recovery.scheduler.ts` | Condição de elegibilidade |
| `src/books/infrastructure/jobs/chapter-scraping.job.ts` | Regra de elegibilidade |
| `src/books/infrastructure/jobs/chapter-scraping.service.ts` | Mesma regra |
| `src/books/infrastructure/jobs/chapter-scraping.shared.ts` | `contentType` no pedido; gravação do texto; recusa de páginas em capítulo que não é de imagem |
| `src/books/infrastructure/database/adapters/typeorm-page-repository.adapter.ts` | `replaceChapterPages` confere o tipo com o capítulo travado |
| `src/books/infrastructure/jobs/text-processing.processor.ts` | Lê do *master* |
| `src/books/infrastructure/messaging/books-kafka.consumer.ts` | Conclusão de texto; espelhamento com gravação condicional |
| `src/websites/` | `contentType` na entidade e nos DTOs; teste de script de texto; conversão dos pendentes |
| `src/infrastructure/database/migrations/` | **novo**: tipo do site (F4) e correção dos status (F2) |
| `src/books/infrastructure/data-migrations/` | **novo**: HTML guardado (F3) |
| `scripts/` | **novo**: comando de simulação de F3 |

---

## 8. Fontes consultadas

| # | Fonte | Tipo | Versão | Consultada em | Sustenta |
|---|---|---|---|---|---|
| F1 | [Kafka — `message.max.bytes`](https://kafka.apache.org/40/generated/kafka_config.html) | Doc oficial | 4.0 | 2026-12-31 | 2.3 |
| F2 | `segmentio/kafka-go` — `writer.go:121-125,818-822` | Exemplo do mantenedor | 0.4.51 | 2026-12-31 | 2.3 |
| F3 | `go doc encoding/json.Marshal` | Doc oficial | Go instalado | 2026-12-31 | 2.3, armadilha 1 |
| F4 | [`sanitize-html` — opções](https://github.com/apostrophecms/apostrophe/blob/main/packages/sanitize-html/README.md) | Doc oficial | 2.19.0 | 2026-12-31 | 2.4 |

O limite do *broker* de produção não foi consultado; o valor vem do `docker-compose` e do padrão.

---

> Nenhum código de produção foi escrito. A análise vem da leitura do código no *branch* `develop`
> (commit `5d4f8a0`) e do *scraper* (commit `f200aba`). Só os casos e o tempo da seção 2.4 foram
> executados, fora do repositório; a validação da seção 5 está pendente.
