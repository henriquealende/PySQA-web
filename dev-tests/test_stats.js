// Statistics of the Batch charts (utils/stats.ts): Pearson, Spearman with ties, least-squares line, R², pairwise correlation matrix, column ranks.
// The expected values are CONSTANTS computed once, independently of this code, with numpy/scipy (scipy.stats.pearsonr, spearmanr, linregress, rankdata,
// np.corrcoef); they are not produced by the module under test. Run: node dev-tests/test_stats.js
const { loadTs, check, close, done } = require('./ts_load')
const S = loadTs('utils/stats.ts')

// ── Pearson, Spearman, line ──
const x = [1.2, 2.3, 3.1, 4.8, 5.0, 6.7, 7.1, 8.9], y = [2.0, 2.9, 3.8, 5.5, 4.9, 7.8, 7.0, 9.9]
check('pearson (scipy 0.9851536068296012)', close(S.pearson(x, y), 0.9851536068296012, 1e-12), S.pearson(x, y))
check('spearman (scipy 0.9523809523809524)', close(S.spearman(x, y), 0.9523809523809524, 1e-12), S.spearman(x, y))
const fit = S.linearFit(x, y)
check('slope (scipy linregress 0.9991368261358584)', close(fit.slope, 0.9991368261358584, 1e-12), fit.slope)
check('intercept (0.5917187622609914)', close(fit.intercept, 0.5917187622609914, 1e-12), fit.intercept)
check('R2 (0.9705276290493724) = r squared', close(fit.r2, 0.9705276290493724, 1e-12) && close(fit.r2, S.pearson(x, y) ** 2, 1e-12), fit.r2)
check('fit n', fit.n === 8)

// ── Ties ──
const a = [3, 1, 2, 2, 5, 4, 4, 4, 9, 1], b = [1.5, 0.2, 0.9, 1.1, 3.0, 2.2, 2.0, 2.5, 6.1, 0.4]
const rk = S.ranks(a), refRk = [5.0, 1.5, 3.5, 3.5, 9.0, 7.0, 7.0, 7.0, 10.0, 1.5]
check('ranks with ties = scipy rankdata', rk.every((v, i) => v === refRk[i]), JSON.stringify(rk))
check('pearson with ties (0.9944181650598035)', close(S.pearson(a, b), 0.9944181650598035, 1e-12), S.pearson(a, b))
check('spearman with ties (0.9816498172140428)', close(S.spearman(a, b), 0.9816498172140428, 1e-12), S.spearman(a, b))

// ── Monotone but not linear: Spearman 1, Pearson < 1 ──
const u = [1, 2, 3, 4, 5, 6], v = [1, 4, 9, 16, 25, 36]
check('monotone: spearman = 1', close(S.spearman(u, v), 1, 1e-12))
check('monotone: pearson (0.978917263677818)', close(S.pearson(u, v), 0.978917263677818, 1e-12), S.pearson(u, v))
const f2 = S.linearFit(u, v)
check('fit y=x^2: slope 7, intercept -28/3', close(f2.slope, 7, 1e-12) && close(f2.intercept, -9.333333333333337, 1e-12))

// ── Degenerate input ──
check('constant variable: no correlation', S.pearson([1, 1, 1], [1, 2, 3]) === null && S.spearman([1, 2, 3], [5, 5, 5]) === null)
check('constant x: no line', S.linearFit([2, 2, 2], [1, 2, 3]) === null)
check('fewer than two points: nothing', S.pearson([1], [1]) === null && S.linearFit([1], [1]) === null && S.pearson([], []) === null)
const flat = S.linearFit([1, 2, 3], [4, 4, 4])
check('constant y fitted exactly: R2 = 1, slope 0', flat.slope === 0 && flat.r2 === 1)
check('perfect negative line: r = -1', close(S.pearson([1, 2, 3, 4], [8, 6, 4, 2]), -1, 1e-12))

// ── p-values and confidence intervals ──
// Constants from a one-off scipy script (scipy.stats.pearsonr(...).pvalue and .confidence_interval(0.95), spearmanr(...).pvalue, 2*t.sf(|t|, df)).
// Spearman's p in scipy is the same t approximation used here.
const relClose = (a, b, tol) => Math.abs(a - b) <= tol * Math.abs(b)
for (const [t, df, ref] of [[0.5, 1, 0.7048327646991335], [2.0, 5, 0.10193947882985835], [-1.3, 10, 0.2227658172068446], [3.5, 30, 0.0014768074376442532], [10, 3, 0.0021283990584141503], [0.1, 2, 0.9294654384141402]])
  check(`two-sided t p (t=${t}, df=${df}) = scipy ${ref}`, relClose(S.tTwoSidedP(t, df), ref, 1e-9), S.tTwoSidedP(t, df))
