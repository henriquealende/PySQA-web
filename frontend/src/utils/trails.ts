/**
 * Learning paths for students (#118, epic #109): a guided analysis from start to end, step by step, on the reference and
 * example sounds the site already has. Pure data and decisions (tested by `dev-tests/test_trails.js`); the panel is
 * `components/TrailPanel.tsx`, the actions are run by `api/trailActions.ts`, the progress is kept by `store/useTrails.ts`.
 *
 * A step says what to do (title, text), how the site knows it was done (`check`, read from the store), what
 * "Do it for me" does (`action`) and, optionally, questions with the explained answer. Texts are PT and EN here, like
 * the glossary; the panel's own words are `trail.*` in `locales/*\/trails.ts`.
 */

export type TrailId = 'first' | 'senses' | 'compare' | 'frf'
export interface Txt { pt: string; en: string }

/** A sound of the site: a reference sound (`/api/reference-sounds`) or a scale / scene of the example bank (`/api/example-sounds`). */
export type SoundRef = { source: 'ref'; id: string } | { source: 'scale'; id: string } | { source: 'scene'; id: string }

export type Check =
  | { kind: 'files'; sound: SoundRef }                                 // the file(s) of this sound are open
  | { kind: 'calibrated'; sound: SoundRef }                            // ... and calibrated
  | { kind: 'view'; view: string }                                     // this analysis view is on screen (no metric)
  | { kind: 'metric'; metric: string; sound?: SoundRef }               // this metric is on screen (on a file of the sound)
  | { kind: 'compare'; sound: SoundRef; min: number }                  // files of the sound open and at least `min` compared
  | { kind: 'delta' }                                                  // "Δ vs A" on, with files compared
  | { kind: 'batch'; metrics: string[]; minRows: number; annoyance?: string }   // a Batch run with these metrics (and model ticked)
  | { kind: 'frf'; example: FrfExampleRef; outputs: number; view?: FrfView; estimator?: 'H1' | 'H2'; averaging?: 'welch' | 'impact'; fitModes?: number }
                                                                       // System Analysis (#137): force -> at least `outputs` accelerations of the
                                                                       // example, a result on screen (computed with that estimator / averaging),
                                                                       // that chart, and an MDOF fit with at least `fitModes` modes
  | { kind: 'manual' }                                                 // the student says it is done
  | { kind: 'none' }                                                   // nothing to do: only the questions

export type Action =
  | { kind: 'open'; sound: SoundRef; calibrate: boolean; view?: string; metric?: string }
  | { kind: 'calibrateFromCalibrator'; target: SoundRef }
  | { kind: 'view'; view: string }
  | { kind: 'metric'; metric: string }
  | { kind: 'delta' }
  | { kind: 'batch'; metrics: string[]; annoyance?: string; sound?: SoundRef }   // `sound`: tick only its files on the Batch page
  | { kind: 'goto'; path: string }
  | { kind: 'frf'; example: FrfExampleRef; responses: 'driving' | 'all'; view: FrfView; estimator?: 'H1' | 'H2' }   // open the example measurement

export interface Quiz { q: Txt; options: Txt[]; answer: number; why: Txt }

export interface TrailStep {
  id: string
  title: Txt
  body: Txt
  check: Check
  action?: Action
  quiz?: Quiz[]
  glossary?: string        // id of a glossary entry (Documentation > Glossary)
}

export interface Trail { id: TrailId; minutes: number; title: Txt; about: Txt; steps: TrailStep[] }

/** Example measurements of System Analysis (`backend/utils/example_frf.py`, #137) and the charts of that page. */
export type FrfExampleRef = 'shaker' | 'shaker_noisy' | 'hammer'
export type FrfView = 'bode' | 'complex' | 'nyquist' | 'modes' | 'mdof'
export const frfExampleFileName = (id: string): string => `pysqa_frf_${id}.csv`

/** Calibration of every sound the site generates: full scale = 10 Pa, so 100 mV/Pa at 1 V (`backend/utils/reference_sounds.py`). */
export const SITE_SENSITIVITY_MV_PA = 100
export const SITE_FS_VOLTAGE = 1
/** The reference calibrator sound: 1 kHz at 94 dB SPL (1 Pa). */
export const CALIBRATOR = { levelDb: 94, freqHz: 1000 }

const LEVELS = ['low', 'mid', 'high'] as const

/** The file names a sound is uploaded with (the same as the Documentation's buttons), in order: low, mid, high for a scale. */
export function soundFiles(s: SoundRef): { id: string; url: string; name: string }[] {
  if (s.source === 'ref') return [{ id: s.id, url: `/api/reference-sounds/${encodeURIComponent(s.id)}.wav`, name: `pysqa_ref_${s.id}.wav` }]
  if (s.source === 'scene') return [{ id: s.id, url: `/api/example-sounds/${encodeURIComponent(s.id)}.wav`, name: `pysqa_ex_${s.id}.wav` }]
  return LEVELS.map((lv) => {
    const id = `${s.id}_${lv}`
    return { id, url: `/api/example-sounds/${encodeURIComponent(id)}.wav`, name: `pysqa_ex_${id}.wav` }
  })
}

const SENSES: Txt[] = [
  { pt: 'Agudeza', en: 'Sharpness' },
  { pt: 'Flutuação rápida', en: 'Roughness' },
  { pt: 'Flutuação lenta', en: 'Fluctuation strength' },
  { pt: 'Tonalidade', en: 'Tonality' },
]
const PINK: SoundRef = { source: 'ref', id: 'pink' }
const scale = (id: string): SoundRef => ({ source: 'scale', id })

