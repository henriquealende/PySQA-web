# Auditoria do PySQA Web — dezembro de 2026

Olhar de um engenheiro de NVH que usaria a ferramenta no dia a dia. Base: leitura de todo o repositório
(≈33 mil linhas: backend, frontend, documentação, testes), execução das suítes sem servidor, `tsc` e sondas
feitas à mão no backend. Nada foi alterado no código.

Legenda de prioridade: **P0** corrigir já · **P1** próximo ciclo · **P2** médio prazo · **P3** ideia.

---

## 0. Estado verificado

| Verificação | Resultado |
|---|---|
| `test_extra_metrics`, `test_frf`, `test_batch_limits`, `test_series_stats`, `test_filter_sos`, `test_fluctuation_ecma` | todos passam; com servidor, `test_section`, `test_limits`, `test_ids` e `test_export` também (`FAILS: 0`) |
| `tsc --noEmit` | 6 erros, exatamente os 6 já conhecidos (Plotly `title`) |
| CI | **não existe** (`.github/` ausente): os testes só rodam quando alguém lembra |

---

## 1. Achados críticos (P0)

### 1.1 Leitura arbitrária de arquivos do servidor (path traversal) — **segurança**
`backend/main.py`, `spa_fallback`: `candidate = DIST / full_path` sem verificar se o caminho resolvido continua dentro de `frontend/dist`.
Com segmentos `..` codificados na URL, o handler recebe um caminho fora da pasta e devolve qualquer arquivo legível pelo processo:
código-fonte, `/proc/self/environ` (segredos SMTP, token de feedback, webhook), `backend/feedback/reports.jsonl` e WAVs de outras sessões.
Reproduzido localmente com o `TestClient`; não testado em produção.

Correção (5 linhas): `candidate = (DIST / full_path).resolve()` e servir só se `candidate.is_relative_to(DIST.resolve())`.
Depois: **trocar os segredos do Render** (SMTP, token, webhook), porque podem ter vazado. Não testei o site em produção.

### 1.2 Processar um arquivo estéreo/binaural destrói o canal direito
`apply_filter_to_entry`, `apply_window_to_entry`, `apply_weighting_to_entry` e o ajuste de loudness usam `_mono()` (canal esquerdo) e
`_derive()` copia esse canal para todos. Reproduzido: um estéreo com o canal direito em silêncio sai do passa-baixas com o direito igual
ao esquerdo. Para gravações binaurais (cabeça artificial, o padrão em NVH automotivo) isso é perda silenciosa de dados.

### 1.3 Métricas em arquivo **não calibrado** não avisam nada
Sem calibração, a amostra em escala cheia é tratada como pascal (1 FS = 1 Pa ≈ 94 dB SPL). Loudness, sharpness, roughness, tonalidade,
SII etc. dependem do nível absoluto, mas `MetricView` não mostra aviso; o print do README mostra "19,13 sone" para um arquivo sintético
sem calibração. Um engenheiro compara esse número com uma especificação e erra. Mínimo: selo "não calibrado — 1 FS = 94 dB SPL" no
valor global, na tabela do Batch e no XLSX.

### 1.4 Respostas 500 devolvem o traceback inteiro ao navegador
`unhandled_exception_handler` coloca `traceback` no JSON. Mostra caminhos e trechos de código; somado a 1.1, facilita ataques. Registrar no
log e devolver só uma mensagem e um id de erro.

---

## 2. Correção técnica (acústica / processamento de sinais)

