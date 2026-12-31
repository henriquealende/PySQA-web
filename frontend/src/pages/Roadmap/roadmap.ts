/**
 * Content of the Roadmap page (route /roadmap): what each module does today and the phases of the project, in PT and EN.
 *
 * This file is the single source of the public roadmap. GitHub issues are the single source of each task: an item names its issue,
 * and the page reads the issue's live state (open, closed, labels) from the GitHub API, falling back to the `status` written here.
 * When a phase ends, move its items to `done`, write the version and the pull request, and add the new phase. Checked by
 * dev-tests/test_roadmap.js (ids, both languages, issue numbers).
 */
export type L = { pt: string; en: string }

/** Where a phase stands. `continuous` = no date, done between phases. */
export type PhaseStatus = 'done' | 'next' | 'planned' | 'later' | 'continuous'

export type Area = 'pp' | 'batch' | 'sa' | 'daq' | 'ap' | 'jury' | 'docs' | 'infra'

export interface RoadmapItem {
  id: string
  title: L
  area: Area
  /** GitHub issue that tracks it (the live state comes from there). */
  issue?: number
}

export interface Phase {
  id: string
  title: L
  summary: L
  status: PhaseStatus
  /** GitHub milestone number (open phases). */
  milestone?: number
  /** Release and pull request (finished phases). */
  version?: string
  pr?: number
  date?: string
  items: RoadmapItem[]
}

export interface Module {
  id: Area
  /** i18n key of the module name (the same as the side navigation). */
  label: string
  /** Route of the module, or of its documentation. */
  to: string
  features: L[]
}

export const REPO = 'henriquealende/PySQA-web'

const l = (pt: string, en: string): L => ({ pt, en })