export const TRAILS: Trail[] = [
  {
    id: 'first', minutes: 10,
    title: { pt: 'Primeira análise', en: 'First analysis' },
    about: {
      pt: 'Do arquivo ao número: abrir um ruído, calibrar com um calibrador, ler o espectro, o nível com ponderação A e a loudness.',
      en: 'From the file to the number: open a noise, calibrate it with a calibrator, read the spectrum, the A-weighted level and the loudness.',
    },
    steps: [
      {
        id: 'open', glossary: 'espectro',
        title: { pt: 'Abra um ruído rosa', en: 'Open a pink noise' },
        body: {
          pt: 'O ruído rosa tem a mesma energia em cada oitava. Ele chega sem calibração: o site ainda não sabe quantos pascals vale o fundo de escala do arquivo.',
          en: 'Pink noise has the same energy in every octave. It arrives uncalibrated: the site does not know yet how many pascals the full scale of the file is.',
        },
        check: { kind: 'files', sound: PINK },
        action: { kind: 'open', sound: PINK, calibrate: false, view: 'normal', metric: 'none' },
      },
      {
        id: 'calibrate', glossary: 'calibracao',
        title: { pt: 'Calibre com um calibrador', en: 'Calibrate with a calibrator' },
        body: {
          pt: 'Um calibrador acústico gera 94 dB SPL (1 Pa) em 1 kHz. Em Calibração do microfone, envie a gravação dele, meça e aplique ao ruído rosa. “Fazer por mim” usa o calibrador da biblioteca.',
          en: 'An acoustic calibrator produces 94 dB SPL (1 Pa) at 1 kHz. In Microphone calibration, upload its recording, measure and apply it to the pink noise. “Do it for me” uses the library calibrator.',
        },
        check: { kind: 'calibrated', sound: PINK },
        action: { kind: 'calibrateFromCalibrator', target: PINK },
        quiz: [{
          q: { pt: 'A medição deu cerca de 100 mV/Pa com 1 V de fundo de escala. Que pressão vale o fundo de escala do arquivo?', en: 'The measurement gave about 100 mV/Pa with a 1 V full scale. What pressure is the full scale of the file?' },
          options: [{ pt: '1 Pa', en: '1 Pa' }, { pt: '10 Pa', en: '10 Pa' }, { pt: '100 Pa', en: '100 Pa' }],
          answer: 1,
          why: {
            pt: '1 V ÷ 0,1 V/Pa = 10 Pa: um seno no fundo de escala teria 114 dB SPL. Sem calibração, o site tomaria o fundo de escala como 1 Pa.',
            en: '1 V ÷ 0.1 V/Pa = 10 Pa: a full-scale sine would be 114 dB SPL. Without calibration the site would take the full scale as 1 Pa.',
          },
        }],
      },
      {
        id: 'octave', glossary: 'oitava',
        title: { pt: 'Veja o espectro e as oitavas', en: 'Look at the spectrum and the octaves' },
        body: {
          pt: 'Em Tempo–Frequência, o espectro do ruído rosa cai 3 dB por oitava. Agora abra Bandas de oitava e compare as barras.',
          en: 'In Time–Frequency the spectrum of pink noise falls 3 dB per octave. Now open Octave bands and compare the bars.',
        },
        check: { kind: 'view', view: 'octave' },
        action: { kind: 'view', view: 'octave' },
        quiz: [{
          q: { pt: 'Por que as bandas de oitava do ruído rosa ficam quase do mesmo tamanho?', en: 'Why are the octave bands of pink noise almost the same height?' },
          options: [
            { pt: 'Cada oitava dobra de largura enquanto o espectro cai 3 dB: a energia por banda fica igual', en: 'Each octave doubles in width while the spectrum falls 3 dB: the energy per band stays the same' },
            { pt: 'O ruído rosa só tem graves', en: 'Pink noise has only low frequencies' },
            { pt: 'O gráfico de oitavas sempre achata o espectro', en: 'The octave chart always flattens the spectrum' },
          ],
          answer: 0,
          why: {
            pt: 'Densidade espectral ∝ 1/f e largura de banda ∝ f: o produto é constante. Com ruído branco, as bandas subiriam 3 dB por oitava.',
            en: 'Spectral density ∝ 1/f and bandwidth ∝ f: the product is constant. With white noise the bands would rise 3 dB per octave.',
          },
        }],
      },
      {
        id: 'laf', glossary: 'percentil',
        title: { pt: 'Meça o nível com ponderação A', en: 'Measure the A-weighted level' },
        body: {
          pt: 'LAF é o que um medidor de nível sonoro mostra com ponderação A e resposta Fast (125 ms). O resultado traz LAeq e os níveis estatísticos L5…L95.',
          en: 'LAF is what a sound level meter shows with A weighting and Fast response (125 ms). The result gives LAeq and the statistical levels L5…L95.',
        },
        check: { kind: 'metric', metric: 'level_laf', sound: PINK },
        action: { kind: 'metric', metric: 'level_laf' },
        quiz: [{
          q: { pt: 'O que é o L90?', en: 'What is L90?' },
          options: [
            { pt: 'O nível ultrapassado em 90 % do tempo: o “fundo” do som', en: 'The level exceeded 90 % of the time: the “floor” of the sound' },
            { pt: 'O nível máximo de 90 % do arquivo', en: 'The maximum level of 90 % of the file' },
            { pt: 'A média do nível em 90 % do tempo', en: 'The mean level over 90 % of the time' },
          ],
          answer: 0,
          why: {
            pt: 'LN é o nível ultrapassado em N % do tempo. L10 descreve os picos frequentes; L90, o ruído de fundo. Num ruído estável, os dois ficam próximos.',
            en: 'LN is the level exceeded N % of the time. L10 describes the frequent peaks, L90 the background. For a steady noise the two are close.',
          },
        }],
      },
      {
        id: 'loudness', glossary: 'loudness',
        title: { pt: 'Calcule a loudness', en: 'Compute the loudness' },
        body: {
          pt: 'A loudness (ISO 532-1) estima a sensação de intensidade em sone: soma a excitação de todas as bandas críticas, com o mascaramento entre elas.',
          en: 'Loudness (ISO 532-1) estimates the sensation of intensity in sone: it adds up the excitation of every critical band, with the masking between them.',
        },
        check: { kind: 'metric', metric: 'loudness_zwk', sound: PINK },
        action: { kind: 'metric', metric: 'loudness_zwk' },
        quiz: [{
          q: { pt: 'Com 10 dB a mais no mesmo ruído, a loudness…', en: 'With 10 dB more of the same noise, the loudness…' },
          options: [{ pt: 'Cresce uns 10 %', en: 'Grows about 10 %' }, { pt: 'Quase dobra', en: 'Nearly doubles' }, { pt: 'Não muda', en: 'Does not change' }],
          answer: 1,
          why: {
            pt: 'Acima de uns 40 phon, cada 10 phon a mais dobram a loudness. O dB é uma escala física; o sone, uma escala da sensação. A escala “Loudness” dos sons de exemplo mostra isso.',
            en: 'Above about 40 phon, every 10 phon more doubles the loudness. dB is a physical scale, sone a scale of the sensation. The “Loudness” scale of the example sounds shows it.',
          },
        }],
      },
    ],
  },
  {
    id: 'senses', minutes: 15,
    title: { pt: 'Sensações do som', en: 'Sensations of sound' },
    about: {
      pt: 'Ouvir e medir agudeza, flutuação rápida, flutuação lenta e tonalidade, cada uma numa escala de três sons em que só uma grandeza cresce.',
      en: 'Hear and measure sharpness, roughness, fluctuation strength and tonality, each on a scale of three sounds in which one quantity grows.',
    },
    steps: [
      {
        id: 'sharpness', glossary: 'agudeza',
        title: { pt: 'Agudeza: ouça e meça', en: 'Sharpness: hear and measure' },
        body: {
          pt: 'Abra a escala de agudeza: ruído de uma banda crítica em 350 Hz, 1 kHz e 4 kHz. Ouça A, B e C no player (volume baixo) e compare a agudeza DIN 45692.',
          en: 'Open the sharpness scale: noise one critical band wide at 350 Hz, 1 kHz and 4 kHz. Play A, B and C in the player (volume low) and compare the DIN 45692 sharpness.',
        },
        check: { kind: 'metric', metric: 'sharpness_din', sound: scale('sharpness') },
        action: { kind: 'open', sound: scale('sharpness'), calibrate: true, view: 'normal', metric: 'sharpness_din' },
        quiz: [{
          q: { pt: 'Qual som vale 1 acum por definição?', en: 'Which sound is 1 acum by definition?' },
          options: [
            { pt: 'Ruído de uma banda crítica centrado em 1 kHz, a 60 dB', en: 'Noise one critical band wide centred at 1 kHz, at 60 dB' },
            { pt: 'Tom de 4 kHz a 60 dB', en: 'A 4 kHz tone at 60 dB' },
            { pt: 'Ruído rosa a 60 dB', en: 'Pink noise at 60 dB' },
          ],
          answer: 0,
          why: {
            pt: 'É o som do meio da escala. A agudeza cresce com o “centro de gravidade” do espectro na escala Bark, com peso maior acima de uns 16 Bark (≈ 3 kHz).',
            en: 'It is the middle sound of the scale. Sharpness grows with the “centre of gravity” of the spectrum on the Bark scale, weighted more above about 16 Bark (≈ 3 kHz).',
          },
        }],
      },
      {
        id: 'roughness', glossary: 'flutuacao-rapida',
        title: { pt: 'Flutuação rápida', en: 'Roughness' },
        body: {
          pt: 'Tom de 1 kHz modulado em amplitude a 70 Hz, com profundidade de 30 %, 60 % e 100 %. Não se contam as batidas: elas viram uma sensação contínua. Compare em asper.',
          en: 'A 1 kHz tone amplitude-modulated at 70 Hz, 30 %, 60 % and 100 % deep. The beats cannot be counted: they become one continuous sensation. Compare in asper.',
        },
        check: { kind: 'metric', metric: 'roughness_dw', sound: scale('roughness') },
        action: { kind: 'open', sound: scale('roughness'), calibrate: true, view: 'normal', metric: 'roughness_dw' },
        quiz: [{
          q: { pt: 'Qual som vale 1 asper por definição?', en: 'Which sound is 1 asper by definition?' },
          options: [
            { pt: 'Tom de 1 kHz a 60 dB, 100 % modulado em amplitude a 70 Hz', en: 'A 1 kHz tone at 60 dB, 100 % amplitude-modulated at 70 Hz' },
            { pt: 'Tom de 1 kHz a 60 dB, 100 % modulado em amplitude a 4 Hz', en: 'A 1 kHz tone at 60 dB, 100 % amplitude-modulated at 4 Hz' },
            { pt: 'Tom de 1 kHz a 60 dB, sem modulação', en: 'A 1 kHz tone at 60 dB, unmodulated' },
          ],
          answer: 0,
          why: {
            pt: 'É o terceiro som da escala (m = 100 %). A flutuação rápida é máxima perto de 70 Hz de modulação e cresce com a profundidade.',
            en: 'It is the third sound of the scale (m = 100 %). Roughness peaks near 70 Hz of modulation and grows with the depth.',
          },
        }],
      },
      {
        id: 'fluctuation', glossary: 'flutuacao-lenta',
        title: { pt: 'Flutuação lenta', en: 'Fluctuation strength' },
        body: {
          pt: 'O mesmo tom, agora modulado a 4 Hz, com 30 %, 60 % e 100 %. Dá para contar as batidas. O cálculo ECMA-418-2 leva alguns segundos por arquivo.',
          en: 'The same tone, now modulated at 4 Hz, 30 %, 60 % and 100 % deep. The beats can be counted. The ECMA-418-2 calculation takes a few seconds per file.',
        },
        check: { kind: 'metric', metric: 'fluctuation_ecma', sound: scale('fluctuation') },
        action: { kind: 'open', sound: scale('fluctuation'), calibrate: true, view: 'normal', metric: 'fluctuation_ecma' },
        quiz: [{
          q: { pt: 'O que separa a flutuação lenta da flutuação rápida nestas duas escalas?', en: 'What separates fluctuation strength from roughness in these two scales?' },
          options: [
            { pt: 'A frequência de modulação: perto de 4 Hz ouvimos batidas; perto de 70 Hz, uma sensação contínua', en: 'The modulation frequency: near 4 Hz we hear beats; near 70 Hz, one continuous sensation' },
            { pt: 'A profundidade da modulação', en: 'The modulation depth' },
            { pt: 'O nível do tom', en: 'The level of the tone' },
          ],
          answer: 0,
          why: {
            pt: 'Tom, nível e profundidades são iguais nas duas escalas; só a frequência de modulação muda. 1 vacil = tom de 1 kHz, 60 dB, 100 % modulado a 4 Hz.',
            en: 'Tone, level and depths are the same in both scales; only the modulation frequency changes. 1 vacil = 1 kHz tone, 60 dB, 100 % modulated at 4 Hz.',
          },
        }],
      },
      {
        id: 'tonality', glossary: 'tonalidade',
        title: { pt: 'Tonalidade', en: 'Tonality' },
        body: {
          pt: 'Ruído rosa de 45 dB com um tom de 1 kHz a 35, 45 e 55 dB. Ouça quando o apito começa a se destacar e compare a tonalidade de Aures.',
          en: 'Pink noise at 45 dB with a 1 kHz tone at 35, 45 and 55 dB. Listen for when the whistle starts to stand out and compare the Aures tonality.',
        },
        check: { kind: 'metric', metric: 'tonality_aures', sound: scale('tonality') },
        action: { kind: 'open', sound: scale('tonality'), calibrate: true, view: 'normal', metric: 'tonality_aures' },
        quiz: [{
          q: { pt: 'O que muda entre os três sons desta escala?', en: 'What changes between the three sounds of this scale?' },
          options: [
            { pt: 'Só o nível do tom; o ruído é o mesmo', en: 'Only the level of the tone; the noise is the same' },
            { pt: 'O nível do ruído', en: 'The level of the noise' },
            { pt: 'A frequência do tom', en: 'The frequency of the tone' },
          ],
          answer: 0,
          why: {
            pt: 'A tonalidade depende de quanto o tom sobressai do ruído em volta dele (o excesso de nível), não só do nível do tom.',
            en: 'Tonality depends on how far the tone stands out of the noise around it (its level excess), not only on the level of the tone.',
          },
        }],
      },
      {
        id: 'match',
        title: { pt: 'Qual grandeza descreve o som?', en: 'Which quantity describes the sound?' },
        body: {
          pt: 'Para fechar, associe cada som do dia a dia à grandeza que melhor o descreve.',
          en: 'To finish, match each everyday sound to the quantity that describes it best.',
        },
        check: { kind: 'none' },
        quiz: [
          {
            q: { pt: 'Ventilador com um apito na frequência de passagem das pás', en: 'A fan with a whistle at the blade-pass frequency' }, options: SENSES, answer: 3,
            why: { pt: 'Um tom que sobressai do ruído de fundo: tonalidade (veja a cena “Ventilador” dos sons de exemplo).', en: 'A tone standing out of the background noise: tonality (see the “Fan” scene of the example sounds).' },
          },
          {
            q: { pt: 'Chiado de ar escapando, com muita energia acima de 4 kHz', en: 'Hiss of escaping air, with much energy above 4 kHz' }, options: SENSES, answer: 0,
            why: { pt: 'Energia concentrada nas altas frequências: agudeza.', en: 'Energy concentrated at high frequencies: sharpness.' },
          },
          {
            q: { pt: 'Alarme que liga e desliga quatro vezes por segundo', en: 'An alarm that turns on and off four times a second' }, options: SENSES, answer: 2,
            why: { pt: 'Modulação lenta, perto de 4 Hz, em que se contam as batidas: flutuação lenta.', en: 'Slow modulation, near 4 Hz, where the beats can be counted: fluctuation strength.' },
          },
          {
            q: { pt: 'Motor a combustão com um ronco rápido e granulado', en: 'A combustion engine with a fast, grainy rumble' }, options: SENSES, answer: 1,
            why: { pt: 'Modulação rápida, de dezenas de hertz, que não se consegue contar: flutuação rápida.', en: 'Fast modulation, tens of hertz, too fast to count: roughness.' },
          },
        ],
      },
    ],
  },
  {
    id: 'compare', minutes: 15,
    title: { pt: 'Comparar produtos', en: 'Compare products' },
    about: {
      pt: 'Três versões de um produto: ouvir lado a lado, ver a diferença no espectro, calcular métricas no Lote, a incomodidade e o relatório.',
      en: 'Three versions of a product: listen side by side, see the difference in the spectrum, compute metrics in Batch, the annoyance and the report.',
    },
    steps: [
      {
        id: 'open',
        title: { pt: 'Abra três versões de um produto', en: 'Open three versions of a product' },
        body: {
          pt: 'A escala de tonalidade faz o papel de três versões de um produto: o mesmo ruído, com um apito cada vez mais forte. O primeiro arquivo é a referência A; os outros são comparados com ele.',
          en: 'The tonality scale stands in for three versions of a product: the same noise with a louder and louder whistle. The first file is reference A; the others are compared with it.',
        },
        check: { kind: 'compare', sound: scale('tonality'), min: 2 },
        action: { kind: 'open', sound: scale('tonality'), calibrate: true, view: 'normal', metric: 'none' },
      },
      {
        id: 'delta',
        title: { pt: 'Ouça A/B e ligue o “Δ vs A”', en: 'Listen A/B and turn on “Δ vs A”' },
        body: {
          pt: 'No player, as teclas A, B e 1–8 trocam de arquivo sem parar o som. Em Tempo–Frequência, “Δ vs A” mostra cada arquivo menos A, em dB.',
          en: 'In the player, the keys A, B and 1–8 switch files without stopping the sound. In Time–Frequency, “Δ vs A” shows each file minus A, in dB.',
        },
        check: { kind: 'delta' },
        action: { kind: 'delta' },
        quiz: [{
          q: { pt: 'No “Δ vs A”, onde aparece a diferença entre as versões?', en: 'In “Δ vs A”, where does the difference between the versions show?' },
          options: [
            { pt: 'Num pico em 1 kHz', en: 'In a peak at 1 kHz' },
            { pt: 'Espalhada por todas as frequências', en: 'Spread over every frequency' },
            { pt: 'Só abaixo de 100 Hz', en: 'Only below 100 Hz' },
          ],
          answer: 0,
          why: {
            pt: 'O ruído é o mesmo nas três versões, então a diferença é quase zero em todo o espectro, menos no tom de 1 kHz.',
            en: 'The noise is the same in the three versions, so the difference is nearly zero over the spectrum, except at the 1 kHz tone.',
          },
        }],
      },
      {
        id: 'batch',
        title: { pt: 'Calcule tudo no Lote', en: 'Compute everything in Batch' },
        body: {
          pt: 'O Lote calcula várias métricas para todos os arquivos de uma vez. Com loudness, agudeza e flutuação rápida marcadas, clique em Calcular.',
          en: 'Batch computes several metrics for every file at once. With loudness, sharpness and roughness ticked, click Compute.',
        },
        check: { kind: 'batch', metrics: ['loudness_zwk', 'sharpness_din', 'roughness_dw'], minRows: 3 },
        action: { kind: 'batch', metrics: ['loudness_zwk', 'sharpness_din', 'roughness_dw'], sound: scale('tonality') },
      },
      {
        id: 'annoyance', glossary: 'incomodo',
        title: { pt: 'Some a incomodidade', en: 'Add the annoyance' },
        body: {
          pt: 'A incomodidade psicoacústica de Zwicker–Fastl junta loudness (N5), agudeza, flutuação rápida e flutuação lenta. Adicione a coluna PA ZWK e calcule de novo.',
          en: 'The Zwicker–Fastl psychoacoustic annoyance combines loudness (N5), sharpness, roughness and fluctuation strength. Add the PA ZWK column and compute again.',
        },
        check: { kind: 'batch', metrics: ['loudness_zwk', 'sharpness_din', 'roughness_dw', 'fluctuation_ecma'], minRows: 3, annoyance: 'zwk' },
        action: { kind: 'batch', metrics: ['loudness_zwk', 'sharpness_din', 'roughness_dw', 'fluctuation_ecma'], annoyance: 'zwk', sound: scale('tonality') },
        quiz: [{
          q: { pt: 'O modelo de Zwicker–Fastl tem um termo de tonalidade?', en: 'Does the Zwicker–Fastl model have a tonality term?' },
          options: [
            { pt: 'Não: o apito só pesa pela loudness. More (2010) e Di et al. (2016) acrescentam a tonalidade', en: 'No: the whistle only counts through the loudness. More (2010) and Di et al. (2016) add tonality' },
            { pt: 'Sim, pela tonalidade de Aures', en: 'Yes, through the Aures tonality' },
            { pt: 'Sim, pela tonalidade ECMA-418-2', en: 'Yes, through the ECMA-418-2 tonality' },
          ],
          answer: 0,
          why: {
            pt: 'Para sons tonais, como este produto, use também as colunas de More ou de Di et al., que pedem a tonalidade de Aures.',
            en: 'For tonal sounds such as this product, also use the More or Di et al. columns, which need the Aures tonality.',
          },
        }],
      },
      {
        id: 'report',
        title: { pt: 'Gere o relatório', en: 'Make the report' },
        body: {
          pt: 'No Lote, “Relatório” faz um arquivo HTML ou PDF com a tabela, os gráficos, a calibração e as versões usadas. Guarde-o junto com a análise.',
          en: 'In Batch, “Report” makes an HTML or PDF file with the table, the charts, the calibration and the versions used. Keep it with the analysis.',
        },
        check: { kind: 'manual' },
        action: { kind: 'goto', path: '/batch' },
      },
    ],
  },
  {
    id: 'frf', minutes: 15,
    title: { pt: 'Primeira FRF e modos', en: 'First FRF and modes' },
    about: {
      pt: 'Na Análise de Sistemas, de uma medição simulada de uma barra até os modos: FRF, coerência, H1 e H2, Nyquist, martelo de impacto e análise modal MDOF.',
      en: 'In System Analysis, from a simulated measurement of a bar to its modes: FRF, coherence, H1 and H2, Nyquist, impact hammer and MDOF modal analysis.',
    },
    steps: [
      {
        id: 'open', glossary: 'frf',
        title: { pt: 'Abra o ensaio com shaker', en: 'Open the shaker test' },
        body: {
          pt: 'Uma barra simulada de três massas recebe ruído de um shaker na massa 1. Escolha a Força como entrada e a Acel. 1 como resposta: o Bode mostra a FRF, com três picos.',
          en: 'A simulated bar of three masses gets noise from a shaker on mass 1. Choose Force as the input and Accel. 1 as the response: the Bode chart shows the FRF, with three peaks.',
        },
        check: { kind: 'frf', example: 'shaker', outputs: 1, view: 'bode' },
        action: { kind: 'frf', example: 'shaker', responses: 'driving', view: 'bode' },
        quiz: [{
          q: { pt: 'Com acelerômetros, a FRF mostrada é a acelerância. Ela divide o quê pelo quê?', en: 'With accelerometers, the FRF shown is the accelerance. What does it divide by what?' },
          options: [{ pt: 'A aceleração pela força', en: 'The acceleration by the force' }, { pt: 'A força pela aceleração', en: 'The force by the acceleration' }, { pt: 'A aceleração pelo tempo', en: 'The acceleration by the time' }],
          answer: 0,
          why: {
            pt: 'FRF = resposta ÷ força, em cada frequência: aqui (m/s²)/N. A força pela aceleração seria a massa aparente, o inverso.',
            en: 'FRF = response ÷ force, at each frequency: here (m/s²)/N. The force by the acceleration would be the apparent mass, the inverse.',
          },
        }],
      },
      {
        id: 'coherence', glossary: 'coerencia',
        title: { pt: 'Leia a coerência', en: 'Read the coherence' },
        body: {
          pt: 'Abaixo do Bode está a coerência. Ela fica perto de 1 nos picos e cai nos vales entre eles.',
          en: 'Below the Bode chart is the coherence. It stays close to 1 at the peaks and drops in the dips between them.',
        },
        check: { kind: 'none' },
        quiz: [{
          q: { pt: 'Por que a coerência cai nas antirressonâncias (os vales)?', en: 'Why does the coherence drop at the antiresonances (the dips)?' },
          options: [
            { pt: 'A resposta ali é fraca e o ruído do sensor pesa mais', en: 'The response there is weak and the sensor noise weighs more' },
            { pt: 'A estrutura deixa de ser linear', en: 'The structure stops being linear' },
            { pt: 'O shaker para de excitar', en: 'The shaker stops driving' },
          ],
          answer: 0,
          why: {
            pt: 'O ruído do acelerômetro é o mesmo em todas as frequências; onde a resposta quase some, ele vira uma parte grande do sinal e a força já não o explica.',
            en: 'The accelerometer noise is the same at every frequency; where the response nearly vanishes it becomes a large part of the signal, and the force no longer explains it.',
          },
        }],
      },
      {
        id: 'h1h2', glossary: 'h1-h2',
        title: { pt: 'Compare H1 e H2', en: 'Compare H1 and H2' },
        body: {
          pt: 'Abra o ensaio com célula de carga ruidosa e alterne o estimador entre H1 e H2. Veja a altura dos picos e a coerência neles.',
          en: 'Open the test with a noisy load cell and switch the estimator between H1 and H2. Watch the height of the peaks and the coherence there.',
        },
        check: { kind: 'frf', example: 'shaker_noisy', outputs: 1, estimator: 'H2' },
        action: { kind: 'frf', example: 'shaker_noisy', responses: 'driving', view: 'bode', estimator: 'H2' },
        quiz: [{
          q: { pt: 'Com ruído no sinal de força, qual estimador lê os picos mais baixos do que são?', en: 'With noise on the force signal, which estimator reads the peaks lower than they are?' },
          options: [{ pt: 'H1', en: 'H1' }, { pt: 'H2', en: 'H2' }, { pt: 'Os dois igualmente', en: 'Both alike' }],
          answer: 0,
          why: {
            pt: 'H1 divide pelo espectro da força, que o ruído aumenta. Na ressonância o shaker entrega pouca força, então o ruído pesa mais ali: os picos caem 2 a 5 dB. H2 não usa esse espectro.',
            en: 'H1 divides by the force spectrum, which the noise raises. At resonance the shaker delivers little force, so the noise weighs most there: the peaks drop 2 to 5 dB. H2 does not use that spectrum.',
          },
        }],
      },
      {
        id: 'nyquist', glossary: 'amortecimento',
        title: { pt: 'Veja o Nyquist', en: 'Look at the Nyquist plot' },
        body: {
          pt: 'De volta ao ensaio com shaker, abra o Nyquist: a parte imaginária contra a real. Cada modo desenha uma volta.',
          en: 'Back on the shaker test, open the Nyquist plot: the imaginary part against the real part. Each mode draws a loop.',
        },
        check: { kind: 'frf', example: 'shaker', outputs: 1, view: 'nyquist' },
        action: { kind: 'frf', example: 'shaker', responses: 'driving', view: 'nyquist' },
        quiz: [{
          q: { pt: 'Perto de um modo bem separado dos outros, a curva de Nyquist se parece com…', en: 'Near a mode well apart from the others, the Nyquist curve looks like…' },
          options: [{ pt: 'Um círculo', en: 'A circle' }, { pt: 'Uma reta', en: 'A straight line' }, { pt: 'Uma espiral para fora', en: 'An outward spiral' }],
          answer: 0,
          why: {
            pt: 'Um modo isolado traça um círculo; os pontos andam mais depressa perto da ressonância, e o tamanho do círculo cresce quando o amortecimento diminui.',
            en: 'An isolated mode traces a circle; the points move fastest near the resonance, and the circle grows as the damping gets smaller.',
          },
        }],
      },
      {
        id: 'hammer',
        title: { pt: 'Use o martelo de impacto', en: 'Use the impact hammer' },
        body: {
          pt: 'Abra o ensaio com martelo: cinco batidas na massa 1. A média por impacto recorta cada batida, aplica a janela de força e a exponencial e faz a média.',
          en: 'Open the hammer test: five hits on mass 1. Impact averaging cuts out each hit, applies the force and exponential windows and averages.',
        },
        check: { kind: 'frf', example: 'hammer', outputs: 1, averaging: 'impact' },
        action: { kind: 'frf', example: 'hammer', responses: 'driving', view: 'bode' },
        quiz: [{
          q: { pt: 'A janela exponencial faz a resposta morrer antes do fim do bloco e aumenta o amortecimento aparente. O que o PySQA faz com isso?', en: 'The exponential window makes the response die out before the block ends and raises the apparent damping. What does PySQA do about it?' },
          options: [
            { pt: 'Desconta o amortecimento que a janela acrescentou', en: 'It subtracts the damping the window added' },
            { pt: 'Nada: o amortecimento mostrado fica maior', en: 'Nothing: the damping shown is larger' },
            { pt: 'Desliga a janela', en: 'It turns the window off' },
          ],
          answer: 0,
          why: {
            pt: 'A janela e^(−t/τ) soma 1/(ωτ) ao amortecimento de cada modo. Como τ é conhecido, ele é descontado: os ζ da tabela de modos batem com os do shaker (cerca de 1,6 a 2,1 %).',
            en: 'The window e^(−t/τ) adds 1/(ωτ) to the damping of each mode. As τ is known, it is subtracted: the ζ in the modes table match the shaker ones (about 1.6 to 2.1 %).',
          },
        }],
      },
      {
        id: 'mdof', glossary: 'estabilizacao',
        title: { pt: 'Encontre os modos (MDOF)', en: 'Find the modes (MDOF)' },
        body: {
          pt: 'Com as três acelerações como respostas, abra Modal (MDOF). O diagrama de estabilização sugere três polos; o ajuste dá as formas e a MAC. Compare com a tabela exata em Documentação > Exemplos.',
          en: 'With the three accelerations as responses, open Modal (MDOF). The stabilization diagram suggests three poles; the fit gives the shapes and the MAC. Compare with the exact table in Documentation > Examples.',
        },
        check: { kind: 'frf', example: 'shaker', outputs: 3, view: 'mdof', fitModes: 3 },
        action: { kind: 'frf', example: 'shaker', responses: 'all', view: 'mdof' },
        quiz: [
          {
            q: { pt: 'No diagrama de estabilização, um polo “s” é um polo que…', en: 'In the stabilization diagram, an “s” pole is one that…' },
            options: [
              { pt: 'Se repete na ordem seguinte com a mesma frequência, amortecimento e vetor', en: 'Repeats at the next order with the same frequency, damping and vector' },
              { pt: 'Tem o maior pico da FRF', en: 'Has the highest FRF peak' },
              { pt: 'Aparece só na maior ordem', en: 'Appears at the highest order only' },
            ],
            answer: 0,
            why: {
              pt: 'Um modo físico não depende do tamanho do modelo: volta em ordem após ordem (1 % em frequência, 5 % em amortecimento). Polos numéricos mudam de lugar.',
              en: 'A physical mode does not depend on the size of the model: it comes back order after order (1 % in frequency, 5 % in damping). Numerical poles move around.',
            },
          },
          {
            q: { pt: 'A MAC entre o modo 1 e o modo 2 deu perto de 0. Isso indica…', en: 'The MAC between mode 1 and mode 2 is close to 0. That means…' },
            options: [
              { pt: 'Formas diferentes, como esperado', en: 'Different shapes, as expected' },
              { pt: 'Um erro no ajuste', en: 'A fitting error' },
              { pt: 'O mesmo modo contado duas vezes', en: 'The same mode counted twice' },
            ],
            answer: 0,
            why: {
              pt: 'MAC perto de 1 é a mesma forma; perto de 0, formas sem nada em comum. Modos diferentes da mesma estrutura devem ter MAC baixo entre si.',
              en: 'A MAC near 1 is the same shape; near 0, shapes with nothing in common. Different modes of one structure should have a low MAC with each other.',
            },
          },
        ],
      },
    ],
  },
]