| # | Achado | Impacto para NVH | Prioridade |
|---|---|---|---|
| 2.1 | **1/3 de oitava** com Butterworth de 4ª ordem em `sosfiltfilt` (resposta ao quadrado: −6 dB na borda) e bordas em base 2. Medido: ruído branco perde 0,44 dB na soma das bandas; um tom de 1122 Hz (borda 1000/1250) aparece em −14,9 e −13,0 dB contra −9,0 dB reais (1,9 dB perdidos na soma). | Níveis por banda não comparáveis com sonômetro classe 1 nem com relatório de norma. Usar filtros IEC 61260-1 (base 10, classe 1, decimação multitaxa) ou somar linhas de FFT por banda, e testar contra as máscaras da norma. | P1 |
| 2.2 | **Espectro** = uma única FFT com Hann sobre o arquivo inteiro. Sem média (Welch), sem escolha de resolução, sem PSD (dB/Hz), sem autoespectro RMS/pico explícito. | Ruído de banda larga fica "cabeludo"; resultado muda com a duração do trecho. NVH espera autopower médio com Δf escolhido e escala declarada. | P1 |
| 2.3 | **Espectrograma** ignora a calibração (sempre dB relativo) e reduz o eixo de tempo com `[::step]`, que descarta colunas. | Um clique curto pode sumir do mapa — contradiz a redução por pico usada no resto do app. Não dá para ler dB SPL. | P1 |
| 2.4 | **Loudness ISO 532-1**: o valor global destacado é o estacionário, também para sinais variáveis. A ISO 532-1 recomenda N5 (ou Nmax) para sons não estacionários; o N5 existe, mas fica escondido nas estatísticas. Batch, SIL e o annoyance Zwicker–Fastl usam o estacionário. | Valor de cabeçalho errado para run-ups, portas batendo, transientes. Mostrar N5 como principal quando o sinal varia; deixar o usuário escolher (N, N5, N10, Nmax) no Batch. | P1 |
| 2.5 | Rótulo do gráfico de tempo das métricas: "Specific Loudness (sone)" (tirado de `y_label` cortado no parêntese). O gráfico é N(t), não específico. Vale para todas as métricas. | Erro visível em print de relatório. | P1 (trivial) |
| 2.6 | Métricas psicoacústicas usam só o canal esquerdo; ECMA-418-2 é chamada com `binaural=False`. | A ECMA-418-2 define a combinação binaural (loudness, roughness, tonalidade). Gravação de cabeça artificial: falta L, R e o valor binaural. | P1 |
| 2.7 | ECMA-418-2 roughness/tonality aceitam ~2,5–3 s no Render (440–540 MB por segundo). | Inútil para um run-up de 20 s. Ver arquitetura (3.2). | P1 |
| 2.8 | TNR/PR e SII sem validação contra ferramenta de referência (já está no roadmap). | Não citar em relatório até validar. | P1 |
| 2.9 | Annoyance SIL: regressão ajustada em sons de geladeira, aplicada a qualquer arquivo sem aviso de domínio de validade. | Mostrar o domínio de validade na coluna e na documentação. | P2 |
| 2.10 | FRF: uma referência só, ajuste SDOF por pico. Sem MDOF (LSCF/PolyMAX), sem diagrama de estabilização, sem MAC, sem multi-referência, sem formas modais/geometria. Detecção de duplo impacto e de saturação: verificar. | Bom para ensino e checagem rápida; insuficiente para modal de verdade. | P2 |

---

## 3. Arquitetura

### 3.1 O que está bom
- Sessões recuperáveis pelo navegador (IndexedDB + replay das etapas): solução inteligente para disco efêmero.
- `limits.py`: orçamento de memória medido, fila única com cancelamento, recusa antecipada com a duração que cabe, ajuste do glibc. Raro ver isso bem feito.
- Cache por chave (métrica, campo, calibração, trecho); trechos como *views* do numpy.
- Mensagens do servidor em PT/EN; documentação bilíngue extensa, com referências.

### 3.2 Gargalo central: um processo, um slot de cálculo, 2 GB
Todo usuário do mundo entra na mesma fila; um cálculo de 75 s bloqueia todos os outros; ECMA cabe em poucos segundos de áudio.
Caminhos (não excludentes):

1. **Implementação em blocos (streaming) da ECMA-418-2** — o banco de filtros auditivos é causal; processar em blocos com sobreposição
   torna a memória O(bloco) em vez de O(duração). É o que mais destrava o uso real, e é trabalho de DSP, não de infraestrutura. **P1**
