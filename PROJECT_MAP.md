# PySQA Web — Mapa do projeto

Repositório = esta pasta (`PySQA web`). Deploy: Render (`render.yaml`), um único serviço FastAPI que também serve o frontend compilado.

## Estrutura (o que é cada coisa)

| Caminho | Papel | Estado |
|---|---|---|
| `backend/main.py` | App FastAPI, handlers, `/api/health`, serve `frontend/dist` | em uso |
| `backend/routers/` | `audio`, `processing`, `export`, `frf`, `feedback`, `auralization`, `limits_info` (`/api/limits/table` e `/estimate`: o que cabe neste servidor, dito antes de calcular) | em uso |
| `backend/services/` | `audio_service`, `session_store`, `frf_service`, `order_service` (análise de ordens e RPM, #45: `GET /api/audio/{sessão}/{áudio}/orders`; Vold-Kalman `orders/vk`, `POST /api/processing/order-filter` e `order-split`) | em uso |
| `backend/processing/` | filtros e janelamento; `order_analysis.py` (RPM do tacômetro e do som, reamostragem angular, mapas RPM × ordem e RPM × frequência, cortes de ordem; teste em `dev-tests/test_orders.py`) | em uso |
| `backend/auralization/` | HRTF (SOFA e modelo esférico), respostas de sala (RIR/BRIR) com parâmetros ISO 3382, sala sintética e ruído de fundo (cenários rápidos), fone (compensar/simular a partir de CSV), nível em dB SPL, cadeia de renderização, catálogo de bases abertas com licença | em uso |
| `backend/psychoacoustics/` | loudness, sharpness, roughness, tonalidade, IPM (`mpi.py`), `fluctuation_ecma.py` (FS ECMA-418-2), `levels.py` (LAF/LAS IEC 61672-1, LN, LCpeak, SEL), `modulation.py` (espectro de modulação por banda crítica), `tonality_aures.py` (tonalidade de Aures, porte do SQAT, GPL-3.0), `tonal_audibility.py` (audibilidade tonal ISO/TS 20065), `binaural.py` (loudness e roughness binaurais ECMA-418-2), `extra_metrics.py` (sharpness Aures/Bismarck/Fastl via MoSQITo; TNR/PR e SII), `ecma74_tonal.py` (TNR/PR ECMA-74: cópia do MoSQITo com duas correções), `sii.py` (SII ANSI S3.5, terço de oitava, escrito da norma); `ecma_fast/` (cópias enxutas do Sottek Hearing Model: banco de filtros, loudness, tonalidade e roughness, `roughness_exact.py`, #46) | em uso |
| `backend/utils/` | `lang`, `limits`, `samples`, `audio_io` (leitor único dos formatos aceitos: WAV, FLAC, AIFF, via libsndfile; teste em `dev-tests/test_formats.py`), `reference_sounds` (biblioteca de sons de referência gerados em código; servida por `routers/reference_sounds.py` em `/api/reference-sounds`, mostrada em Documentação > Validação por `components/ReferenceSounds.tsx`) | em uso |
| `backend/services/calibrator_service.py` | sensibilidade (mV/Pa) a partir de uma gravação de calibrador acústico (`POST /api/audio/{sessão}/{áudio}/calibrator`; teste em `dev-tests/test_calibrator.py`) | em uso |
| `frontend/src/` | App React: `pages/` (PostProcessing, Batch, SystemAnalysis, DataAcquisition, Docs; `pages/Batch/` = a página do Lote: `BatchPage`, `Controls` (linha de colunas) + `ColumnPicker` e `columnGroups.ts` (grupos, conjuntos prontos, busca; `test_batch_picker.js`), `ResultsTable`, `useBatchRun`, `useBatchTable`, `exportBatch` (XLSX; `batchTable`/`batchMeta` também alimentam o relatório), `batchReport.ts` (puro: barras para o papel, aprovação por limite, ranking, correlação com p e IC, fórmulas, cálculos pulados; `test_batch_report.js`), `ModelEditor`, `charts/`, `JuryPanel` + `jury.ts` + `useJuryRegression` (notas do júri como coluna e regressão, #27); as contas de correlação estão em `utils/stats.ts`, a regressão múltipla em `utils/regression.ts`), `components/` (`ui/` tem as peças visuais comuns, #84: `Card`, `Chip`, `InfoTip`, `EmptyState`; `plot/` tem um arquivo por vista do painel de gráficos: `NormalView`, `MetricView` com `ResultCard`, `SpectrogramView`, `OctaveView`, `EnvelopeView`, `OrderView` (análise de ordens, #45; a métrica × RPM agrupa a curva da métrica em `utils/orderMetric.ts`, `test_order_metric.js`; o Vold-Kalman está em `backend/processing/vold_kalman.py`, `test_vold_kalman.py`); `PlotPanel.tsx` só escolhe a vista; `CalibrationSection.tsx` é a calibração do microfone), `api/`, `store/`, `hooks/`, `i18n/`; comparação de arquivos: `utils/compare.ts`, `utils/mergeSheets.ts`, `utils/fileRoles.ts`, `utils/handoff.ts`, `hooks/useCompare.ts`, `hooks/useMultiFetch.ts`, `components/CompareSelect.tsx`, `hooks/useShortcuts.ts` + `utils/shortcuts.ts` + `components/ShortcutsHelp.tsx` (atalhos de teclado), `components/ChannelSection.tsx` (canal das métricas e canais mostrados, por arquivo), `utils/channels.ts` (parte pura, testada em `test_config.js`) e `utils/channelState.ts` (lê a escolha da store; a API usa), `components/plot/compareParts.tsx`; relatório HTML/PDF (#52): `utils/report.ts` (puro: HTML, tema claro dos gráficos, filtro do logotipo; `test_report.js`), `utils/reportPdf.ts` (o mesmo documento em PDF com jsPDF + jspdf-autotable, fonte DejaVu Sans reduzida em `assets/fonts/`; `test_report_pdf.js`), `api/report.ts` (monta o documento, captura os gráficos, salva HTML/PDF e imprime), `components/ReportModal.tsx`; projeto `.pysqa` (#53): `utils/project.ts` (puro: ZIP, leitura e checagem; `test_project.js`), `api/project.ts` (salvar e abrir), `api/applyConfig.ts` (aplica uma configuração, usado também pelo `.json`), `components/ProjectMenu.tsx`; avisos que fecham e registro de eventos (#82): `components/Notice.tsx` (a caixa de aviso única, com ×), `store/useNotices.ts` (fechados nesta aba / ocultos neste navegador), `utils/eventLog.ts` (puro: eventos, repetições, limite, texto; `test_event_log.js`), `store/useEventLog.ts` (o registro no localStorage e os erros não tratados), `components/EventLog.tsx` (botão do cabeçalho e janela) | em uso |
| `frontend/src/pages/Jury/` | Página Teste de júri (`/listening-test`, menu abaixo da Preparação de áudios): `model.ts` (arquivo `.pysqa-teste`, sorteio dos ensaios, puro), `juryStats.ts` (Bradley–Terry, ζ/u/W de Kendall, intervalos; puro), `storage.ts` (IndexedDB), `audio.ts` (leitura, reprodução, checagem de fone), `Builder`, `Apply`, `Runner` (tela do avaliador), `Results`, `exportJury.ts` (XLSX via `utils/xlsxLite.ts` e CSV, no navegador); teste em `dev-tests/test_jury.js`. Nada vai para o servidor | em uso |
| `frontend/src/pages/Home/` | Página inicial (`/`, #65): `content.ts` (cartões das páginas, passos de um estudo, grandezas com som de referência; puro), `Art.tsx` (desenhos SVG no lugar das capturas), `Reveal.tsx` (entrada ao rolar), `HomePage.tsx`. O cabeçalho comum é `components/AppHeader.tsx` com `components/pageInfo.ts` (nome, frase e documentação de cada página) e as Configurações em `store/usePrefs.ts` (animações, página inicial); teste em `dev-tests/test_home.js` | em uso |
| `frontend/src/pages/Roadmap/` | Página Roadmap (`/roadmap`, menu lateral acima da Documentação): `roadmap.ts` (conteúdo PT/EN: funcionalidades por módulo e fases, cada item aponta para a sua issue), `live.ts` (estado ao vivo das issues pela API do GitHub; teste em `dev-tests/test_roadmap.js`) | em uso |
| `.github/` | `workflows/ci.yml` (testes), `workflows/release.yml` (tag e release a cada versão nova), `ISSUE_TEMPLATE/` (formulários), `pull_request_template.md`, `dependabot.yml` | em uso |
| `CONTRIBUTING.md`, `CHANGELOG.md` | Como registrar tarefas, rótulos, fases, versões e deploy; histórico de versões (fonte das notas de release; `dev-tests/changelog_section.py`) | em uso |
| `frontend/public/` | logo e `recorder-processor.js` (worklet) | em uso |
| `dev-tests/` | verificações de desenvolvimento (não fazem parte do app) | ver abaixo |
| `render.yaml` | Blueprint do Render | em uso |
| `start_backend.*`, `start_frontend.*` | subir o app local (o README os cita) | em uso |

## Fora da `main`

Planos, auditorias e notas de trabalho não ficam no repositório: cada tarefa é uma issue (ver `CONTRIBUTING.md`).
Arquivos locais ignorados pelo git: `backend/tmp_sessions/` (sessões; apagar com o servidor parado), `backend/feedback/` (relatos de bug).

## Dependências

`tqdm` e `bottleneck` são exigidos pelo `sottek-hearing-model`. `matplotlib` só em `mpi_legacy.py`, num método de diagnóstico opcional.
As versões estão fixadas em `requirements.txt` (diretas) e `requirements-lock.txt` (completo). `dev-tests/edits.py` é a ajuda para editar
arquivos na pasta do OneDrive (ver `CLAUDE.md`).

## Falsos órfãos (parecem sem uso, mas estão em uso)

- `frontend/src/i18n/locales/*/*.ts`: carregados por `import.meta.glob` em `i18n/index.ts`.
- `frontend/vite.config.ts` e os `.d.ts`: lidos pelas ferramentas de build.
- Todos os componentes e páginas do frontend têm pelo menos um importador.