const tp = S.correlationTest(S.pearson(x, y), x.length, 'pearson')
check('pearson p (scipy 8.090111318318679e-06)', relClose(tp.p, 8.090111318318679e-06, 1e-8), tp.p)
check('pearson CI (scipy 0.9172362285685758, 0.9974120451237696)', close(tp.ci[0], 0.9172362285685758, 1e-8) && close(tp.ci[1], 0.9974120451237696, 1e-8), tp.ci)
const sp = S.correlationTest(S.spearman(x, y), x.length, 'spearman')
check('spearman p (scipy 0.000260400024387251)', relClose(sp.p, 0.000260400024387251, 1e-8), sp.p)
check('spearman has no CI', sp.ci === null)
const tt = S.correlationTest(S.pearson(a, b), a.length, 'pearson')
check('pearson with ties p (4.218655328732482e-09)', relClose(tt.p, 4.218655328732482e-09, 1e-7), tt.p)
check('pearson with ties CI (0.9756710541807072, 0.9987286453373666)', close(tt.ci[0], 0.9756710541807072, 1e-8) && close(tt.ci[1], 0.9987286453373666, 1e-8), tt.ci)
check('spearman with ties p (4.852260132613185e-07)', relClose(S.correlationTest(S.spearman(a, b), a.length, 'spearman').p, 4.852260132613185e-07, 1e-7))
const uv = S.correlationTest(S.pearson(u, v), u.length, 'pearson')
check('u/v p (0.0006620372102587688) and CI (0.8141915890220783, 0.9977860620814323)', relClose(uv.p, 0.0006620372102587688, 1e-8) && close(uv.ci[0], 0.8141915890220783, 1e-8) && close(uv.ci[1], 0.9977860620814323, 1e-8))
const wx = [1, 2, 3, 4, 5, 6, 7], wy = [3, 1, 4, 1, 5, 9, 2]
const wk = S.correlationTest(S.pearson(wx, wy), 7, 'pearson')
check('weak correlation: p 0.3963884814333045, CI (-0.520032596174709, 0.8817502956105201)', close(wk.p, 0.3963884814333045, 1e-9) && close(wk.ci[0], -0.520032596174709, 1e-8) && close(wk.ci[1], 0.8817502956105201, 1e-8), wk)
check('weak spearman p (0.477885479739931)', close(S.correlationTest(S.spearman(wx, wy), 7, 'spearman').p, 0.477885479739931, 1e-9))
check('n < 3: no test; r = 1: p = 0', S.correlationTest(0.5, 2) === null && S.correlationTest(null, 10) === null && S.correlationTest(1, 5).p === 0)
check('n = 3: p only, no CI', S.correlationTest(0.9, 3).ci === null && S.correlationTest(0.9, 3).p > 0)
check('incomplete beta symmetry I_x(a,b) = 1 - I_(1-x)(b,a)', close(S.incompleteBeta(0.3, 2.5, 4), 1 - S.incompleteBeta(0.7, 4, 2.5), 1e-12))
check('Bonferroni: 0.05 / 10 = 0.005', close(S.bonferroniAlpha(10), 0.005, 1e-15))
check('formatP', S.formatP(0.00004) === '< 0.001' && S.formatP(0.0456) === '0.046')

// ── Matrix (np.corrcoef and scipy.stats.spearmanr of a 6 x 4 table) ──
const M = [[12.041, 14.889, 6.254, 0.716], [9.547, 19.569, -1.06, 0.884], [9.135, 26.646, 5.677, 0.824], [9.719, 18.664, 1.835, 0.805], [10.482, 19.523, 7.873, 0.9], [10.024, 23.092, 6.635, 0.747]]
const cols = [0, 1, 2, 3].map(j => M.map(r => r[j]))
const P = [[1.0, -0.7799522630213285, 0.42547831271859, -0.525315616140523], [-0.7799522630213286, 1.0, 0.14125582226298666, 0.20725552868593913],
           [0.42547831271858993, 0.14125582226298666, 1.0, -0.30351362524018327], [-0.525315616140523, 0.20725552868593913, -0.30351362524018327, 1.0]]
const R = [[1.0, -0.7142857142857143, 0.6571428571428573, -0.3714285714285715], [-0.7142857142857143, 1.0, -0.028571428571428574, 0.3142857142857143],
           [0.6571428571428573, -0.028571428571428574, 1.0, -0.028571428571428574], [-0.3714285714285715, 0.3142857142857143, -0.028571428571428574, 1.0]]