2. **Fila de jobs** (worker separado: RQ/Arq/Celery + Redis, ou processos `multiprocessing`) com API assíncrona `POST /jobs` → `GET /jobs/{id}`.
   Hoje o cálculo roda na thread da requisição HTTP; um job sobrevive a timeouts de proxy e permite vários workers. **P2**
3. **Modo local de primeira classe**: imagem Docker publicada (`docker run -p 8000:8000 pysqa-web`) ou pacote `pip install pysqa-web && pysqa-web`.
   Para empresas de NVH, dados confidenciais **não podem** subir para um servidor público; o modo local resolve confidencialidade e limites
   de uma vez. **P1**
4. Pyodide/WebAssembly no navegador: atraente, mas MoSQITo + SciPy no navegador é pesado; deixar como pesquisa. **P3**

### 3.3 Dívida técnica
| Item | Sugestão | Prioridade |
|---|---|---|
| Sem CI | GitHub Actions: suítes sem servidor + servidor + `tsc` + `vite build` em cada push. O `tsc` "com 6 erros conhecidos" impede usar o código de saída: corrigir os 6 (tipagem do `title`) e exigir zero. | P1 |
| Testes são scripts com `print` | Migrar para `pytest` (mantendo os mesmos casos), com fixtures de servidor; relatório de cobertura. | P2 |
| Arquivos gigantes: `RecordingPage.tsx` (99 KB), `PlotPanel.tsx` (61 KB), `audio_service.py` (46 KB) | Quebrar por responsabilidade (cada view em um arquivo; métricas num registro `METRICS = {key: MetricSpec}` em vez do `if` em cadeia de `_dispatch_metric`). Um registro único no backend, exposto por `GET /api/metrics`, eliminaria a lista de 6 arquivos do checklist "Adicionar uma métrica". | P2 |
| Docs PT e EN duplicados em TSX (~750 linhas cada) | Fonte única (MDX ou blocos com chaves de tradução) para não divergir. | P2 |
| `demoData.ts` (205 KB), `demoFrf.ts` (158 KB), `demoIpm.ts` (80 KB) no bundle | Mover para `public/` como JSON carregado sob demanda. | P2 |
| `CORS *`, sem autenticação, rate-limit do feedback confia em `X-Forwarded-For` (falsificável) | Restringir origem ao domínio do site; usar o IP do proxy do Render. | P2 |
| Áudio em RAM como float64 | float32 corta a RAM pela metade (o suficiente para todas as métricas). | P2 |
| `requirements.txt` sem trava de versões (só `>=`) | `pip-compile`/lock: um deploy novo pode trazer um SciPy/MoSQITo que muda números. Para software de medição, reprodutibilidade é requisito. | P1 |
| Código órfão e dependências sem uso (já listados no `PROJECT_MAP.md`) | Remover. | P3 |
| Versão "0.1.0" em todo lugar, sem changelog | Versionar e mostrar a versão (e as versões de MoSQITo/SHM) no app e em todo export. | P1 |

---

## 4. UI/UX e fluxo — olhando como engenheiro de NVH

### 4.1 Rastreabilidade (o que mais falta para uso profissional)
Um número de psicoacústica sem contexto não vale em relatório. Todo resultado exportado (XLSX, CSV, PNG) deveria levar:
versão do app e das bibliotecas, norma e variante, tipo de campo, calibração (mV/Pa e FS), trecho, taxa de amostragem, canal, data.
Hoje parte disso fica só na tela. **P1**

### 4.2 Fluxo de calibração
- Calibração por arquivo, digitando mV/Pa. Falta: **"aplicar a todos os arquivos"**, **calibrar a partir de um arquivo de calibrador (94/114 dB a 1 kHz)**
  dentro do Post-Processing (o assistente existe só na Aquisição) e ler sensibilidade de metadados quando houver. **P1**
- Selo de calibração visível em cada arquivo da lista. **P1**