export const TRAIL_IDS: TrailId[] = TRAILS.map((t) => t.id)

export function trailById(id: string | null | undefined): Trail | undefined {
  return TRAILS.find((t) => t.id === id)
}

export const txt = (t: Txt, lang: string): string => (lang === 'pt' ? t.pt : t.en)

// ── what the site knows now (read from the store by the panel) ──────────────────────────────────────────────────────

export interface TrailSnapshot {
  files: { audio_id: string; name: string; role?: string }[]
  selectedId: string | null
  compareIds: string[]
  calibrations: Record<string, number | null | undefined>
  viewMode: string
  metricKey: string
  deltaMode: boolean
  batch: { keys: string[]; rows: number } | null
  batchAnnoyance: string[]
  /** System Analysis (#137): the record chosen as input and as responses (file name, column of the file), the chart, the
   *  estimator and averaging of the result on screen (null: none) and the modes of the MDOF fit. */
  frf?: {
    inputs: { file: string; col: number }[]
    outputs: { file: string; col: number }[]
    view: string
    result: { estimator: string; averaging: string } | null
    fitModes: number
  }
}

/** Analysis files (not calibrator recordings) whose name is one of the sound's files, in the sound's order. */
export function idsOf(snap: TrailSnapshot, sound: SoundRef): string[] {
  const out: string[] = []
  for (const f of soundFiles(sound)) {
    const hit = snap.files.find((x) => x.role !== 'calibrator' && x.name === f.name)
    if (hit) out.push(hit.audio_id)
  }
  return out
}

