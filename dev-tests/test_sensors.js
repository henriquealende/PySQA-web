// The sensor library (#401): reading what comes from outside, dates of validity, units, what fits a channel, the copy a
// file keeps, CSV. Run: node dev-tests/test_sensors.js
const fs = require('fs'), path = require('path')
const { loadTs, check, close, done } = require('./ts_load')
const S = loadTs('utils/sensors.ts')
const P = loadTs('utils/project.ts')

const mic = { id: 's-abc1', name: 'Mic 1', kind: 'microphone', maker: 'Maker', model: 'X1', serial: '0042', sensitivity: 47.9, unit: 'mV/Pa', fsVoltage: 1, calibratedOn: '2026-01-31', validityMonths: 12 }

// ── hostile input ──
check('a sensor is read as it is', JSON.stringify(S.parseSensor(mic)) === JSON.stringify(mic))
for (const [what, bad] of Object.entries({
  'no name': { name: '  ' }, 'unknown kind': { kind: 'x' }, 'unknown unit': { unit: 'mV/g' }, 'unit of another kind': { unit: 'mV/N' },
  'zero': { sensitivity: 0 }, 'negative': { sensitivity: -4 }, 'NaN': { sensitivity: NaN }, 'Infinity': { sensitivity: Infinity },
  'text number': { sensitivity: '50' }, 'full scale': { fsVoltage: 0 }, 'no id': { id: '' }, 'id with a slash': { id: '../x' },
})) check(`refused: ${what}`, S.parseSensor({ ...mic, ...bad }) === null)
check('not an object', S.parseSensor(null) === null && S.parseSensor('x') === null && S.parseSensor([mic]) === null)
const rough = S.parseSensor({ ...mic, name: 'a'.repeat(500), serial: 'x\u0000\u202ey\n', calibratedOn: '2026-02-30', validityMonths: -1, extra: '<img>' })
check('long text is cut, control characters go, a bad date and validity become "not said", nothing extra is kept',
  rough.name.length === 80 && rough.serial === 'x  y' && rough.calibratedOn === '' && rough.validityMonths === null && !('extra' in rough))
check('the account item: bad entries and repeated ids are left out', S.readSensors(S.sensorsPayload([mic, { ...mic, name: 'again' }, { ...mic, id: 's-2', sensitivity: -1 }])).length === 1)
check('another payload is not a list of sensors', S.readSensors({ format: 'x' }) === null && S.readSensors(null) === null && S.readSensors({ format: 'pysqa-sensors', version: 2, sensors: [] }) === null)

// ── dates ──
check('31 January + 1 month is the end of February', S.addMonths('2026-01-31', 1) === '2026-02-28' && S.addMonths('2028-01-31', 1) === '2028-02-29')
check('end of months and years', S.addMonths('2026-08-31', 1) === '2026-09-30' && S.addMonths('2026-12-15', 2) === '2027-02-15' && S.addMonths('2024-02-29', 12) === '2025-02-28')
const e = (today) => S.expiryOf({ calibratedOn: '2026-01-31', validityMonths: 1 }, today)
check('valid on the last day, expired the day after', e('2026-02-28').state === 'soon' && e('2026-02-28').days === 0 && e('2026-03-01').state === 'expired')
check('soon from 30 days before', e('2026-01-29').days === 30 && e('2026-01-29').state === 'soon' && e('2026-01-28').state === 'ok')
check('no date or no validity: nothing is said', S.expiryOf({ calibratedOn: '', validityMonths: 12 }).state === 'none' && S.expiryOf({ calibratedOn: '2026-01-01', validityMonths: null }).state === 'none')
for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/Sao_Paulo']) {
  process.env.TZ = tz
  check(`a date keeps its day in ${tz}`, S.dateText('2026-03-01', 'pt-BR') === '01/03/2026' && S.todayText(new Date(2026, 2, 1, 0, 5)) === '2026-03-01')
}

// ── units and what fits where ──
const g = S.fromInputUnit(100, 'mV/g')
check('mV/g is converted with g = 9.80665', g.unit === 'mV/(m/s2)' && g.value === 100 / 9.80665)
const acc = { unit: 'mV/(m/s2)' }, ham = { unit: 'mV/N' }
check('an accelerometer or a hammer never calibrates a pressure channel', !S.fits(acc, ['pressure']) && !S.fits(ham, ['pressure']) && S.fits(mic, ['pressure']))
check('System Analysis: a force for the input', S.channelQuantities('input', 'acceleration').join() === 'force')
check('System Analysis: the output follows "The response is"', S.channelQuantities('output', 'acceleration').join() === 'acceleration'
  && S.channelQuantities('output', 'none').join() === 'acceleration,pressure' && S.channelQuantities('output', 'velocity').length === 0)
