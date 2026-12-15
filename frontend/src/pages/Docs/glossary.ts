/**
 * Glossary of the Documentation (issue #110, epic #109): every term in plain words, in Portuguese and English, with what a high
 * or low value means, the technical section that explains it and, where there is one, the reference sound to listen to.
 * Pure data: GlossaryDoc.tsx draws it, dev-tests/test_glossary.js checks it (ids, both languages, links, banned words).
 *
 * Portuguese terminology (decided by Henrique): sharpness = agudeza, roughness = flutuação rápida, fluctuation strength =
 * flutuação lenta. Never "aspereza" nor "rugosidade".
 */

import type { ArtKind } from './GlossaryArt'

export type Lang = 'pt' | 'en'
type L = Record<Lang, string>

export interface GlossaryGroup { id: string; title: L }

export interface GlossaryEntry {
  /** anchor of the entry (same in both languages) */
  id: string
  group: string
  /** the name shown on the page */
  term: L
  /** another name the user meets in the app, in standards or in papers */
  aka?: L
  unit?: string
  /** what it is, in plain words */
  what: L
  /** what a high or a low value means */
  reading?: L
  /** technical section: "<docs page>#<section id>" */
  doc?: string
  /** a sound of the reference library (GET /api/reference-sounds/<id>.wav) */
  /** where the definition can be checked: ids of refs.ts, shown as citations and listed under References */
  refs?: string[]
  /** scale of the bank of example sounds (backend/utils/example_sounds.py, #116): low, medium and high to listen to */
  scale?: string
  /** illustration drawn by GlossaryArt.tsx (issue #120), only where a picture helps */
  art?: ArtKind
  sound?: 'sone' | 'acum' | 'asper' | 'vacil' | 'tu' | 'calibrator' | 'bursts' | 'pink'
}

export const GLOSSARY_GROUPS: GlossaryGroup[] = [
  { id: 'g-sensacoes', title: { pt: 'Sensações (métricas psicoacústicas)', en: 'Sensations (psychoacoustic metrics)' } },
  { id: 'g-tons', title: { pt: 'Tons, impulsos e fala', en: 'Tones, impulses and speech' } },
  { id: 'g-niveis', title: { pt: 'Níveis e medição', en: 'Levels and measurement' } },
  { id: 'g-sinal', title: { pt: 'Sinal e frequência', en: 'Signal and frequency' } },
  { id: 'g-vibracao', title: { pt: 'Vibração e análise modal', en: 'Vibration and modal analysis' } },
  { id: 'g-escuta', title: { pt: 'Escuta e testes com pessoas', en: 'Listening and tests with people' } },
]