const allOpen = (snap: TrailSnapshot, sound: SoundRef) => idsOf(snap, sound).length === soundFiles(sound).length

/** True when the step's own task is done now (the questions are counted apart). */
export function checkDone(c: Check, snap: TrailSnapshot): boolean {
  switch (c.kind) {
    case 'files': return allOpen(snap, c.sound)
    case 'calibrated': {
      const ids = idsOf(snap, c.sound)
      return ids.length > 0 && ids.every((id) => (snap.calibrations[id] ?? 0) > 0)
    }
    case 'view': return snap.selectedId != null && snap.viewMode === c.view && snap.metricKey === 'none'
    case 'metric': {
      if (snap.metricKey !== c.metric || snap.viewMode !== 'normal' || snap.selectedId == null) return false   // a metric shows in the normal view only
      return !c.sound || (allOpen(snap, c.sound) && idsOf(snap, c.sound).includes(snap.selectedId))
    }
    case 'compare': {
      const ids = idsOf(snap, c.sound)
      if (ids.length < soundFiles(c.sound).length || !snap.selectedId || !ids.includes(snap.selectedId)) return false
      return snap.compareIds.filter((id) => ids.includes(id)).length >= c.min
    }
    case 'delta': return snap.deltaMode && snap.compareIds.length > 0 && snap.metricKey === 'none' && snap.viewMode === 'normal'
    case 'batch': {
      if (!snap.batch || snap.batch.rows < c.minRows) return false
      if (!c.metrics.every((m) => snap.batch!.keys.includes(m))) return false
      return !c.annoyance || snap.batchAnnoyance.includes(c.annoyance)
    }
    case 'frf': {
      const f = snap.frf
      const name = frfExampleFileName(c.example)
      if (!f || !f.result) return false
      if (f.inputs.length !== 1 || f.inputs[0].file !== name || f.inputs[0].col !== 0) return false        // the force, alone
      if (f.outputs.length < c.outputs || !f.outputs.every((o) => o.file === name && o.col >= 1)) return false
      if (c.view && f.view !== c.view) return false
      if (c.estimator && f.result.estimator !== c.estimator) return false
      if (c.averaging && f.result.averaging !== c.averaging) return false
      return !c.fitModes || f.fitModes >= c.fitModes
    }
    case 'manual': return false
    case 'none': return true
  }
}