const cals = { f: { sensitivity: 2.25, unit: 'mV/N', fs_voltage: 1 }, a: { sensitivity: 10, unit: 'mV/(m/s2)', fs_voltage: 1 } }
check('only what fits its role now is sent', Object.keys(S.usableCalibration(cals, ['f'], ['a'], 'acceleration')).join() === 'f,a'
  && Object.keys(S.usableCalibration(cals, ['a'], ['f'], 'acceleration')).length === 0 && Object.keys(S.usableCalibration(cals, ['f'], ['a'], 'velocity')).join() === 'f'
  && Object.keys(S.usableCalibration(undefined, ['f'], ['a'], 'none')).length === 0)
check('a channel in physical units is not offered', S.canCalibrate({ kind: 'time', unit: '' }) && S.canCalibrate({ kind: 'time', unit: 'V' }) && !S.canCalibrate({ kind: 'time', unit: 'N' }) && !S.canCalibrate({ kind: 'frf', unit: '' }))

for (const n of ['Força (N)', 'run · Acel. 1 (m/s²)', 'a [kN]', 'b (m/s^2) ', 'c (g)', 'd [mm]', 'e (kPa)', 'f ( lbf )', 'v (m/s)', 'p (Pa)'])
  check(`not offered: ${n}`, S.nameHasPhysicalUnit(n) && !S.canCalibrate({ kind: 'time', unit: '', name: n }))
for (const n of ['Ponto (1)', 'Acel (V)', 'Acel [volts]', 'run (2) · ch1', 'Newton N', '(N) antes do nome', 'x (N]', 'hit (in)', 'plain'])
  check(`still offered: ${n}`, !S.nameHasPhysicalUnit(n) && S.canCalibrate({ kind: 'time', unit: '', name: n }))