### 4.3 Comparação
Só dois arquivos (selecionado + "comparar com"). NVH compara variantes: 5 ventiladores, 3 versões de escapamento. Sugestão: sobrepor N arquivos
em todas as views, com legenda, cores consistentes, e um modo **delta** (A − B em dB). **P1**

### 4.4 Hierarquia visual
- Valor global pequeno (texto de 11 px no canto). Fazer um cartão de resultado: valor grande, unidade, N5/N10/Nmax, norma, selo de calibração. **P2**
- Densidade: o painel lateral ocupa largura fixa mesmo em telas grandes, e o Batch abre como "mais uma view". Batch é o fluxo principal de quem testa
  produtos em série: merece página própria, com gráficos (barras por arquivo, dispersão métrica × métrica). **P2**
- Atalhos de teclado (lista visível com `?`), tema claro para impressão/relatório. **P3**

### 4.5 Entrada de dados
Só WAV no Post-Processing. Engenheiros de NVH chegam com: FLAC, WAV com cabeçalho de calibração (BEXT/iXML), **HDF5 / .mat**, **TDMS** (NI), **UFF 58**
(já lido no FRF, mas não no Post-Processing), formatos HEAD/Siemens/B&K exportados para UFF. Prioridade: FLAC e UFF58 no Post-Processing (P1),
.mat/HDF5 e TDMS (P2). Também: arquivos multicanal (>2), escolhendo o canal. **P1**

### 4.6 Erros e espera
O fluxo de recusa com a duração que cabe é bom. Falta mostrar uma estimativa antes de clicar (o servidor já tem o modelo de tempo/memória):
"esta métrica cabe em 3 s deste arquivo — selecionar trecho?". **P2**

---

## 5. Novas funcionalidades (por valor para NVH)

### P1 — o que um engenheiro de NVH sente falta no primeiro dia
1. **Análise de ordens / rotação**: canal de tacômetro (ou extração de RPM do próprio sinal por rastreamento de ordem dominante),
   **mapa de Campbell/colormap RPM × frequência**, cortes de ordem (nível vs RPM), métricas psicoacústicas vs RPM (loudness, sharpness vs RPM).
   É *a* ferramenta de NVH automotivo e de máquinas rotativas; hoje não existe nada (nenhuma ocorrência de `rpm`/`tacho` no código).
2. **Níveis padronizados com ponderação temporal**: LAF(t), LAS(t), Leq por intervalo, L10/L90, LCpeak — como gráfico e no Batch. Parte existe
   (`_signal_stats`), mas só como números globais.
3. **Psicoacústica binaural (L, R, binaural)** segundo ECMA-418-2.
4. **Relatório PDF/HTML** com gráficos, tabelas, metadados de 4.1 e logotipo do usuário. Já estava na lista de ideias antigas.
5. **Projeto salvo** (`.pysqa` = configuração + resultados + referências aos arquivos), não só a configuração `.json`.

### P2
6. **Audibilidade tonal** ISO 1996-2 / ISO/TS 20065 / DIN 45681 (já no roadmap) e **tonalidade de Aures**.
7. **Annoyance alternativos** (More 2010, Di et al. 2016 — já no roadmap), com o domínio de validade explícito.
8. **Filtragem para escuta** (jury testing): filtrar ordens/tons e ouvir o resultado em A/B, com nível de reprodução calibrado. O preview ao vivo de filtro já existe — estender para "remover ordem k" e "remover tom em f".
9. **Teste de júri**: o módulo Audio Preparation prepara estímulos; falta **aplicar** o teste (comparação pareada, escala semântica, ranking) no navegador e
   correlacionar com as métricas (regressão como a do SIL, mas ajustada pelo próprio usuário). Fecharia o ciclo métrica ↔ percepção, que é o
   diferencial do projeto e da linha de pesquisa.