// ── progress (localStorage `pysqa.trails`) ───────────────────────────────────────────────────────────────────────────

export interface TrailProgress { achieved: string[]; answers: Record<string, number[]> }   // answers: per step, the option chosen per question (-1 = none)
export interface TrailMemory { active: TrailId | null; step: number; progress: Partial<Record<TrailId, TrailProgress>> }

export const emptyProgress = (): TrailProgress => ({ achieved: [], answers: {} })

/** Reads the stored memory, keeping only what still makes sense (known trails, steps and answers in range). */
export function parseMemory(raw: string | null): TrailMemory {
  const out: TrailMemory = { active: null, step: 0, progress: {} }
  if (!raw) return out
  let v: any
  try { v = JSON.parse(raw) } catch { return out }
  if (!v || typeof v !== 'object') return out
  const progress = v.progress && typeof v.progress === 'object' ? v.progress : {}
  for (const t of TRAILS) {
    const p = progress[t.id]
    if (!p || typeof p !== 'object') continue
    const stepIds = new Set(t.steps.map((s) => s.id))
    const achieved = Array.isArray(p.achieved) ? p.achieved.filter((x: unknown) => typeof x === 'string' && stepIds.has(x)) : []
    const answers: Record<string, number[]> = {}
    for (const s of t.steps) {
      const a = p.answers?.[s.id]
      if (!Array.isArray(a) || !s.quiz) continue
      answers[s.id] = s.quiz.map((q, i) => (Number.isInteger(a[i]) && a[i] >= 0 && a[i] < q.options.length ? a[i] : -1))
    }
    out.progress[t.id] = { achieved: [...new Set<string>(achieved)], answers }
  }
  const active = trailById(v.active)
  if (active) {
    out.active = active.id
    out.step = Number.isInteger(v.step) ? Math.min(Math.max(v.step, 0), active.steps.length) : 0
  }
  return out
}