export const GLOSSARY: GlossaryEntry[] = [
  // ── Sensations ───────────────────────────────────────────────────────────
  {
    id: 'loudness', art: 'loudness', scale: 'loudness', group: 'g-sensacoes', refs: ['fastl2007', 'iso532', 'ecma418'], unit: 'sone',
    term: { pt: 'Loudness (intensidade subjetiva)', en: 'Loudness' },
    what: {
      pt: 'O quanto um som parece forte para quem ouve. Não é o mesmo que o nível em dB: o ouvido é mais sensível a umas frequências que a outras, e dobrar a loudness pede cerca de 10 dB a mais.',
      en: 'How strong a sound seems to the listener. It is not the same as the level in dB: the ear is more sensitive to some frequencies than to others, and doubling the loudness takes about 10 dB more.',
    },
    reading: {
      pt: 'Proporcional: 2 sone soa duas vezes mais forte que 1 sone. 1 sone é um tom de 1 kHz a 40 dB. Para sons que variam no tempo, use o N5 (o valor superado em 5 % do tempo).',
      en: 'Proportional: 2 sone sounds twice as strong as 1 sone. 1 sone is a 1 kHz tone at 40 dB. For sounds that vary in time, use N5 (the value exceeded 5 % of the time).',
    },
    doc: 'post-processing#m-loudness-iso', sound: 'sone',
  },
  {
    id: 'agudeza', art: 'sharpness', scale: 'sharpness', group: 'g-sensacoes', refs: ['fastl2007', 'din45692', 'aures1985', 'bismarck1974'], unit: 'acum',
    term: { pt: 'Agudeza (sharpness)', en: 'Sharpness' },
    what: {
      pt: 'O quanto o som é agudo ou estridente: o peso das frequências altas no que se ouve. Um chiado é agudo; um ronco grave, não.',
      en: 'How high-pitched or shrill the sound is: the weight of the high frequencies in what is heard. A hiss is sharp; a low rumble is not.',
    },
    reading: {
      pt: 'Alta: som estridente, metálico, que cansa. Baixa: som abafado, grave. 1 acum é um ruído estreito em torno de 1 kHz a 60 dB.',
      en: 'High: a shrill, metallic, tiring sound. Low: a muffled, deep sound. 1 acum is a narrow noise around 1 kHz at 60 dB.',
    },
    doc: 'post-processing#m-sharpness', sound: 'acum',
  },
  {
    id: 'flutuacao-rapida', art: 'roughness', scale: 'roughness', group: 'g-sensacoes', refs: ['fastl2007', 'daniel1997', 'ecma418'], unit: 'asper',
    term: { pt: 'Flutuação rápida (roughness)', en: 'Roughness' },
    what: {
      pt: 'A sensação de um som que vibra ou trepida, quando o volume sobe e desce rápido demais para se acompanhar cada batida (de uns 20 a 300 vezes por segundo, com o máximo perto de 70). Motores, rolamentos, vozes roucas.',
      en: 'The sensation of a sound that rattles or buzzes, when its volume rises and falls too fast to follow each beat (from about 20 to 300 times a second, strongest near 70). Engines, bearings, hoarse voices.',
    },
    reading: {
      pt: 'Alta: som “sujo”, áspero ao ouvido, em geral desagradável. Baixa: som liso, estável. 1 asper é um tom de 1 kHz a 60 dB modulado 100 % a 70 Hz.',
      en: 'High: a “dirty” sound, harsh to the ear, usually unpleasant. Low: a smooth, steady sound. 1 asper is a 1 kHz tone at 60 dB, 100 % modulated at 70 Hz.',
    },
    doc: 'post-processing#m-roughness', sound: 'asper',
  },
  {
    id: 'flutuacao-lenta', art: 'fluctuation', scale: 'fluctuation', group: 'g-sensacoes', refs: ['fastl2007', 'ecma418'], unit: 'vacil',
    term: { pt: 'Flutuação lenta (fluctuation strength)', en: 'Fluctuation strength' },
    what: {
      pt: 'A sensação de um volume que sobe e desce devagar, a ponto de se contar as batidas (até uns 20 por segundo, com o máximo perto de 4). Sirene, motor em marcha irregular, batimento entre dois tons próximos.',
      en: 'The sensation of a volume that rises and falls slowly enough to count the beats (up to about 20 a second, strongest near 4). A siren, an engine idling unevenly, the beat between two close tones.',
    },
    reading: {
      pt: 'Alta: som que pulsa e chama a atenção. Baixa: volume estável. 1 vacil é um tom de 1 kHz a 60 dB modulado 100 % a 4 Hz.',
      en: 'High: a sound that pulses and draws attention. Low: a steady volume. 1 vacil is a 1 kHz tone at 60 dB, 100 % modulated at 4 Hz.',
    },
    doc: 'post-processing#m-fluctuation', sound: 'vacil',
  },
  {
    id: 'tonalidade', art: 'tonality', scale: 'tonality', group: 'g-sensacoes', refs: ['terhardt1982', 'aures1985', 'ecma418'], unit: 'tu',
    term: { pt: 'Tonalidade', en: 'Tonality' },
    what: {
      pt: 'O quanto se ouve um tom (um “apito”, uma nota) dentro do som, em vez de um ruído sem altura definida. Ventiladores, transformadores e engrenagens costumam ter tons.',
      en: 'How much a tone (a whistle, a note) is heard within the sound, instead of a noise with no definite pitch. Fans, transformers and gears often have tones.',
    },
    reading: {
      pt: 'Alta: um tom que se destaca e incomoda mesmo em nível baixo. Perto de zero: ruído sem tons. 1 tu é um tom puro de 1 kHz a 60 dB.',
      en: 'High: a tone that stands out and annoys even at a low level. Near zero: noise without tones. 1 tu is a pure 1 kHz tone at 60 dB.',
    },
    doc: 'post-processing#m-tonality', sound: 'tu',
  },
  {
    id: 'incomodo', group: 'g-sensacoes', refs: ['fastl2007', 'more2010', 'di2016', 'silveira2024tese', 'silveira2026'],
    term: { pt: 'Incômodo psicoacústico', en: 'Psychoacoustic annoyance' },
    what: {
      pt: 'Um número que junta loudness, agudeza, flutuação rápida, flutuação lenta e, em alguns modelos, tonalidade, para estimar o quanto um som incomoda. O PySQA calcula os modelos de Zwicker e Fastl, More e Di na análise em lote.',
      en: 'A number that combines loudness, sharpness, roughness, fluctuation strength and, in some models, tonality, to estimate how annoying a sound is. PySQA computes the Zwicker and Fastl, More and Di models in the batch analysis.',
    },
    reading: {
      pt: 'Serve para comparar sons parecidos: maior = mais incômodo. O valor absoluto depende do modelo.',
      en: 'It compares similar sounds: higher = more annoying. The absolute value depends on the model.',
    },
    doc: 'post-processing#lote',
  },
  {
    id: 'modulacao', art: 'modulation', group: 'g-sensacoes', refs: ['fastl2007', 'dau1997'],
    term: { pt: 'Profundidade de modulação', en: 'Modulation depth' },
    what: {
      pt: 'O quanto o volume de um som oscila, de 0 (constante) a 1 (vai a zero e volta). O espectro de modulação mostra em que ritmo ele oscila em cada faixa do ouvido: ritmos lentos viram flutuação lenta, rápidos viram flutuação rápida.',
      en: 'How much the volume of a sound swings, from 0 (constant) to 1 (it goes down to zero and back). The modulation spectrum shows at what rate it swings in each band of the ear: slow rates are heard as fluctuation, fast ones as roughness.',
    },
    doc: 'post-processing#m-modulation',
  },

  // ── Tones, impulses and speech ───────────────────────────────────────────
  {
    id: 'tnr-pr', art: 'tnr', group: 'g-tons', refs: ['eomys'], unit: 'dB',
    term: { pt: 'TNR e PR (razão tom-ruído e de proeminência)', en: 'TNR and PR (tone-to-noise and prominence ratios)' },
    what: {
      pt: 'Quanto um tom está acima do ruído em volta dele, em dB. Usados para equipamentos de informática e escritório (ECMA-74).',
      en: 'How far a tone stands above the noise around it, in dB. Used for IT and office equipment (ECMA-74).',
    },
    reading: {
      pt: 'Quanto maior, mais o tom se destaca. Acima do limite da norma (que depende da frequência), o tom é considerado proeminente.',
      en: 'The higher, the more the tone stands out. Above the limit of the standard (which depends on the frequency), the tone is called prominent.',
    },
    doc: 'post-processing#m-tnr-pr',
  },
  {
    id: 'audibilidade-tonal', art: 'audibility', group: 'g-tons', refs: ['iso20065'], unit: 'dB',
    term: { pt: 'Audibilidade tonal (ΔL)', en: 'Tonal audibility (ΔL)' },
    what: {
      pt: 'Quanto um tom passa do limiar a partir do qual ele começa a ser ouvido dentro do ruído (ISO/TS 20065). Usada em ruído ambiental, por exemplo de turbinas e máquinas.',
      en: 'How far a tone goes above the threshold at which it starts to be heard within the noise (ISO/TS 20065). Used for environmental noise, from wind turbines and machines for example.',
    },
    reading: {
      pt: 'Acima de 0 dB o tom é audível; quanto maior, mais evidente.',
      en: 'Above 0 dB the tone is audible; the higher, the more evident.',
    },
    doc: 'post-processing#m-audibility',
  },
  {
    id: 'ipm', art: 'ipm', group: 'g-tons', refs: ['silveira2024tese', 'silveira2024'],
    term: { pt: 'IPM (proeminência impulsiva)', en: 'IPM (Impulsive Prominence Metric)' },
    what: {
      pt: 'O quanto se destacam os impulsos de um som: estalos, batidas, cliques. Métrica do autor do PySQA (tese de 2024).',
      en: 'How much the impulses of a sound stand out: clicks, knocks, snaps. The PySQA author’s own metric (thesis, 2024).',
    },
    reading: {
      pt: 'Alto: impulsos que se destacam do fundo. Baixo: som sem batidas marcantes.',
      en: 'High: impulses that stand out from the background. Low: a sound without marked knocks.',
    },
    doc: 'post-processing#m-ipm', sound: 'bursts',
  },
  {
    id: 'sii', group: 'g-tons', refs: ['ansi_s35'],
    term: { pt: 'SII (índice de inteligibilidade da fala)', en: 'SII (Speech Intelligibility Index)' },
    what: {
      pt: 'O quanto da fala normal continua compreensível com o ruído gravado ao fundo (ANSI S3.5). Precisa de um arquivo calibrado.',
      en: 'How much of normal speech stays understandable with the recorded noise in the background (ANSI S3.5). It needs a calibrated file.',
    },
    reading: {
      pt: 'De 0 a 1. Perto de 1: a fala se entende bem. Abaixo de uns 0,45: a conversa fica difícil.',
      en: 'From 0 to 1. Near 1: speech is easily understood. Below about 0.45: conversation becomes hard.',
    },
    doc: 'post-processing#m-sii',
  },

  // ── Levels and measurement ───────────────────────────────────────────────
  {
    id: 'db-spl', art: 'spl', group: 'g-niveis', refs: ['iso1683', 'iec61672'], unit: 'dB SPL',
    term: { pt: 'Nível de pressão sonora (dB SPL)', en: 'Sound pressure level (dB SPL)' },
    what: {
      pt: 'A pressão do som em escala logarítmica, em relação a 20 µPa (o limiar da audição a 1 kHz). Cada 20 dB multiplicam a pressão por 10.',
      en: 'The pressure of the sound on a logarithmic scale, relative to 20 µPa (the threshold of hearing at 1 kHz). Every 20 dB multiply the pressure by 10.',
    },
    reading: {
      pt: 'Uns 30 dB: quarto silencioso. 60 dB: conversa. 85 dB: limite de exposição de uma jornada de trabalho.',
      en: 'About 30 dB: a quiet bedroom. 60 dB: conversation. 85 dB: exposure limit for a working day.',
    },
    doc: 'post-processing#niveis', sound: 'calibrator',
  },
  {
    id: 'dbfs', art: 'dbfs', group: 'g-niveis', unit: 'dBFS',
    term: { pt: 'dBFS (decibel em relação ao fundo de escala)', en: 'dBFS (decibels relative to full scale)' },
    what: {
      pt: 'O nível dentro do arquivo digital, sem saber a pressão real. 0 dBFS é o maior valor que o arquivo guarda; tudo fica abaixo disso. Só com a calibração o PySQA converte para dB SPL.',
      en: 'The level inside the digital file, without knowing the real pressure. 0 dBFS is the largest value the file holds; everything is below it. Only with the calibration does PySQA convert it to dB SPL.',
    },
    doc: 'post-processing#niveis',
  },
  {
    id: 'calibracao', group: 'g-niveis', refs: ['iec60942', 'iec61672'], unit: 'mV/Pa',
    term: { pt: 'Calibração', en: 'Calibration' },
    what: {
      pt: 'A ligação entre os números do arquivo e a pressão real: a sensibilidade do microfone (mV/Pa) e a tensão do fundo de escala da placa. Pode ser digitada ou medida com a gravação de um calibrador (um tom de 1 kHz a 94 dB).',
      en: 'The link between the numbers in the file and the real pressure: the microphone sensitivity (mV/Pa) and the full-scale voltage of the interface. It can be typed or measured from a recording of a calibrator (a 1 kHz tone at 94 dB).',
    },
    reading: {
      pt: 'Sem calibração, as métricas que dependem do nível (loudness, SII, níveis) dão valores sem sentido absoluto.',
      en: 'Without calibration, the metrics that depend on level (loudness, SII, levels) give values without absolute meaning.',
    },
    doc: 'post-processing#cal-opcoes', sound: 'calibrator',
  },
  {
    id: 'ponderacao-a', art: 'weighting', group: 'g-niveis', refs: ['iec61672'], unit: 'dB(A)',
    term: { pt: 'Ponderação A, C e Z', en: 'A, C and Z weighting' },
    what: {
      pt: 'Filtros que imitam a sensibilidade do ouvido antes de medir o nível. A tira graves e um pouco dos agudos, como o ouvido em níveis moderados; C quase não mexe; Z é o sinal sem filtro.',
      en: 'Filters that imitate the ear’s sensitivity before measuring the level. A removes bass and a little treble, like the ear at moderate levels; C barely changes anything; Z is the unfiltered signal.',
    },
    reading: {
      pt: 'Quando LC fica bem acima de LA, há muita energia em baixa frequência.',
      en: 'When LC is well above LA, there is much low-frequency energy.',
    },
    doc: 'post-processing#p-ponderacao',
  },
  {
    id: 'laeq', group: 'g-niveis', refs: ['iec61672'], unit: 'dB(A)',
    term: { pt: 'LAeq, LAF e LAS', en: 'LAeq, LAF and LAS' },
    what: {
      pt: 'LAeq é o nível médio em energia no período (o “nível equivalente”). LAF e LAS seguem o nível ao longo do tempo, como o ponteiro de um medidor: F (rápido, 125 ms) e S (lento, 1 s).',
      en: 'LAeq is the energy-average level over the period (the “equivalent level”). LAF and LAS follow the level over time, like a meter’s needle: F (fast, 125 ms) and S (slow, 1 s).',
    },
    doc: 'post-processing#m-levels',
  },
  {
    id: 'percentil', art: 'percentile', group: 'g-niveis', refs: ['fastl2007', 'iso532'],
    term: { pt: 'Percentis (N5, L10, L90...)', en: 'Percentiles (N5, L10, L90...)' },
    what: {
      pt: 'O valor superado durante uma parte do tempo. N5 é a loudness superada em 5 % do tempo (os picos que se percebem); L90 é o nível superado em 90 % do tempo (o ruído de fundo).',
      en: 'The value exceeded during a share of the time. N5 is the loudness exceeded 5 % of the time (the peaks that are noticed); L90 is the level exceeded 90 % of the time (the background noise).',
    },
    doc: 'post-processing#v-estatisticas',
  },
  {
    id: 'campo', art: 'field', group: 'g-niveis', refs: ['fastl2007', 'iso532'],
    term: { pt: 'Campo livre e campo difuso', en: 'Free field and diffuse field' },
    what: {
      pt: 'De onde o som chega ao ouvinte. Campo livre: de uma direção, de frente (ao ar livre, sala sem eco). Campo difuso: de todas as direções ao mesmo tempo (sala com muito eco). Algumas métricas mudam um pouco com essa escolha.',
      en: 'Where the sound reaches the listener from. Free field: from one direction, from the front (outdoors, an anechoic room). Diffuse field: from every direction at once (a very reverberant room). Some metrics change a little with this choice.',
    },
    doc: 'post-processing#campo',
  },

  // ── Signal and frequency ─────────────────────────────────────────────────
  {
    id: 'espectro', art: 'spectrum', group: 'g-sinal', refs: ['oppenheim2010', 'welch1967'],
    term: { pt: 'Espectro', en: 'Spectrum' },
    what: {
      pt: 'Quanto de cada frequência existe no som: os graves à esquerda, os agudos à direita. Um tom aparece como um pico estreito; um ruído, como uma faixa larga.',
      en: 'How much of each frequency there is in the sound: bass on the left, treble on the right. A tone shows as a narrow peak; a noise as a broad band.',
    },
    doc: 'post-processing#v-espectro',
  },
  {
    id: 'oitava', art: 'octave', group: 'g-sinal', refs: ['iec61260', 'iso266'],
    term: { pt: 'Bandas de 1/3 de oitava', en: 'One-third octave bands' },
    what: {
      pt: 'O espectro agrupado em faixas cuja largura cresce com a frequência, parecido com o jeito que o ouvido separa os sons. É a forma usual de apresentar medições em acústica.',
      en: 'The spectrum grouped in bands whose width grows with frequency, much like the way the ear separates sounds. It is the usual way to present measurements in acoustics.',
    },
    doc: 'post-processing#v-oitava', sound: 'pink',
  },
  {
    id: 'espectrograma', art: 'spectrogram', group: 'g-sinal', refs: ['allen1977', 'oppenheim2010'],
    term: { pt: 'Espectrograma', en: 'Spectrogram' },
    what: {
      pt: 'O espectro ao longo do tempo, como um mapa: tempo na horizontal, frequência na vertical e a cor dizendo o nível. Mostra tons que mudam, partidas de motor e eventos curtos.',
      en: 'The spectrum over time, as a map: time across, frequency up and the colour giving the level. It shows changing tones, engine run-ups and short events.',
    },
    doc: 'post-processing#v-espectrograma',
  },
  {
    id: 'bark', art: 'bark', group: 'g-sinal', refs: ['zwicker1961', 'zwicker1980', 'traunmuller1990'], unit: 'Bark',
    term: { pt: 'Banda crítica e escala Bark', en: 'Critical band and Bark scale' },
    what: {
      pt: 'O ouvido analisa o som em cerca de 24 faixas, as bandas críticas; a escala Bark numera essas faixas. Sons dentro da mesma banda se misturam e se mascaram.',
      en: 'The ear analyses sound in about 24 bands, the critical bands; the Bark scale numbers them. Sounds within the same band mix and mask each other.',
    },
    doc: 'post-processing#metricas',
  },
  {
    id: 'amostragem', art: 'sampling', group: 'g-sinal', refs: ['shannon1949', 'oppenheim2010'], unit: 'Hz',
    term: { pt: 'Frequência de amostragem', en: 'Sample rate' },
    what: {
      pt: 'Quantas vezes por segundo o som foi registrado no arquivo. O arquivo guarda frequências até a metade desse valor: 48 kHz cobre até 24 kHz, toda a audição.',
      en: 'How many times a second the sound was recorded in the file. The file holds frequencies up to half of that value: 48 kHz covers up to 24 kHz, all of hearing.',
    },
    doc: 'post-processing#formatos',
  },
  {
    id: 'envelope', art: 'envelope', group: 'g-sinal', refs: ['oppenheim2010'],
    term: { pt: 'Envelope', en: 'Envelope' },
    what: {
      pt: 'O contorno do volume do som ao longo do tempo, sem as oscilações rápidas da onda. Mostra ataques, batidas e modulações.',
      en: 'The outline of the sound’s volume over time, without the fast swings of the wave. It shows attacks, beats and modulations.',
    },
    doc: 'post-processing#v-envelope',
  },
  {
    id: 'ordens', art: 'orders', group: 'g-sinal', refs: ['brandt2011', 'vold1993', 'tuma2005'],
    term: { pt: 'Ordem e RPM', en: 'Order and RPM' },
    what: {
      pt: 'Em máquinas que giram, um som que se repete a cada volta é a ordem 1; duas vezes por volta, ordem 2. A análise de ordens acompanha esses sons quando a rotação (RPM) muda.',
      en: 'In rotating machines, a sound that repeats once per revolution is order 1; twice per revolution, order 2. Order analysis follows these sounds as the speed (RPM) changes.',
    },
    doc: 'post-processing#v-ordens',
  },

  // ── Vibration and modal analysis (#137) ──────────────────────────────────
  {
    id: 'frf', group: 'g-vibracao', refs: ['ewins2000', 'brandt2011'],
    term: { pt: 'FRF (função de resposta em frequência)', en: 'FRF (frequency response function)' },
    aka: { pt: 'acelerância, mobilidade, receptância', en: 'accelerance, mobility, receptance' },
    what: {
      pt: 'Quanto uma estrutura responde a cada frequência para cada newton de força: a resposta dividida pela força. Com aceleração é a acelerância; com velocidade, a mobilidade; com deslocamento, a receptância.',
      en: 'How much a structure responds at each frequency per newton of force: the response divided by the force. With acceleration it is the accelerance; with velocity, the mobility; with displacement, the receptance.',
    },
    reading: {
      pt: 'Cada pico é uma ressonância (um modo); cada vale fundo, uma antirressonância. Na ressonância a fase gira 180°.',
      en: 'Each peak is a resonance (a mode); each deep dip an antiresonance. At a resonance the phase turns by 180°.',
    },
    doc: 'system-analysis#conceitos',
  },
  {
    id: 'coerencia', group: 'g-vibracao', refs: ['bendat2010'],
    term: { pt: 'Coerência', en: 'Coherence' },
    what: {
      pt: 'Diz, de 0 a 1, quanto da resposta é explicado pela força medida, frequência a frequência. Ruído, não linearidade e vazamento a fazem cair.',
      en: 'Says, from 0 to 1, how much of the response is explained by the measured force, frequency by frequency. Noise, non-linearity and leakage make it drop.',
    },
    reading: {
      pt: 'Perto de 1: a FRF é confiável ali. Cai nas antirressonâncias, onde a resposta é fraca e o ruído pesa mais.',
      en: 'Close to 1: the FRF can be trusted there. It drops at the antiresonances, where the response is weak and noise weighs more.',
    },
    doc: 'system-analysis#e-coerencia',
  },
  {
    id: 'h1-h2', group: 'g-vibracao', refs: ['bendat2010', 'brandt2011'],
    term: { pt: 'Estimadores H1 e H2', en: 'H1 and H2 estimators' },
    what: {
      pt: 'Duas formas de calcular a FRF a partir de médias. H1 divide o espectro cruzado pelo da força e não sofre com ruído na resposta; H2 divide o espectro da resposta pelo cruzado e não sofre com ruído na força.',
      en: 'Two ways to compute the FRF from averages. H1 divides the cross spectrum by the force spectrum and is not hurt by noise on the response; H2 divides the response spectrum by the cross spectrum and is not hurt by noise on the force.',
    },
    reading: {
      pt: 'A FRF real fica entre H1 (abaixo) e H2 (acima). Se os dois diferem nos picos, há ruído na força.',
      en: 'The true FRF lies between H1 (below) and H2 (above). If they differ at the peaks, there is noise on the force.',
    },
    doc: 'system-analysis#e-estimadores',
  },
  {
    id: 'amortecimento', group: 'g-vibracao', refs: ['ewins2000'], unit: '%',
    term: { pt: 'Frequência natural e amortecimento', en: 'Natural frequency and damping' },
    what: {
      pt: 'Cada modo vibra numa frequência natural e perde energia num ritmo dado pelo fator de amortecimento ζ. Quanto menor ζ, mais alto e estreito o pico e mais longa a vibração depois de uma batida.',
      en: 'Each mode vibrates at a natural frequency and loses energy at a rate given by the damping ratio ζ. The smaller ζ, the higher and narrower the peak and the longer the ringing after a hit.',
    },
    reading: {
      pt: 'Estruturas metálicas soldadas: ζ abaixo de 1 %; com juntas e borrachas, alguns %. A largura de meia potência do pico vale 2ζ·fn.',
      en: 'Welded metal structures: ζ below 1 %; with joints and rubber, a few %. The half-power width of the peak is 2ζ·fn.',
    },
    doc: 'system-analysis#m-amortecimento',
  },
  {
    id: 'estabilizacao', group: 'g-vibracao', refs: ['peeters2004', 'guillaume2003'],
    term: { pt: 'Diagrama de estabilização', en: 'Stabilization diagram' },
    what: {
      pt: 'O mesmo ajuste é feito com modelos cada vez maiores; cada polo encontrado vira um ponto. Os modos físicos voltam na mesma frequência em ordem após ordem e formam colunas; os polos numéricos mudam de lugar.',
      en: 'The same fit is made with larger and larger models; each pole found becomes a dot. Physical modes come back at the same frequency order after order and form columns; numerical poles move around.',
    },
    reading: {
      pt: 's = estável em frequência, amortecimento e vetor. Escolha um polo em cada coluna de “s”.',
      en: 's = stable in frequency, damping and vector. Pick one pole in each column of “s”.',
    },
    doc: 'system-analysis#mdof-estabilizacao',
  },
  {
    id: 'mac', group: 'g-vibracao', refs: ['allemang2003'],
    term: { pt: 'MAC (critério de confiança modal)', en: 'MAC (modal assurance criterion)' },
    what: {
      pt: 'Compara duas formas modais, de 0 a 1, sem ligar para a escala: 1 é a mesma forma; 0, formas sem nada em comum.',
      en: 'Compares two mode shapes, from 0 to 1, whatever their scale: 1 is the same shape; 0, shapes with nothing in common.',
    },
    reading: {
      pt: 'Entre modos diferentes de uma mesma análise, espera-se MAC baixo (abaixo de 0,3). Um MAC alto entre dois modos sugere um modo repetido ou poucos pontos de medição.',
      en: 'Between different modes of one analysis, a low MAC is expected (below 0.3). A high MAC between two modes suggests a repeated mode or too few measurement points.',
    },
    doc: 'system-analysis#mdof-formas',
  },

  // ── Listening and tests with people ──────────────────────────────────────
  {
    id: 'binaural', group: 'g-escuta', refs: ['blauert1997'],
    term: { pt: 'Binaural e HRTF', en: 'Binaural and HRTF' },
    what: {
      pt: 'Binaural: com um sinal para cada orelha, como se ouve de verdade. A HRTF descreve como a cabeça e as orelhas mudam o som conforme a direção de onde ele vem; com ela, um fone dá a sensação de direção.',
      en: 'Binaural: with one signal for each ear, as we really hear. The HRTF describes how the head and ears change the sound depending on the direction it comes from; with it, headphones give the sense of direction.',
    },
    doc: 'audio-preparation#hrtf',
  },
  {
    id: 'auralizacao', group: 'g-escuta', refs: ['blauert1997', 'majdak2013'],
    term: { pt: 'Auralização', en: 'Auralization' },
    what: {
      pt: 'Ouvir como um som soaria num lugar que não é o da gravação: numa cozinha, num carro, com um ruído de fundo, num certo fone. É o que a Preparação de áudios faz.',
      en: 'Hearing how a sound would sound in a place other than where it was recorded: in a kitchen, in a car, with background noise, on given headphones. It is what Audio Preparation does.',
    },
    doc: 'audio-preparation#visao-geral',
  },
  {
    id: 'teste-juri', group: 'g-escuta', refs: ['kendall1940', 'bradley1952', 'osgood1957', 'silveira2024tese'],
    term: { pt: 'Teste de júri', en: 'Listening test (jury test)' },
    what: {
      pt: 'Pessoas ouvem os sons e dão sua opinião, de um jeito controlado. É a referência que as métricas tentam prever: uma métrica só é útil se concorda com o que as pessoas sentem.',
      en: 'People listen to the sounds and give their opinion in a controlled way. It is the reference the metrics try to predict: a metric is only useful if it agrees with what people feel.',
    },
    doc: 'listening-test#visao-geral',
  },
  {
    id: 'pareada', group: 'g-escuta', refs: ['bradley1952', 'kendall1940', 'hunter2004'],
    term: { pt: 'Comparação pareada', en: 'Paired comparison' },
    what: {
      pt: 'O avaliador ouve dois sons e escolhe um (por exemplo, o mais incômodo). Com todos os pares, sai uma escala de cada som. É simples para quem ouve e funciona bem até uns 10 sons.',
      en: 'The listener hears two sounds and picks one (the more annoying, for example). From all the pairs comes a scale for each sound. It is simple for the listener and works well up to about 10 sounds.',
    },
    doc: 'listening-test#metodos',
  },
  {
    id: 'diferencial-semantico', group: 'g-escuta', refs: ['osgood1957'],
    term: { pt: 'Diferencial semântico', en: 'Semantic differential' },
    what: {
      pt: 'O avaliador marca cada som entre pares de adjetivos opostos (agradável – desagradável, abafado – estridente...). Mostra por que um som incomoda, não só quanto. Os adjetivos precisam ser claros na língua de quem ouve.',
      en: 'The listener rates each sound between pairs of opposite adjectives (pleasant – unpleasant, muffled – shrill...). It shows why a sound annoys, not only how much. The adjectives must be clear in the listener’s language.',
    },
    doc: 'listening-test#metodos',
  },
]

/** The Portuguese words the glossary replaces: never in the Portuguese interface or Documentation. */
export const BANNED_PT = [/aspereza/i, /rugosidade/i]