/** What each module does today (version 0.7.0). */
export const MODULES: Module[] = [
  {
    id: 'pp', label: 'nav.postProc', to: '/post-processing', features: [
      l('WAV, FLAC e AIFF com qualquer número de canais; escolha do canal das métricas e dos canais mostrados',
        'WAV, FLAC and AIFF with any number of channels; choice of the metric channel and of the channels shown'),
      l('Vistas: forma de onda, espectro médio (Welch, nível por linha ou PSD), espectrograma calibrado, 1/3 de oitava IEC 61260-1 classe 1 (Z/A/C), envelope',
        'Views: waveform, averaged spectrum (Welch, level per line or PSD), calibrated spectrogram, 1/3 octave IEC 61260-1 class 1 (Z/A/C), envelope'),
      l('19 métricas: loudness ISO 532-1 e ECMA-418-2; sharpness DIN 45692, Aures, von Bismarck, Fastl; roughness Daniel & Weber e ECMA-418-2; flutuação e tonalidade ECMA-418-2; tonalidade de Aures; audibilidade tonal ISO/TS 20065; IPM; TNR/PR ECMA-74; SII ANSI S3.5; LAF/LAS IEC 61672-1; espectro de modulação; loudness e roughness ECMA binaurais',
        '19 metrics: loudness ISO 532-1 and ECMA-418-2; sharpness DIN 45692, Aures, von Bismarck, Fastl; roughness Daniel & Weber and ECMA-418-2; fluctuation strength and tonality ECMA-418-2; Aures tonality; tonal audibility ISO/TS 20065; IPM; TNR/PR ECMA-74; SII ANSI S3.5; LAF/LAS IEC 61672-1; modulation spectrum; binaural ECMA loudness and roughness'),
      l('Processamento: filtros PA/PB/PF/notch com prévia ao vivo, janelamento, ponderação, ajuste de loudness, análise de um trecho',
        'Processing: HP/LP/BP/notch filters with live preview, windowing, weighting, loudness adjustment, analysis of a section'),
      l('Calibração em mV/Pa digitada, para todos os arquivos ou medida de uma gravação de calibrador; selo cal/uncal em cada arquivo',
        'Calibration in mV/Pa, typed, for all files or measured from a calibrator recording; cal/uncal badge on every file'),
      l('Cartão de resultado (valor, norma, N5…N95, avisos de DC, saturação e dupla ponderação), comparação de até 8 arquivos com Δ vs A e escuta A/B/1-8',
        'Result card (value, standard, N5…N95, DC, clipping and double-weighting warnings), comparison of up to 8 files with Δ vs A and A/B/1-8 listening'),
      l('O que cabe no servidor é dito antes de calcular; campo livre ou difuso',
        'What fits on the server is said before computing; free or diffuse field'),
      l('Exportação WAV/XLSX/CSV com metadados de proveniência; salvar a configuração; atalhos de teclado; recuperação da sessão',
        'WAV/XLSX/CSV export with provenance metadata; saved setup; keyboard shortcuts; session recovery'),
    ],
  },
  {
    id: 'batch', label: 'nav.batch', to: '/batch', features: [
      l('Qualquer métrica em vários arquivos; cada coluna mostra o global, N5, N10 ou o máximo; limites de passa/falha',
        'Any metric on many files; each column shows the global value, N5, N10 or the maximum; pass/fail limits'),
      l('Incômodo: SIL (regressão da tese), Zwicker–Fastl, More (2010) e Di et al. (2016); modelos ponderados do próprio usuário',
        'Annoyance: SIL (thesis regression), Zwicker–Fastl, More (2010) and Di et al. (2016); user-defined weighted models'),
      l('Gráficos: barras, dispersão com ajuste, matriz de correlação Pearson/Spearman com p-valor e intervalo de 95 %; ranking',
        'Charts: bars, scatter with fit, Pearson/Spearman correlation matrix with p-values and 95 % interval; ranking'),
      l('XLSX com aba de correlação; plano do que cabe e tempo estimado antes de calcular',
        'XLSX with a correlation sheet; plan of what fits and estimated time before computing'),
      l('Fluxo de processamento em blocos (canvas): filtrar, ponderar, janelar, Vold-Kalman, espectros, cortes de ordem × RPM e métricas em todos os arquivos, com curvas sobrepostas, Δ, Excel e relatório',
        'Block processing flow (canvas): filter, weight, window, Vold-Kalman, spectra, order cuts × RPM and metrics on every file, with overlaid curves, Δ, Excel and report'),
      l('Fim de linha no fluxo: limites por máscara, média ± k·σ ou unidade de referência (golden), por grupo de variantes; veredito por peça, à prova de falhas (canal morto, saturação, RPM fora do padrão); estatística entre peças; rastreabilidade',
        'End of line in the flow: limits by mask, mean ± k·σ or a golden unit, per variant group; a fail-safe verdict per part (dead channel, clipping, RPM unlike the batch); statistics across parts; traceability'),
    ],
  },
  {
    id: 'sa', label: 'nav.sysAnalysis', to: '/system-analysis', features: [
      l('Arquivos UFF/UNV, WAV e CSV; canais de entrada (força) e saída', 'UFF/UNV, WAV and CSV files; input (force) and output channels'),
      l('Estimadores H1, H2 e Hv; média de Welch ou por impacto (detecta cada batida)', 'H1, H2 and Hv estimators; Welch or impact averaging (finds each hit)'),
      l('Bode com coerência, Real/Imag, Nyquist; modos e amortecimento com avisos em linguagem simples; exportação CSV',
        'Bode with coherence, Real/Imag, Nyquist; modes and damping with plain-language warnings; CSV export'),
      l('Análise modal MDOF: diagrama de estabilização pLSCF, sugestão de polos, LSFD, formas modais com MAC e MPC, CMIF com várias referências; exportação UFF 58/55',
        'MDOF modal analysis: pLSCF stabilisation diagram, suggested poles, LSFD, mode shapes with MAC and MPC, CMIF with several references; UFF 58/55 export'),
      l('Ensaio de impacto: martelo itinerante (vários acelerômetros fixos), diagnóstico de batida dupla, saturação e janela de força; medições de exemplo',
        'Impact testing: roving hammer (several fixed accelerometers), double-hit, clipping and force-window diagnostics; example measurements'),
    ],
  },
  {
    id: 'daq', label: 'nav.dataAcq', to: '/data-acquisition', features: [
      l('Dispositivo, taxa, canais e bits; monitor com forma de onda e espectro ao vivo', 'Device, rate, channels and bits; monitor with live waveform and spectrum'),
      l('Medidor de nível em dB SPL ou dB(A): Leq, máximo, pico, aviso de saturação', 'Level meter in dB SPL or dB(A): Leq, max, peak, clipping warning'),
      l('Duração exata, disparo por nível com pré-gravação, parada no silêncio, média de várias gravações',
        'Exact duration, level trigger with pre-roll, stop on silence, averaging of several takes'),
      l('Assistente de calibração (calibrador ou sensibilidade digitada), levada ao Pós-processamento',
        'Calibration wizard (calibrator or typed sensitivity), carried into Post-Processing'),
    ],
  },
  {
    id: 'ap', label: 'nav.audioPrep', to: '/audio-preparation', features: [
      l('Cadeia em seis etapas: fonte → ambiente → HRTF → ruído → fone → nível', 'Chain of six steps: source → environment → HRTF → noise → headphone → level'),
      l('Ambiente: resposta medida (1 canal ou binaural) com T20, T30, EDT, C50, C80, D50, ou sala sintética',
        'Environment: measured response (1 channel or binaural) with T20, T30, EDT, C50, C80, D50, or a synthetic room'),
      l('HRTF por modelo esférico ou arquivo SOFA; fone pela biblioteca SBAF ou CSV próprio; nível em dB SPL',
        'HRTF from a spherical model or a SOFA file; headphone from the SBAF library or your own CSV; level in dB SPL'),
      l('Cenários rápidos (cozinha, sala, carro, avião) e escuta A/B', 'Quick scenes (kitchen, living room, car, aircraft) and A/B listening'),
    ],
  },
  {
    id: 'jury', label: 'nav.jury', to: '/listening-test', features: [
      l('Comparação pareada, escala de incômodo de 0 a 10 (inspirada na ISO/TS 15666) e diferencial semântico, com estímulos do Pós-processamento ou do computador',
        'Paired comparison, 0–10 annoyance scale (modelled on ISO/TS 15666) and semantic differential, with stimuli from Post-Processing or the computer'),
      l('Avaliador em tela cheia: termo de consentimento, checagem do fone, som de referência, treino, ordem sorteada e pausas',
        'Listener full screen: consent form, headphone check, reference sound, practice, randomised order and breaks'),
      l('Escala de Bradley–Terry com intervalo por bootstrap, ζ, u e W de Kendall; XLSX e CSV com metadados, tudo no navegador',
        'Bradley–Terry scale with bootstrap interval, Kendall\'s ζ, u and W; XLSX and CSV with metadata, all in the browser'),
      l('Arquivo de respostas que junta sessões de vários computadores, armazenamento persistente e aviso de nível alto na orelha',
        'Answers file that joins sessions from several computers, persistent storage and a warning of high levels at the ear'),
      l('No Lote: as notas viram coluna, regressão múltipla sobre as métricas (p, IC, VIF, Q² deixa-um-fora) e a equação vira modelo próprio',
        'In Batch: the scores become a column, multiple regression on the metrics (p, CI, VIF, leave-one-out Q²) and the equation becomes a user model'),
    ],
  },
  {
    id: 'docs', label: 'nav.docs', to: '/docs/sobre', features: [
      l('Uma página por módulo, em PT e EN, com teoria, exemplos e referências', 'One page per module, in PT and EN, with theory, examples and references'),
      l('Validação: 90 casos de referência das normas, com tolerâncias, gerados no CI', 'Validation: 90 reference cases from the standards, with tolerances, produced in CI'),
      l('Biblioteca de sons de referência (1 sone, 1 acum, 1 asper, 1 vacil, calibrador...)', 'Library of reference sounds (1 sone, 1 acum, 1 asper, 1 vacil, calibrator...)'),
      l('Versões do app e das bibliotecas; botão de relatar bug', 'App and library versions; bug report button'),
    ],
  },
]

