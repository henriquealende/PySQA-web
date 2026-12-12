# PySQA Web — Mapa do projeto

Repositório = esta pasta (`PySQA web`). Deploy: Render (`render.yaml`), um único serviço FastAPI que também serve o frontend compilado.

## Estrutura (o que é cada coisa)

| Caminho | Papel | Estado |
|---|---|---|
| `backend/main.py` | App FastAPI, handlers, `/api/health`, serve `frontend/dist` | em uso |
| `backend/routers/` | `audio`, `processing`, `export`, `frf`, `feedback`, `auralization`, `limits_info` (`/api/limits/table` e `/estimate`: o que cabe neste servidor, dito antes de calcular) | em uso |
| `backend/services/` | `audio_service`, `session_store`, `frf_service` | em uso |
| `backend/processing/` | filtros e janelamento | em uso |
| `backend/auralization/` | HRTF (SOFA e modelo esférico), respostas de sala (RIR/BRIR) com parâmetros ISO 3382, sala sintética e ruído de fundo (cenários rápidos), fone (compensar/simular a partir de CSV), nível em dB SPL, cadeia de renderização, catálogo de bases abertas com licença | em uso (fases 1 e 2; plano em `PLANO_PREPARACAO_AUDIOS.md`) |
| `backend/psychoacoustics/` | loudness, sharpness, roughness, tonalidade, IPM (`mpi.py`), `fluctuation_ecma.py` (FS ECMA-418-2), `levels.py` (LAF/LAS IEC 61672-1, LN, LCpeak, SEL), `modulation.py` (espectro de modulação por banda crítica), `extra_metrics.py` (sharpness Aures/Bismarck/Fastl, TNR/PR ECMA-74, SII ANSI S3.5, via MoSQITo) | em uso |
| `backend/utils/` | `lang`, `limits`, `samples`, `audio_io` (leitor único dos formatos aceitos: WAV, FLAC, AIFF, via libsndfile; teste em `dev-tests/test_formats.py`), `reference_sounds` (biblioteca de sons de referência gerados em código; servida por `routers/reference_sounds.py` em `/api/reference-sounds`, mostrada em Documentação > Validação por `components/ReferenceSounds.tsx`) | em uso |
| `backend/services/calibrator_service.py` | sensibilidade (mV/Pa) a partir de uma gravação de calibrador acústico (`POST /api/audio/{sessão}/{áudio}/calibrator`; teste em `dev-tests/test_calibrator.py`) | em uso |
| `frontend/src/` | App React: `pages/` (PostProcessing, Batch, SystemAnalysis, DataAcquisition, Docs; `pages/Batch/` = a página do Lote: `BatchPage`, `Controls`, `ResultsTable`, `useBatchRun`, `useBatchTable`, `exportBatch`, `ModelEditor`, `charts/`; as contas de correlação estão em `utils/stats.ts`), `components/` (`plot/` tem um arquivo por vista do painel de gráficos: `NormalView`, `MetricView` com `ResultCard`, `SpectrogramView`, `OctaveView`, `EnvelopeView`; `PlotPanel.tsx` só escolhe a vista; `CalibrationSection.tsx` é a calibração do microfone), `api/`, `store/`, `hooks/`, `i18n/`; comparação de arquivos: `utils/compare.ts`, `utils/mergeSheets.ts`, `utils/fileRoles.ts`, `utils/handoff.ts`, `hooks/useCompare.ts`, `hooks/useMultiFetch.ts`, `components/CompareSelect.tsx`, `hooks/useShortcuts.ts` + `utils/shortcuts.ts` + `components/ShortcutsHelp.tsx` (atalhos de teclado), `components/ChannelSection.tsx` (canal das métricas e canais mostrados, por arquivo), `utils/channels.ts` (parte pura, testada em `test_config.js`) e `utils/channelState.ts` (lê a escolha da store; a API usa), `components/plot/compareParts.tsx` | em uso |
| `frontend/src/pages/Roadmap/` | Página Roadmap (`/roadmap`, menu lateral acima da Documentação): `roadmap.ts` (conteúdo PT/EN: funcionalidades por módulo e fases, cada item aponta para a sua issue), `live.ts` (estado ao vivo das issues pela API do GitHub; teste em `dev-tests/test_roadmap.js`) | em uso |
| `.github/` | `workflows/ci.yml` (testes), `workflows/release.yml` (tag e release a cada versão nova), `ISSUE_TEMPLATE/` (formulários), `pull_request_template.md`, `dependabot.yml` | em uso |
| `CONTRIBUTING.md`, `CHANGELOG.md` | Como registrar tarefas, rótulos, fases, versões e deploy; histórico de versões (fonte das notas de release; `dev-tests/changelog_section.py`) | em uso |
| `frontend/public/` | logo e `recorder-processor.js` (worklet) | em uso |
| `dev-tests/` | verificações de desenvolvimento (não fazem parte do app) | ver abaixo |
| `render.yaml` | Blueprint do Render | em uso |
| `start_backend.*`, `start_frontend.*` | subir o app local (o README os cita) | em uso |

## Fora da `main`

Planos, auditorias e notas de trabalho não ficam no repositório: cada tarefa é uma issue (ver `CONTRIBUTING.md`). Removidos em 12/12/2026,
e ainda no histórico do git (commit `ba0887e`): `AUDITORIA_2026-12.md`, `PLANO_PREPARACAO_AUDIOS.md`, `docs/IPM_AUDITORIA.md`,
`docs/IPM_PROPOSTAS_TESE.md`, `start_share.bat` (túnel ngrok, anterior ao Render) e `dev-tests/archive/` (diagnósticos de uso único).
Arquivos locais ignorados pelo git: `backend/tmp_sessions/` (sessões; apagar com o servidor parado), `backend/feedback/` (relatos de bug).

## Dependências

`tqdm` e `bottleneck` são exigidos pelo `sottek-hearing-model`. `matplotlib` só em `mpi_legacy.py`, num método de diagnóstico opcional.
As versões estão fixadas em `requirements.txt` (diretas) e `requirements-lock.txt` (completo). `dev-tests/edits.py` é a ajuda para editar
arquivos na pasta do OneDrive (ver `CLAUDE.md`).

## Falsos órfãos (parecem sem uso, mas estão em uso)

- `frontend/src/i18n/locales/*/*.ts`: carregados por `import.meta.glob` em `i18n/index.ts`.
- `frontend/vite.config.ts` e os `.d.ts`: lidos pelas ferramentas de build.
- Todos os componentes e páginas do frontend têm pelo menos um importador.
