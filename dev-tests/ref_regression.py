# Reference values of dev-tests/test_stats.js (multiple regression) computed with statsmodels, outside the code under test.
# Not run in CI (statsmodels is not a dependency): pip install statsmodels && python dev-tests/ref_regression.py
import numpy as np, statsmodels.api as sm, json
from statsmodels.stats.outliers_influence import variance_inflation_factor as vif
N = [4.1, 6.3, 8.0, 5.2, 9.7, 7.4, 3.3, 11.2, 6.8, 10.1, 5.9, 8.8]
S = [1.2, 1.9, 1.5, 2.4, 1.7, 2.1, 1.1, 2.6, 1.4, 2.2, 2.0, 1.6]
R = [0.10, 0.35, 0.22, 0.18, 0.40, 0.12, 0.30, 0.25, 0.15, 0.33, 0.28, 0.20]
y = [2.1, 4.0, 4.4, 4.6, 6.3, 4.9, 1.9, 7.6, 3.6, 6.9, 4.8, 5.2]
X = sm.add_constant(np.column_stack([N, S, R]))
m = sm.OLS(y, X).fit()
h = m.get_influence().hat_matrix_diag
press = float(np.sum((m.resid / (1 - h)) ** 2))
sst = float(np.sum((np.array(y) - np.mean(y)) ** 2))
out = dict(params=m.params.tolist(), bse=m.bse.tolist(), t=m.tvalues.tolist(), p=m.pvalues.tolist(), ci=m.conf_int(0.05).tolist(),
  r2=m.rsquared, r2adj=m.rsquared_adj, F=m.fvalue, pF=m.f_pvalue, s=float(np.sqrt(m.scale)), press=press, q2=1-press/sst,
  rmsecv=float(np.sqrt(press/len(y))), vif=[vif(X, i) for i in (1,2,3)],
  beta=[m.params[i+1]*np.std(c, ddof=1)/np.std(y, ddof=1) for i, c in enumerate([N,S,R])])
m1 = sm.OLS(y, sm.add_constant(np.array(N))).fit()
out['single'] = dict(params=m1.params.tolist(), p=m1.pvalues.tolist(), r2=m1.rsquared)
print(json.dumps(out))