10. **Espectro de envelope / modulação** como análise de primeira classe (espectro de modulação por banda crítica): base para diagnosticar roughness/FS.
11. **Correlação de métricas no Batch** (matriz de correlação, dispersão, ranking).
12. FRF: MDOF com diagrama de estabilização, multi-referência, MAC, exportar UFF 55/58.

### P3 — ideias
13. API pública documentada + cliente Python (`pysqa.compute("loudness_zwk", wav)`) para automação em linha de produção (end-of-line testing).
14. Monitoramento de linha: pasta observada → Batch automático → passa/falha com os limites que já existem.
15. Biblioteca de sons de referência (calibrador, tom 1 kHz 40 dB = 1 sone, AM 70 Hz = 1 asper) para o usuário verificar a instalação.
16. Comparação contra "golden sample" com tolerância por banda (máscara de espectro).
17. Colaboração: link compartilhável de um resultado (sem o áudio, ou com o áudio se o dono quiser).

---

## 6. Verificação científica (credibilidade)
O público de NVH só adota se os números baterem com ArtemiS/PAK/Test.Lab. Sugestão: uma página **"Validação"** na documentação e um teste
automático por métrica com os casos de referência das normas (ISO 532-1 anexo B, DIN 45692 1 acum, 1 asper, 1 vacil, ECMA-418-2 anexos,
IEC 61260 máscaras, IEC 61672 ponderações), com tabela "esperado × obtido × tolerância" gerada pelo CI. Isso vira também argumento de
publicação. **P1**

---

## 7. Decisões (12/12/2026) e mapa de desenvolvimento

Decisões de Henrique: foco inicial em **pesquisa e ensino**; o site hospedado é **vitrine** (sem investir em escala de servidor);
ordem das fases 0 e 1 confirmada; UI/UX e fluxo entram como fase própria, revisada junto com ele.

| Fase | Foco | Escopo |
|---|---|---|
| **0 · Hotfix** | Segurança e integridade | 1.1 traversal (+ trocar segredos no Render, feito por Henrique), 1.2 canais preservados, 1.3 aviso de não calibrado, 1.4 sem traceback |
| **1 · Confiável** | Números que valem em artigo e aula | 2.1 1/3 de oitava IEC 61260, 2.2 espectro médio/PSD, 2.3 espectrograma calibrado e sem perda de picos, 2.4 N5, 2.5 rótulos, 4.1 metadados nos exports, versão do app e das bibliotecas, lock de dependências, CI, página e testes de **Validação** (seção 6), corrigir os 6 erros do `tsc` |
| **2 · UI/UX e fluxo** | Uso diário | quebrar `PlotPanel.tsx` antes; cartão de resultado (4.4), calibração para todos e por arquivo de calibrador + selo (4.2), comparação de N arquivos + delta (4.3), Batch como página com gráficos e correlação, estimativa do que cabe antes de calcular (4.6), FLAC e multicanal com escolha de canal, atalhos |
| **3 · Pesquisa e ensino** | Diferencial | psicoacústica binaural ECMA-418-2, teste de júri no navegador + regressão própria, audibilidade tonal (ISO 1996-2 / ISO/TS 20065 / DIN 45681), tonalidade de Aures, annoyance More / Di, espectro de modulação, níveis LAF/LAS e percentis, biblioteca de sons de referência |
| **4 · Depois** | Quando sair de vitrine | ordens/RPM, ECMA-418-2 em blocos, imagem Docker local, fila de jobs, registro único de métricas, FRF MDOF, API/cliente Python |

**Fase 3 dividida (12/12/2026, escolha de Henrique):** **3A · Ensino e verificação** (níveis LAF/LAS e percentis IEC 61672-1, espectro de modulação por
banda crítica, biblioteca de sons de referência ligada à Validação) primeiro, num PR sobre o branch da Fase 2; depois **3B · Métricas de pesquisa**
(binaural ECMA-418-2, ISO/TS 20065, tonalidade de Aures, annoyance More / Di) e **3C · Teste de júri** (começa por rascunho de fluxo e telas, revisado com ele).