const it = (id: string, area: Area, pt: string, en: string, issue?: number): RoadmapItem => ({ id, area, title: l(pt, en), issue })

export const PHASES: Phase[] = [
  // ── finished ──
  {
    id: 'f0', status: 'done', version: '0.2.0', pr: 10, date: '2026-12',
    title: l('Fase 0 · Correções urgentes', 'Phase 0 · Hotfix'),
    summary: l('Segurança e integridade dos dados.', 'Security and data integrity.'),
    items: [
      it('f0-traversal', 'infra', 'Rota do frontend só serve arquivos de dentro de frontend/dist', 'The frontend route only serves files from frontend/dist'),
      it('f0-trace', 'infra', 'Erros 500 sem traceback no navegador', '500 errors without a traceback in the browser'),
      it('f0-channels', 'pp', 'Processamento preserva todos os canais', 'Processing keeps every channel'),
      it('f0-uncal', 'pp', 'Aviso de arquivo não calibrado', '"Not calibrated" warning'),
    ],
  },
  {
    id: 'f1', status: 'done', version: '0.2.0', pr: 10, date: '2026-12',
    title: l('Fase 1 · Números confiáveis', 'Phase 1 · Trustworthy numbers'),
    summary: l('Resultados que valem em artigo e em aula.', 'Results good enough for papers and lectures.'),
    items: [
      it('f1-octave', 'pp', '1/3 de oitava IEC 61260-1 classe 1', '1/3 octave IEC 61260-1 class 1'),
      it('f1-welch', 'pp', 'Espectro médio (Welch) e PSD; espectrograma calibrado', 'Averaged spectrum (Welch) and PSD; calibrated spectrogram'),
      it('f1-n5', 'pp', 'Loudness com N5, N estacionário e Nmax', 'Loudness with N5, stationary N and Nmax'),
      it('f1-prov', 'infra', 'Versão única, metadados em todo export, dependências travadas, CI', 'One version, metadata in every export, pinned dependencies, CI'),
      it('f1-valid', 'docs', 'Página de Validação com casos das normas', 'Validation page with cases from the standards'),
    ],
  },
  {
    id: 'f2', status: 'done', version: '0.3.0', pr: 16, date: '2026-12',
    title: l('Fase 2 · Interface e fluxo', 'Phase 2 · Interface and workflow'),
    summary: l('Uso diário: calibração, comparação, Lote.', 'Daily use: calibration, comparison, Batch.'),
    items: [
      it('f2-card', 'pp', 'Cartão de resultado', 'Result card'),
      it('f2-cal', 'pp', 'Calibração para todos e por gravação de calibrador', 'Calibration for all files and from a calibrator recording'),
      it('f2-compare', 'pp', 'Comparação de até 8 arquivos com Δ vs A', 'Comparison of up to 8 files with Δ vs A'),
      it('f2-batch', 'batch', 'Lote em página própria, com gráficos e correlação', 'Batch on its own page, with charts and correlation'),
      it('f2-fits', 'infra', 'O que cabe no servidor, dito antes de calcular', 'What fits on the server, said before computing'),
      it('f2-fs', 'pp', 'Flutuação: só a ECMA-418-2 (o modelo interno foi removido)', 'Fluctuation strength: ECMA-418-2 only (the in-house model was removed)'),
    ],
  },
  {
    id: 'f3a', status: 'done', version: '0.4.0', pr: 19, date: '2026-12',
    title: l('Fase 2D + 3A · Formatos e ensino', 'Phase 2D + 3A · Formats and teaching'),
    summary: l('Mais formatos e canais; métricas e sons para aula e verificação.', 'More formats and channels; metrics and sounds for teaching and checking.'),
    items: [
      it('f3a-formats', 'pp', 'FLAC, AIFF e arquivos com vários canais', 'FLAC, AIFF and multichannel files'),
      it('f3a-keys', 'pp', 'Atalhos de teclado', 'Keyboard shortcuts'),
      it('f3a-levels', 'pp', 'Níveis LAF/LAS IEC 61672-1, LN, LCpeak, SEL', 'LAF/LAS levels IEC 61672-1, LN, LCpeak, SEL'),
      it('f3a-mod', 'pp', 'Espectro de modulação por banda crítica', 'Modulation spectrum per critical band'),
      it('f3a-ref', 'docs', 'Biblioteca de sons de referência', 'Library of reference sounds'),
    ],
  },
  // ── open ──
  {
    id: 'f3b', status: 'done', version: '0.5.0', pr: 62, date: '2026-12', milestone: 1,
    title: l('Fase 3B · Métricas de pesquisa', 'Phase 3B · Research metrics'),
    summary: l('Tonalidade de Aures, incômodo More/Di, audibilidade tonal ISO/TS 20065 (sem o critério de nitidez e a incerteza) e ECMA-418-2 binaural.',
      'Aures tonality, More/Di annoyance, tonal audibility ISO/TS 20065 (without the distinctness criterion and the uncertainty) and binaural ECMA-418-2.'),
    items: [
      it('f3b-binaural', 'pp', 'Psicoacústica binaural ECMA-418-2 (L, R e binaural)', 'Binaural psychoacoustics ECMA-418-2 (L, R and binaural)', 20),
      it('f3b-tonal', 'pp', 'Audibilidade tonal ISO/TS 20065', 'Tonal audibility ISO/TS 20065', 21),
      it('f3b-aures', 'pp', 'Tonalidade de Aures', 'Aures tonality', 22),
      it('f3b-annoy', 'batch', 'Annoyance de More e de Di et al.', 'More and Di et al. annoyance', 23),
      it('f3b-sil', 'batch', 'Domínio de validade do SIL', 'Validity domain of the SIL', 24),
    ],
  },
  {
    id: 'f3c', status: 'done', version: '0.6.0', pr: 67, date: '2026-12', milestone: 2,
    title: l('Fase 3C · Teste de júri', 'Phase 3C · Listening test'),
    summary: l('Fecha o ciclo métrica ↔ percepção: o teste de escuta no navegador do laboratório e, depois, um modelo próprio ajustado às respostas.', 'Closes the metric ↔ perception loop: the listening test in the lab browser and, then, an own model fitted to the answers.'),
    items: [
      it('f3c-draft', 'jury', 'Rascunho de fluxo e telas', 'Draft of the workflow and screens', 25),
      it('f3c-app', 'jury', 'Aplicação do teste no navegador', 'Running the test in the browser', 26),
      it('f3c-reg', 'batch', 'Regressão própria métricas × respostas', 'Own regression metrics × answers', 27),
    ],
  },
  {
    id: 'v07', status: 'done', version: '0.7.0', pr: 376, date: '2026-12',
    title: l('Versão 0.7.0 · Análises de engenharia', 'Version 0.7.0 · Engineering analyses'),
    summary: l('Ordens e RPM, análise modal, relatório, projeto salvo e ajustes de uso, vindos da Fase 4. A lista completa, com o que muda nos resultados, está nas notas da versão.',
      'Orders and RPM, modal analysis, report, saved project and everyday tools, brought from Phase 4. The full list, with the results that change, is in the release notes.'),
    items: [
      it('f4-rpm', 'pp', 'Análise de ordens e RPM', 'Order and RPM analysis', 45),
      it('f4-mdof', 'sa', 'FRF MDOF, estabilização, MAC', 'FRF MDOF, stabilisation, MAC', 50),
      it('f4-pdf', 'pp', 'Relatório PDF/HTML', 'PDF/HTML report', 52),
      it('f4-project', 'pp', 'Projeto salvo (.pysqa)', 'Saved project (.pysqa)', 53),
      it('f4-cursor', 'pp', 'Cursor tempo-frequência', 'Time-frequency cursor', 55),
      it('f4-theme', 'pp', 'Tema claro', 'Light theme', 56),
      it('f4-undo', 'pp', 'Desfazer/refazer processamento', 'Undo/redo processing', 57),
    ],
  },
  {
    id: 'edu', status: 'next', milestone: 7,
    title: l('Plataforma intuitiva e educacional', 'An intuitive and educational platform'),
    summary: l('Épico #109: fácil para estudantes e para quem não conhece qualidade sonora, sem perder a parte técnica. Primeiro o glossário.',
      'Epic #109: easy for students and for people new to sound quality, without losing the technical depth. The glossary comes first.'),
    items: [
      it('edu-glossary', 'docs', 'Glossário na Documentação', 'Glossary in the Documentation', 110),
      it('edu-terms', 'docs', 'Terminologia em português (agudeza, flutuação rápida e lenta)', 'Portuguese terminology (sharpness, roughness, fluctuation strength)', 111),
      it('edu-onboarding', 'docs', 'Onboarding em cartões na primeira vez de cada ferramenta', 'Onboarding cards the first time a tool is used', 112),
      it('edu-explain', 'pp', 'Explicação de cada métrica ao lado do resultado', 'What each metric means, beside the result', 113),
      it('edu-labels', 'docs', 'Botões e textos mais intuitivos', 'Clearer buttons and texts', 114),
      it('edu-modes', 'pp', 'Modo Simplificado e Avançado', 'Simple and Advanced modes', 115),
      it('edu-samples', 'pp', 'Arquivos de exemplo para experimentar', 'Example files to try', 116),
      it('edu-errors', 'docs', 'Erros e telas vazias que dizem o que fazer', 'Errors and empty screens that say what to do', 117),
      it('edu-paths', 'docs', 'Trilhas de aprendizado para estudantes', 'Learning paths for students', 118),
      it('edu-frf-uff', 'sa', 'Medições de exemplo em UFF na Análise de Sistemas', 'Example measurements as UFF in System Analysis', 170),
      it('edu-frf', 'sa', 'Medições de exemplo e trilha da Análise de Sistemas', 'Example measurements and a learning path for System Analysis', 137),
    ],
  },
  {
    id: 'nvh', status: 'next', milestone: 8,
    title: l('Revisão NVH · Uso em engenharia de produto', 'NVH review · Use in product engineering'),
    summary: l('Achados de engenheiros de NVH que usaram o site como no dia a dia (dez/2026), também no fluxo de processamento do Lote: primeiro os erros, depois o que falta para run-ups, fim de linha e medições de vibração.',
      'Findings of NVH engineers who used the site as in daily work (Dec 2026), also on the Batch processing flow: the bugs first, then what run-ups, end-of-line checks and vibration measurements need.'),
    items: [
      it('nvh-levels', 'pp', 'Relatório: mesmo Lmin e LN nas duas tabelas', 'Report: the same Lmin and LN in both tables', 141),
      it('nvh-modes', 'sa', 'Picos de ruído não aparecem como modos', 'Noise peaks are not listed as modes', 142),
      it('nvh-csvfs', 'sa', 'Taxa de amostragem certa com tempos arredondados', 'Right sample rate from rounded time columns', 143),
      it('nvh-tacho', 'pp', 'Ordens: sugerir o tacômetro e ajustar a ordem máxima', 'Orders: suggest the tachometer and fit the maximum order', 144),
      it('nvh-tnr', 'pp', 'TNR/PR: maior tom e linha do critério', 'TNR/PR: largest tone and the criterion line', 145),
      it('nvh-calall', 'pp', 'Calibrar todos os arquivos num passo', 'Calibrate every file in one step', 146),
      it('nvh-chcal', 'pp', 'Calibração por canal e outras grandezas (m/s², N)', 'Calibration per channel and other quantities (m/s², N)', 147),
      it('nvh-daq', 'daq', 'Gravar mais de um canal', 'Record more than one channel', 148),
      it('nvh-daq-test', 'daq', 'Testar a gravação multicanal numa interface real', 'Test multichannel recording on a real interface', 161),
      it('nvh-import', 'daq', 'Importar medições do BK Connect e do Testlab', 'Import measurements from BK Connect and Testlab', 158),
      it('nvh-bridge', 'daq', 'Ponte local para placas de aquisição (NI, LAN-XI)', 'Local bridge for acquisition hardware (NI, LAN-XI)', 159),
      it('nvh-golden', 'batch', 'Limites relativos à unidade de referência e máscaras', 'Limits relative to a golden unit, and masks', 149),
      it('nvh-speed', 'infra', 'Loudness ISO 532-1 mais rápida', 'Faster ISO 532-1 loudness', 150),
      it('nvh-campbell', 'pp', 'Linhas de ordem, cascata e cortes em dB(A)', 'Order lines, waterfall and dB(A) cuts', 151),
      it('nvh-controls', 'pp', 'Ajustes visíveis, 1/1 oitava e barra do total', 'Visible settings, 1/1 octave and an overall bar', 152),
      it('nvh-cmap', 'pp', 'Mapas de cor magma, inferno e plasma', 'Magma, inferno and plasma colour maps', 153),
      it('nvh-texts', 'pp', 'Títulos em português e menos casas decimais', 'Portuguese chart titles and fewer decimals', 154),
      it('nvh-gap', 'pp', 'Faixa branca nos mapas de RPM', 'White band in the RPM maps', 155),
      it('nvh-flow-units', 'batch', 'Fluxo do Lote: unidade e calibração certas em cada arquivo', 'Batch flow: the right unit and calibration for each file', 180),
      it('nvh-flow-long', 'batch', 'Fluxo do Lote: calcular no primeiro trecho que cabe', 'Batch flow: compute on the first stretch that fits', 183),
      it('nvh-flow-rpm', 'batch', 'Fluxo do Lote: métrica × RPM', 'Batch flow: metric × RPM', 186),
      it('nvh-flow-map', 'batch', 'Fluxo do Lote: mapa de ordens e Campbell por arquivo', 'Batch flow: order map and Campbell per file', 187),
      it('nvh-flow-stats', 'batch', 'Fluxo do Lote: média, desvio e envoltória do lote', 'Batch flow: mean, deviation and envelope of the batch', 188),
      it('nvh-flow-target', 'batch', 'Fluxo do Lote: curva-alvo com aprovado e reprovado', 'Batch flow: target curve with pass and fail', 189),
      // Batch processing flow (#174): the stages and what end-of-line checks gained
      it('flow-chain', 'batch', 'Fluxo do Lote: cadeia em série e curvas comparativas', 'Batch flow: a serial chain and overlaid curves', 175),
      it('flow-branches', 'batch', 'Fluxo do Lote: canvas com ramos, salvar e abrir o fluxo', 'Batch flow: canvas with branches, save and open the flow', 176),
      it('flow-heavy', 'batch', 'Fluxo do Lote: Vold-Kalman, cache e exportação Excel/CSV/relatório', 'Batch flow: Vold-Kalman, cache and Excel/CSV/report export', 177),
      it('flow-tacho', 'batch', 'Fluxo do Lote: checagem do tacômetro e da faixa de RPM', 'Batch flow: tachometer and RPM range checks', 182),
      it('flow-deltaref', 'batch', 'Fluxo do Lote: escolher o arquivo de referência do Δ', 'Batch flow: choose the reference file of Δ', 190),
      it('flow-verdict', 'batch', 'Fluxo do Lote: veredito por peça e limites sobre valores únicos', 'Batch flow: a verdict per part and limits on single values', 200),
      it('flow-ksigma', 'batch', 'Fluxo do Lote: referência congelada e limite média ± k·σ', 'Batch flow: frozen reference and mean ± k·σ limit', 201),
      it('flow-trace', 'batch', 'Fluxo do Lote: rastreabilidade (parâmetros, SHA-256, fluxo no Excel e no relatório)', 'Batch flow: traceability (parameters, SHA-256, the flow in Excel and the report)', 216),
      it('flow-plaus', 'batch', 'Fluxo do Lote: canal morto, saturação e RPM fora do padrão do lote', 'Batch flow: dead channel, clipping and RPM unlike the batch', 221),
      it('flow-stats', 'batch', 'Fluxo do Lote: estatística entre peças (mediana, percentis, mínimo de peças)', 'Batch flow: statistics across parts (median, percentiles, minimum of parts)', 223),
      it('flow-variants', 'batch', 'Fluxo do Lote: limites por grupo de variantes e golden por grupo', 'Batch flow: limits per variant group and a golden per group', 226),
      it('flow-kofn', 'batch', 'Fluxo do Lote: regra k de n pontos e suavização no limite de curva', 'Batch flow: k-of-n points rule and smoothing on curve limits', 228),
      it('flow-cancel', 'batch', 'Fluxo do Lote: cancelar para o cálculo no servidor', 'Batch flow: cancelling stops the server calculation', 184),
      it('flow-psd', 'batch', 'Fluxo do Lote: espectro em PSD, médias e resolução completa na exportação', 'Batch flow: PSD spectrum, averages and full resolution in the export', 191),
      it('flow-vkbw', 'batch', 'Fluxo do Lote: banda do Vold-Kalman proporcional à frequência', 'Batch flow: Vold-Kalman bandwidth proportional to frequency', 192),
      it('flow-canvas', 'batch', 'Canvas do fluxo: desfazer, duplicar ramo e modelos', 'Flow canvas: undo, duplicate a branch and templates', 193),
      it('flow-uff', 'batch', 'Fluxo do Lote: exportar curvas em UFF 58', 'Batch flow: export curves as UFF 58', 194),
      it('flow-api', 'batch', 'Fluxo do Lote: veredito pela API (automação de linha)', 'Batch flow: verdict through the API (line automation)', 202),
      it('flow-nvh', 'batch', 'Fluxo do Lote: impulsos, waterfall, ordem integrada e recorte por RPM', 'Batch flow: impulses, waterfall, integrated order and RPM gating', 209),
      it('flow-multich', 'batch', 'Fluxo do Lote: vários canais por arquivo (soma, transmissibilidade)', 'Batch flow: several channels per file (sum, transmissibility)', 210),
      it('flow-cpk', 'batch', 'Fluxo do Lote: Cpk e estatística salva como máscara', 'Batch flow: Cpk and statistics saved as a mask', 225),
    ],
  },
  {
    id: 'rev', status: 'next', milestone: 8,
    title: l('Revisões independentes · Uso real de cada página', 'Independent reviews · Real use of each page'),
    summary: l('Avaliações feitas por especialistas sem histórico do projeto (dez/2026), página a página: o que o usuário ganhou e o que ainda vem. As correções internas ficam nas issues e no histórico de versões.',
      'Reviews by specialists with no history of the project (Dec 2026), page by page: what the user gained and what is still to come. Internal fixes stay in the issues and the changelog.'),
    items: [
      // Post-Processing, independent review (Dec 2026): what the user gains (the bug fixes stay in the issues and the changelog)
      it('pp-export-head', 'pp', 'Exportação e relatório com o valor do cartão (N5), aba de estatísticas e histórico de processamento', 'Export and report with the card\'s value (N5), a statistics sheet and the processing history', 280),
      it('pp-section-stats', 'pp', 'Estatísticas do sinal seguem o trecho', 'Signal statistics follow the section', 282),
      it('pp-signal-warn', 'pp', 'Avisos de DC, saturação e dupla ponderação no cartão de resultado', 'DC, clipping and double-weighting warnings on the result card', 284),
      it('pp-envelope-cal', 'pp', 'Envelope em pascais e dB SPL num arquivo calibrado', 'Envelope in pascals and dB SPL for a calibrated file', 291),
      // Listening test, independent review (Dec 2026): what the researcher gains
      it('jury-answers', 'jury', 'Teste de júri: salvar e abrir as respostas, juntando computadores', 'Listening test: save and open the answers, joining computers', 303),
      it('jury-level', 'jury', 'Teste de júri: aviso e confirmação de nível alto na orelha', 'Listening test: warning and confirmation of high levels at the ear', 301),
      it('jury-exclude', 'jury', 'Teste de júri: exclusões de avaliadores guardadas e levadas ao Lote', 'Listening test: listener exclusions saved and carried to Batch', 305),
      it('jury-bt-reg', 'jury', 'Teste de júri: escala de Bradley–Terry também quando um som vence todas', 'Listening test: Bradley–Terry scale also when a sound wins every comparison', 299),
      it('jury-pin', 'jury', 'Teste de júri: código do pesquisador antes de sair da tela do avaliador', 'Listening test: researcher code before leaving the listener\'s screen', 333),
      it('jury-phone', 'jury', 'Teste de júri: Resultados e diferencial semântico no celular', 'Listening test: Results and semantic differential on a phone', 328),
      it('jury-familiar', 'jury', 'Teste de júri: ouvir todos os sons antes de começar (familiarização)', 'Listening test: hear every sound before starting (familiarisation)', 329),
      it('jury-ramps', 'jury', 'Teste de júri: rampas sem clique e tons de checagem no nível dos estímulos', 'Listening test: click-free ramps and check tones at the stimuli\'s level', 330),
      it('jury-signif', 'jury', 'Teste de júri: significância de u, W e da preferência pelo primeiro som', 'Listening test: significance of u, W and of the first-sound preference', 331),
      it('pp-tabs', 'pp', 'Pós-processamento: abas Visualizar, Métricas e Processar, com as métricas por grupo acima do gráfico', 'Post-Processing: View, Metrics and Process tabs, with the metrics by group above the chart', 336),
      it('pp-process', 'pp', 'Pós-processamento: filtros e janelas na própria página, e a cadeia aplicada na lista de arquivos', 'Post-Processing: filters and windows in the page itself, and the applied chain in the file list', 337),
      it('pp-phone', 'pp', 'Pós-processamento: troca de arquivo mais rápida no celular', 'Post-Processing: quicker file switching on a phone', 338),
      it('pp-phone-charts', 'pp', 'Pós-processamento: gráficos maiores no celular, que rolam com a página e mostram os valores num toque', 'Post-Processing: larger charts on a phone, which scroll with the page and show the values on a tap', 341),
      it('pp-labels', 'pp', 'Pós-processamento: rótulo dBFS(A) no 1/3 de oitava e aviso de saturação analógica', 'Post-Processing: dBFS(A) label in the 1/3 octave and an analogue clipping warning', 297),
      it('pp-dbfs', 'pp', 'Pós-processamento: níveis em dBFS nos arquivos sem calibração', 'Post-Processing: levels in dBFS for files without a calibration', 345),
      it('pp-landscape', 'pp', 'Pós-processamento: uso com o celular deitado e comparação A / B / Δ sempre visível', 'Post-Processing: a phone on its side, and the A / B / Δ comparison always in sight', 347),
      it('aural-room-hrtf', 'ap', 'Preparação de áudios: reverberação fiel à sala com HRTF medida (SOFA) e respostas de sala medidas', 'Audio Preparation: reverberation true to the room with a measured HRTF (SOFA) and measured room responses', 349),
      it('aural-chain-room', 'ap', 'Preparação de áudios: a cadeia salva traz de volta a sala que você ouviu', 'Audio Preparation: a saved chain brings back the room you heard', 351),
      it('aural-names', 'ap', 'Preparação de áudios: o nome do arquivo criado diz o que foi ajustado', 'Audio Preparation: the name of the created file says what was set', 356),
      it('aural-hrtf-off', 'ap', 'Preparação de áudios: aplicar só a sala, o ruído ou o nível, sem posicionar o som em torno da cabeça', 'Audio Preparation: apply only the room, the noise or the level, without placing the sound around the head', 357),
      it('aural-ears', 'ap', 'Preparação de áudios: nível-alvo certo na orelha com o fone compensado, e o nível de cada orelha no resultado', 'Audio Preparation: the target level right at the ear with a compensated headphone, and the level of each ear in the result', 363),
      it('pp-fade', 'pp', 'Pós-processamento: rampas de entrada e saída, para o som não estalar', 'Post-Processing: fade-in and fade-out ramps, so a sound does not click', 372),
      it('aural-diffuse', 'ap', 'Preparação de áudios: a reverberação ganha a coloração da cabeça e da orelha com HRTF medida', 'Audio Preparation: the reverberation gets the colouring of head and ear with a measured HRTF', 367),
      it('aural-room-balance', 'ap', 'Preparação de áudios: salas sem puxar o som para um lado e com todos os agudos', 'Audio Preparation: rooms that do not pull the sound to one side and keep all the treble', 361),
      it('pp-ecma-phon', 'pp', 'Pós-processamento: a loudness ECMA-418-2 em palavras usa a própria escala', 'Post-Processing: ECMA-418-2 loudness in words uses its own scale', 293),
      // System Analysis: modal analysis in use (Dec 2026 reviews)
      it('sa-roving', 'sa', 'Análise modal: martelo itinerante (1 resposta × N referências)', 'Modal analysis: roving hammer (1 response × N references)', 239),
      it('sa-roving-multi', 'sa', 'Martelo itinerante com vários acelerômetros fixos e um arquivo por ponto', 'Roving hammer with several fixed accelerometers and one file per point', 266),
      it('sa-hitcheck', 'sa', 'Diagnóstico do ensaio: batida dupla, golpe dentro do bloco e saturação', 'Test diagnostics: double hit, hit inside the block and clipping', 240),
      it('sa-autoband', 'sa', 'MDOF: banda e ordem automáticas a partir do indicador de modos', 'MDOF: automatic band and order from the mode indicator', 252),
      it('sa-modewarn', 'sa', 'MDOF: aviso no próprio modo quando o modelo está incompleto ou a forma é suspeita', 'MDOF: a warning on the mode itself when the model is incomplete or the shape doubtful', 254),
      it('sa-cmif', 'sa', 'Análise modal: CMIF e aviso de modos perdidos com várias referências', 'Modal analysis: CMIF and missed-mode warning with several references', 263),
    ],
  },
  {
    id: 'accounts', status: 'next', milestone: 9,
    title: l('Contas de usuário', 'User accounts'),
    summary: l('Épico #377: login opcional com Google ou Microsoft. As análises continuam abertas a todos e o áudio não é guardado na conta.',
      'Epic #377: optional sign-in with Google or Microsoft. The analyses stay open to everyone and audio is not kept in the account.'),
    items: [
      it('acc-db', 'infra', 'Banco de dados e migrações', 'Database and migrations', 378),
      it('acc-privacy', 'docs', 'Política de privacidade', 'Privacy policy', 379),
      it('acc-login-api', 'infra', 'Login com Google e Microsoft (servidor)', 'Sign-in with Google and Microsoft (server)', 380),
      it('acc-login-ui', 'infra', 'Tela de login e página da conta', 'Sign-in screen and account page', 381),
      it('acc-tools-api', 'infra', 'Ferramentas avançadas com conta (servidor)', 'Advanced tools with an account (server)', 382),
      it('acc-tools-ui', 'infra', 'Aviso nas ferramentas com conta e textos do site', 'Notice on the tools that need an account, and site texts', 383),
      it('acc-saved', 'batch', 'Modelos, fluxos e preferências salvos na conta', 'Models, flows and preferences saved in the account', 384),
      it('acc-domain', 'infra', 'Domínio próprio para o site', 'Own domain for the site', 385),
      it('acc-usage', 'infra', 'Estatísticas de uso (mais tarde)', 'Usage statistics (later)', 386),
      it('acc-sensors', 'pp', 'Sensores salvos na conta, para escolher na calibração', 'Sensors saved in the account, to pick when calibrating', 401),
      it('acc-targets', 'batch', 'Metas por produto: limites e máscaras do Lote na conta ou em arquivo', 'Targets per product: Batch limits and masks in the account or in a file', 402),
      it('acc-batch', 'batch', 'Lote inteiro com conta gratuita (exemplos continuam abertos)', 'Whole Batch with a free account (examples stay open)', 403),
      it('acc-jury', 'docs', 'Teste de júri: criar um teste com conta gratuita', 'Listening test: creating a test with a free account', 404),
    ],
  },
  {
    id: 'ipm', status: 'planned', milestone: 3,
    title: l('IPM · Alinhamento com a tese', 'IPM · Alignment with the thesis'),
    summary: l('Depende do código original, dos áudios e das respostas do autor.', 'Depends on the original code, the audio files and the author\'s answers.'),
    items: [
      it('ipm-tests', 'pp', 'Tabelas da tese como testes de aceitação', 'Thesis tables as acceptance tests', 28),
      it('ipm-global', 'batch', 'Valor global e fórmula do SIL', 'Global value and SIL formula', 29),
      it('ipm-stats', 'batch', 'Validação estatística dos modelos de incômodo', 'Statistical validation of the annoyance models', 30),
    ],
  },
  {
    id: 'ap67', status: 'planned', milestone: 4,
    title: l('Preparação de áudios · Fases 6–7', 'Audio Preparation · Phases 6–7'),
    summary: l('O que falta do plano do módulo.', 'What is left of the module plan.'),
    items: [
      it('ap-chain', 'ap', 'Salvar a cadeia e enviar ao Pós-processamento', 'Save the chain and send it to Post-Processing', 31),
      it('ap-ear', 'ap', 'Correção do fone por orelha', 'Headphone correction per ear', 32),
      it('ap-move', 'ap', 'Fonte em movimento, ambisonics, absorção do ar', 'Moving source, ambisonics, air absorption', 33),
      it('ap-bases', 'ap', 'Respostas de sala medidas embutidas', 'Built-in measured room responses', 34),
    ],
  },
  {
    id: 'q', status: 'continuous', milestone: 5,
    title: l('Contínuo · Validação e manutenção', 'Continuous · Validation and maintenance'),
    summary: l('Sem data: entra entre as fases.', 'No date: done between phases.'),
    items: [
      it('q-link', 'docs', 'Link do PySQA desktop no README', 'PySQA desktop link in the README', 7),
      it('q-tnr', 'pp', 'Validar TNR e PR (ECMA-74)', 'Validate TNR and PR (ECMA-74)', 35),
      it('q-sii', 'pp', 'Validar o SII (ANSI S3.5)', 'Validate the SII (ANSI S3.5)', 36),
      it('q-cost', 'infra', 'Medir memória e tempo das métricas novas no Render', 'Measure memory and time of the new metrics on Render', 37),
      it('q-lcpeak', 'pp', 'LCpeak com filtro C causal', 'LCpeak with a causal C filter', 38),
      it('q-vite', 'infra', 'Atualizar Vite e Plotly', 'Update Vite and Plotly', 39),
      it('q-cors', 'infra', 'CORS restrito e rate-limit do feedback', 'Restricted CORS and feedback rate limit', 40),
      it('q-f32', 'infra', 'Áudio em float32 na memória', 'Audio as float32 in memory', 41),
      it('q-demo', 'docs', 'Dados de demonstração fora do bundle', 'Demo data out of the bundle', 42),
      it('q-docs', 'docs', 'Documentação PT/EN de fonte única', 'PT/EN documentation from one source', 43),
      it('q-pytest', 'infra', 'Testes em pytest', 'Tests in pytest', 44),
      it('q-home', 'docs', 'Página inicial e cabeçalho comum a todas as páginas', 'Home page and a header shared by every page', 65),
    ],
  },
  {
    id: 'f4', status: 'later', milestone: 6,
    title: l('Fase 4 · Depois da vitrine', 'Phase 4 · Beyond the showcase'),
    summary: l('Quando o site deixar de ser só vitrine.', 'When the site is more than a showcase.'),
    items: [
      it('f4-stream', 'infra', 'ECMA-418-2 em blocos (arquivos longos)', 'ECMA-418-2 in blocks (long files)', 46),
      it('f4-docker', 'infra', 'Modo local (Docker / pip)', 'Local mode (Docker / pip)', 47),
      it('f4-jobs', 'infra', 'Fila de jobs com workers', 'Job queue with workers', 48),
      it('f4-registry', 'infra', 'Registro único de métricas', 'Single metric registry', 49),
      it('f4-api', 'infra', 'API pública e cliente Python', 'Public API and Python client', 51),
      it('f4-formats', 'pp', 'UFF 58, .mat/HDF5, TDMS', 'UFF 58, .mat/HDF5, TDMS', 54),
      it('f4-ideas', 'pp', 'Ideias para avaliar (golden sample, pasta observada, link)', 'Ideas to weigh (golden sample, watched folder, link)', 58),
      it('f4-md-close', 'sa', 'Modal: modos próximos e repetidos (ordem automática, polos sobrepostos)', 'Modal: close and repeated modes (automatic order, overlapping poles)', 271),
      it('f4-md-alarms', 'sa', 'Modal: menos falsos alarmes (CMIF, ponta macia)', 'Modal: fewer false alarms (CMIF, soft tip)', 272),
      it('f4-md-speed', 'sa', 'Modal: desempenho de matrizes grandes e cancelamento', 'Modal: large matrices speed and cancelling', 273),
      it('f4-md-scale', 'sa', 'Modal: escala modal, geometria e animação das formas', 'Modal: modal scaling, geometry and shape animation', 274),
    ],
  },
]