const py = fs.readFileSync(path.join(__dirname, '..', 'backend', 'services', 'frf_service.py'), 'utf8').match(/_PHYSICAL_UNITS = frozenset\(\(([\s\S]*?)\)\)/)[1]
check('the server refuses the same units', JSON.stringify([...py.matchAll(/"([^"]+)"/g)].map((m) => m[1])) === JSON.stringify(S.PHYSICAL_UNITS))

// ── the copy a file keeps ──
const uses = S.useOfChoice(mic, 47.9, 1)
check('choosing keeps a copy, without the id of the list', uses.length === 1 && uses[0].sensor.serial === '0042' && !('id' in uses[0].sensor))
check('the number that goes on is the sensor number itself (bit for bit, also through the text field)', uses[0].file.sensitivityMvPa === mic.sensitivity && parseFloat(String(mic.sensitivity)) === mic.sensitivity && parseFloat(String(g.value)) === g.value)
check('another typed value or full scale keeps no sensor', S.useOfChoice(mic, 48, 1).length === 0 && S.useOfChoice(mic, 47.9, 2).length === 0 && S.useOfChoice(null, 47.9, 1).length === 0 && S.useOfChoice({ ...mic, unit: 'mV/N' }, 47.9, 1).length === 0)
check('a new calibration of the file drops the sensor', S.currentUses(uses, 47.9, 1).length === 1 && S.currentUses(uses, 50, 1).length === 0 && S.currentUses(uses, null).length === 0 && S.currentUses(uses, 47.9, 2).length === 0)
const edited = { ...mic, sensitivity: 60 }
check('editing the sensor later does not change the copy', uses[0].sensor.sensitivity === 47.9 && edited.sensitivity === 60)
check('a recording: only the sensor whose values were used', S.sensorOfMic(1000 / 47.9, mic) !== null && S.sensorOfMic(1000 / 50, mic) === null && S.sensorOfMic(null, mic) === null && S.sensorOfMic(2000 / 47.9, { ...mic, fsVoltage: 2 }) !== null)
check('uses read back are checked', S.parseUses([...uses, { sensor: mic, file: { sensitivityMvPa: -1, fsVoltage: 1 } }, { sensor: { ...mic, unit: 'mV/N', kind: 'hammer' }, file: uses[0].file }, 'x', null]).length === 1 && S.parseUses('x').length === 0)

// ── the project file ──
const current = { spectrogram: {}, spectrum: {}, envelope: {} }
const project = (file) => {
  const made = loadTs('utils/analysisConfig.ts')
  const cfg = JSON.parse(JSON.stringify(made.buildConfig({ files: [], calibrations: {}, sections: {}, selectedId: null, compareIds: [], deltaMode: false, fieldType: 'free', precision: 'exact', octaveWeighting: 'Z', loudnessMethod: 'timevarying', batchStats: {}, spectrogramParams: {}, spectrumParams: {}, envelopeParams: {}, batchMetrics: [], batchAnnoyance: [], batchLimits: {}, batchModels: [], viewMode: 'normal', metricKey: 'none', channelSel: {} })))
  return P.parseProject(JSON.stringify({ app: cfg.app, kind: P.PROJECT_KIND, format: P.PROJECT_FORMAT, config: cfg, files: [file] }), current).files[0]
}
const file = { audioId: 'abcdefgh', name: 'a.wav', kind: 'upload', seq: 1, parents: [], calibration: { sensitivityMvPa: 47.9, fsVoltage: 1 } }
check('a project keeps the sensor of a file', project({ ...file, sensors: uses }).sensors?.[0].sensor.serial === '0042')
check('an older project, without sensors, opens', !('sensors' in project(file)))
check('a sensor that does not match the calibration of the file, or is broken, is dropped',
  !('sensors' in project({ ...file, calibration: { sensitivityMvPa: 50, fsVoltage: 1 }, sensors: uses })) && !('sensors' in project({ ...file, sensors: [{ sensor: { name: 1 } }] })) && !('sensors' in project({ ...file, sensors: {} })))

// ── text for the exports ──
const words = { kind: (k) => ({ microphone: 'Microfone' })[k] ?? k, serial: 'número de série', calibratedOn: 'calibrado em', validity: (n) => `validade de ${n} meses` }
const line = S.sensorLine({ ...mic, name: '=HYPERLINK("x")' }, words)
check('the metadata line names the sensor and never starts like a formula', line.startsWith('Microfone: =HYPERLINK') && line.includes('número de série 0042') && line.includes('47.9 mV/Pa') && line.includes('calibrado em 2026-01-31'))

// ── CSV ──
const list = [S.snapshotOf(mic), S.snapshotOf({ ...mic, name: '=1+1', serial: '-7', maker: 'a,b;"c"', model: '@x', kind: 'accelerometer', unit: 'mV/(m/s2)', sensitivity: g.value, calibratedOn: '', validityMonths: null })]
const csv = S.sensorsCsv(list)
const back = S.parseSensorsCsv('\ufeff' + csv)
check('CSV round trip', !back.error && back.rejected.length === 0 && JSON.stringify(back.sensors) === JSON.stringify(list), JSON.stringify(back.sensors))
check('CSV: no cell is run as a formula', S.csvRows(csv, ',').slice(1).flat().every((c) => !/^[=+\-@\t\r]/.test(c)))
const br = S.parseSensorsCsv('name;kind;sensitivity;unit\r\nM;Microphone;47,9;mV/Pa\r\nA;accelerometer;100;mV/g\r\nB;accelerometer;1;mV/(m/s²)\r\n')
check('CSV of a spreadsheet: semicolons, decimal commas, mV/g, mV/(m/s²)', br.sensors.length === 3 && br.sensors[0].sensitivity === 47.9 && br.sensors[1].sensitivity === 100 / 9.80665 && br.sensors[0].fsVoltage === 1)
const some = S.parseSensorsCsv('name,kind,sensitivity,unit,calibration_date,validity_months\nok,hammer,2.25,mV/N,,\n,hammer,2,mV/N,,\nx,microphone,2,mV/N,,\ny,microphone,abc,mV/Pa,,\nz,microphone,5,mV/Pa,31/01/2026,\nw,microphone,5,mV/Pa,,1.5\n')
check('CSV: bad lines are left out and named', some.sensors.length === 1 && some.rejected.join() === '3,4,5,6,7', some.rejected.join())
check('CSV: no header, or too large', S.parseSensorsCsv('a,b\n1,2').error === 'header' && S.parseSensorsCsv('x'.repeat(S.MAX_CSV_BYTES + 1)).error === 'size')
check('CSV: no more than the limit of sensors', S.parseSensorsCsv('name,kind,sensitivity,unit\n' + 'm,microphone,5,mV/Pa\n'.repeat(250)).sensors.length === S.MAX_SENSORS)
let n = 0
const merged = S.mergeSensors([mic], [{ ...S.snapshotOf(mic), sensitivity: 50 }, { ...S.snapshotOf(mic), serial: '0043' }], () => `new-${++n}`)
check('import: same kind, name and serial replaces; another is added', merged.updated === 1 && merged.added === 1 && merged.list[0].id === mic.id && merged.list[0].sensitivity === 50 && merged.list[1].id === 'new-1')

// ── texts and wiring ──
const src = (p) => fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', p), 'utf8')
const keys = (lang) => [...src(`i18n/locales/${lang}/sensors.ts`).matchAll(/^\s+'([^']+)':/gm)].map((m) => m[1])
check('PT and EN have the same texts', keys('pt').join() === keys('en').join())
const exportApi = src('api/exportApi.ts'), provenance = src('api/provenance.ts')
check('every export that carries metadata carries the sensors', exportApi.includes('withSensors(audioIds, meta)') && provenance.includes('withSensors(audioIds, meta)'))
check("100 mV/g = 10.197 mV/(m/s2)", close(g.value, 10.19716213, 1e-7))
const server = fs.readFileSync(path.join(__dirname, '..', 'backend', 'accounts', 'sensors.py'), 'utf8')
check('the server has the same limits, format and units', server.includes(`MAX_SENSORS = ${S.MAX_SENSORS}\n`) && server.includes(`MAX_TEXT = ${S.MAX_NAME}\n`)
  && server.includes(`MAX_VALIDITY_MONTHS = ${S.MAX_VALIDITY_MONTHS}\n`) && server.includes(`FORMAT = "${S.SENSORS_FORMAT}"`) && S.SENSOR_UNITS.every((u) => server.includes(`"${u}"`)))
done()
