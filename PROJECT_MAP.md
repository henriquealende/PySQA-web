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
| `start_share.bat` + `ngrok.exe` | compartilhar via túnel ngrok (antes do Render) | obsoleto |

## Código órfão no git

Nenhum: `graph_utils.py` e `audio_utils.py` (código do PySQA desktop) já não existem no repositório.

## Candidatos a limpeza

1. **`start_share.bat` e `ngrok.exe` (32 MB)** — o ngrok não é mais necessário com o Render. `ngrok.exe` já está no `.gitignore` (só ocupa disco); o `.bat` está versionado.
2. **`backend/tmp_sessions/` (94 itens, 128 MB)** — sessões locais antigas; ignorado pelo git; apagar com o servidor parado.
3. **Fora do repositório** (pasta `PySQA-Web/`, acima desta):
   - `CLAUDE.md` (10 KB, de 29/05) — versão antiga e desatualizada, duplica o do repositório.
   - `PySQA_Web_Plan.md` — plano original de maio; histórico.
   - `zinOxI1C` (69 KB) — arquivo zip sem extensão, de 28/05, com cópia antiga dos scripts `start_*`. Lixo.
   - `.claude/` — `launch.json` e `start-frontend.cjs` do preview; úteis só para a ferramenta.
4. **Dependências**: `aiofiles` foi removido (nada importa). `tqdm` e `bottleneck` são exigidos pelo `sottek-hearing-model` (continuam instalados; `bottleneck` fica listado). `matplotlib` só em `mpi_legacy.py`, num método de diagnóstico opcional. As versões estão fixadas em `requirements.txt` (diretas) e `requirements-lock.txt` (completo).
5. **`CLAUDE.md` do repositório** — lista como "faltando" itens que já foram feitos (calibração, opções de spectrogram/envelope/octave, field type, annoyance, FRF, aquisição). Vale reescrever.
6. **`dev-tests/`** — 24 arquivos. Testes de verdade: `test_*.py` e `test_*.js`. Scripts de uso único/diagnóstico (candidatos a arquivar): `memexp.py`, `probe_wav.py`, `recv.py`, `seed_fidelity.py`, `check_exports.py`, `drive.py`, `stress.py`, `docker-test/` (simulavam o plano Starter de 512 MB, já trocado pelo Standard). `edits.py` é um workaround do Edit no OneDrive.

## Falsos órfãos (parecem sem uso, mas estão em uso)

- `frontend/src/i18n/locales/*/*.ts`: carregados por `import.meta.glob` em `i18n/index.ts`.
- `frontend/vite.config.ts` e os `.d.ts`: lidos pelas ferramentas de build.
- Todos os componentes e páginas do frontend têm pelo menos um importador.