const cp = S.correlationMatrix(cols, 'pearson'), cs = S.correlationMatrix(cols, 'spearman')
let okP = true, okS = true, okSym = true
for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
  okP = okP && close(cp.r[i][j], P[i][j], 1e-12); okS = okS && close(cs.r[i][j], R[i][j], 1e-12); okSym = okSym && cp.r[i][j] === cp.r[j][i] && cp.n[i][j] === 6
}
check('matrix Pearson = np.corrcoef', okP); check('matrix Spearman = scipy spearmanr', okS); check('matrix symmetric, n = 6 everywhere', okSym)

// ── Missing values: each pair uses the rows where both exist (scipy on the subset: 0.9843767433897878 and 1.0; full pair -0.9293075293531273 / -0.942857142857143) ──
const ca = [1, 2, 3, 4, 5, 6.5], cb = [2.1, null, 2.9, 4.2, null, 6.0], cc = [5, 3, 4, 2, 1, 0.5]
const mp = S.correlationMatrix([ca, cb, cc], 'pearson'), ms = S.correlationMatrix([ca, cb, cc], 'spearman')
check('pairwise: n of a-b is 4, of a-c is 6', mp.n[0][1] === 4 && mp.n[0][2] === 6 && mp.n[1][1] === 4)
check('pairwise Pearson a-b on 4 rows (0.9843767433897878)', close(mp.r[0][1], 0.9843767433897878, 1e-12), mp.r[0][1])
check('pairwise Spearman a-b on 4 rows (1.0)', close(ms.r[0][1], 1, 1e-12))
check('pairwise a-c (-0.9293075293531273 / -0.942857142857143)', close(mp.r[0][2], -0.9293075293531273, 1e-12) && close(ms.r[0][2], -0.942857142857143, 1e-12))
check('constant column gives null, diagonal too', S.correlationMatrix([[1, 1, 1], [1, 2, 3]], 'pearson').r[0][0] === null && S.correlationMatrix([[1, 1, 1], [1, 2, 3]], 'pearson').r[0][1] === null)

// ── Ranking of a table column (competition ranking, missing has none) ──
const col = [0.5, 2.0, null, 2.0, 1.0]
check('rank descending: 1 = highest, ties share, 1 2 2 4 pattern', JSON.stringify(S.rankColumn(col, true)) === JSON.stringify([4, 1, null, 1, 3]), JSON.stringify(S.rankColumn(col, true)))
check('rank ascending', JSON.stringify(S.rankColumn(col, false)) === JSON.stringify([1, 3, null, 3, 2]), JSON.stringify(S.rankColumn(col, false)))
check('rank competition after a tie (1 1 3)', JSON.stringify(S.rankColumn([5, 5, 1], true)) === JSON.stringify([1, 1, 3]))

