// Time-frequency cursors of the spectrogram (issue #55): components/plot/TfCursorBar.tsx.
export default {
  'tfc.title': 'Cursors',
  'tfc.place': 'Next click on the spectrogram places cursor {n}',
  'tfc.empty': 'click the chart',
  'tfc.outside': 'outside this file',
  'tfc.hint': 'Click the spectrogram to mark a point; the second click marks cursor 2.',
  'tfc.oct': 'oct.',
  'tfc.clear': 'Remove the cursors',
  'tfc.file': 'File',
  'tfc.tip': 'Each click marks a cursor, alternating between 1 and 2 (the buttons choose which comes next). A cursor reads the spectrogram cell: time and frequency of the cell centre and its level, in the chart unit. Δ is cursor 2 minus cursor 1 (time, frequency, interval in octaves and level). With compared files the cursors stay at the same time and frequency when you switch files, and the table shows the level of every file at those points (each with its own section and calibration).',
}