/** Every question of the step has an answer. */
export function quizAnswered(step: TrailStep, p: TrailProgress): boolean {
  if (!step.quiz) return true
  const a = p.answers[step.id] ?? []
  return step.quiz.every((_, i) => (a[i] ?? -1) >= 0)
}

/** The task was done once (it is kept: the next step changes the screen) and every question answered. */
export function stepComplete(step: TrailStep, p: TrailProgress): boolean {
  return (step.check.kind === 'none' || p.achieved.includes(step.id)) && quizAnswered(step, p)
}

/** Right answers out of the questions of the trail. */
export function score(trail: Trail, p: TrailProgress): { right: number; total: number } {
  let right = 0, total = 0
  for (const s of trail.steps) {
    for (const [i, q] of (s.quiz ?? []).entries()) {
      total++
      if ((p.answers[s.id] ?? [])[i] === q.answer) right++
    }
  }
  return { right, total }
}

/** Steps complete out of the trail's steps. */
export function completed(trail: Trail, p: TrailProgress | undefined): number {
  return p ? trail.steps.filter((s) => stepComplete(s, p)).length : 0
}

/** The first step not complete yet (where "Continue" goes), or the end. */
export function resumeStep(trail: Trail, p: TrailProgress | undefined): number {
  if (!p) return 0
  const i = trail.steps.findIndex((s) => !stepComplete(s, p))
  return i < 0 ? trail.steps.length : i
}