// ── Multiple linear regression (utils/regression.ts) ──
// Reference: statsmodels 0.14 OLS on the data below (params, bse, tvalues, pvalues, conf_int, rsquared(_adj), fvalue, f_pvalue, sqrt(scale)),
// PRESS from get_influence().hat_matrix_diag, VIF from variance_inflation_factor with the constant: dev-tests/ref_regression.py.
{
  const G = loadTs('utils/regression.ts')
  const N = [4.1, 6.3, 8.0, 5.2, 9.7, 7.4, 3.3, 11.2, 6.8, 10.1, 5.9, 8.8]
  const Sh = [1.2, 1.9, 1.5, 2.4, 1.7, 2.1, 1.1, 2.6, 1.4, 2.2, 2.0, 1.6]
  const R = [0.10, 0.35, 0.22, 0.18, 0.40, 0.12, 0.30, 0.25, 0.15, 0.33, 0.28, 0.20]
  const Y = [2.1, 4.0, 4.4, 4.6, 6.3, 4.9, 1.9, 7.6, 3.6, 6.9, 4.8, 5.2]
  const ref = {"params": [-1.859530757988809, 0.4782758000280883, 1.451535234049988, 1.9450399564385004], "bse": [0.39902926205150574, 0.04539613748791255, 0.22463279662235358, 0.9935695253987787], "t": [-4.660136322906527, 10.535605593216756, 6.461813483497108, 1.9576284363772527], "p": [0.0016231621938319343, 5.742104465168513e-06, 0.00019584521694681703, 0.08597265678420261], "ci": [[-2.779693886347048, -0.93936762963057], [0.3735921192586651, 0.5829594807975115], [0.9335310761363643, 1.969539391963612], [-0.34613547774392384, 4.236215390620925]], "r2": 0.9784270162226415, "r2adj": 0.9703371473061321, "F": 120.94473054141967, "pF": 5.283971036989486e-07, "s": 0.2960827006757243, "press": 1.4687576400504678, "q2": 0.9548202002496587, "rmsecv": 0.3498520687436415, "vif": [1.5366256464833359, 1.409738631818327, 1.112570146882996], "beta": [0.6781935542522182, 0.3984133054237139, 0.10722698164955173], "single": {"params": [-0.0337914329423743, 0.6532891381947982], "p": [0.9588287260865079, 1.5055745149972303e-05], "r2": 0.858146384293001}}
  const m = G.ols(Y, [N, Sh, R], ['N', 'S', 'R'])
  const rel = (a, b, tol) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b))
  check('OLS: coefficients (statsmodels)', m.terms.every((t, i) => rel(t.coef, ref.params[i], 1e-9)), JSON.stringify(m.terms.map(t => t.coef)))
  check('OLS: standard errors', m.terms.every((t, i) => rel(t.se, ref.bse[i], 1e-9)))
  check('OLS: t values', m.terms.every((t, i) => rel(t.t, ref.t[i], 1e-9)))
  check('OLS: p values', m.terms.every((t, i) => Math.abs(t.p - ref.p[i]) <= 1e-9 + 1e-6 * ref.p[i]), JSON.stringify(m.terms.map(t => t.p)))
  check('OLS: 95 % intervals', m.terms.every((t, i) => rel(t.ci[0], ref.ci[i][0], 1e-8) && rel(t.ci[1], ref.ci[i][1], 1e-8)))
  check('OLS: R² and adjusted R²', rel(m.r2, ref.r2, 1e-12) && rel(m.r2adj, ref.r2adj, 1e-12))
  check('OLS: F and its p', rel(m.F, ref.F, 1e-9) && Math.abs(m.pF - ref.pF) <= 1e-6 * ref.pF, `${m.F} ${m.pF}`)
  check('OLS: residual standard error', rel(m.s, ref.s, 1e-10))
  check('OLS: PRESS, Q² and cross-validated RMSE', rel(m.press, ref.press, 1e-9) && rel(m.q2, ref.q2, 1e-9) && rel(m.rmseCv, ref.rmsecv, 1e-9))
  check('OLS: VIF', m.terms.slice(1).every((t, i) => rel(t.vif, ref.vif[i], 1e-9)), JSON.stringify(m.terms.map(t => t.vif)))
  check('OLS: standardised coefficients', m.terms.slice(1).every((t, i) => rel(t.beta, ref.beta[i], 1e-9)))
  const loo0 = G.ols(Y.slice(1), [N.slice(1), Sh.slice(1), R.slice(1)], ['N', 'S', 'R'])
  const pred0 = loo0.terms[0].coef + loo0.terms[1].coef * N[0] + loo0.terms[2].coef * Sh[0] + loo0.terms[3].coef * R[0]
  check('OLS: leave-one-out prediction equals a refit without that row', rel(m.loo[0], pred0, 1e-9), `${m.loo[0]} ${pred0}`)
  const one = G.ols(Y, [N], ['N'])
  check('OLS: one predictor (statsmodels)', rel(one.terms[1].coef, ref.single.params[1], 1e-10) && rel(one.r2, ref.single.r2, 1e-12) && Math.abs(one.terms[1].p - ref.single.p[1]) <= 1e-6 * ref.single.p[1] && one.terms[1].vif === null)
  check('OLS: one predictor = linearFit', rel(one.terms[1].coef, S.linearFit(N, Y).slope, 1e-12))
  const gap = G.ols([...Y, null], [[...N, 5], [...Sh, 1], [...R, 0.2]], ['N', 'S', 'R'])
  check('OLS: a row with a missing value is left out', gap.n === 12 && rel(gap.terms[1].coef, ref.params[1], 1e-12) && gap.used.length === 12)
  check('OLS: too few rows (n < k + 2)', G.ols([1, 2, 3, 4], [[1, 2, 3, 5], [2, 1, 4, 3], [0, 1, 0, 1]], ['a', 'b', 'c']).error === 'few')
  check('OLS: collinear predictors', G.ols(Y, [N, N.map(v => 2 * v + 1)], ['a', 'b']).error === 'collinear')
  check('OLS: constant predictor', G.ols(Y, [N.map(() => 3)], ['a']).error === 'constant')
  check('F upper tail: F(1, 10) = t² gives the t p-value', rel(G.fUpperP(2.5 ** 2, 1, 10), S.tTwoSidedP(2.5, 10), 1e-12))
  check('tQuantile now in utils/stats (scipy t.ppf(0.975, 8) = 2.306004135204166)', rel(S.tQuantile(0.95, 8), 2.306004135204166, 1e-9))
}

done()
