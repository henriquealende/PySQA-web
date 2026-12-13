# -*- coding: utf-8 -*-
"""Roughness ECMA-418-2:2025 (Sottek Hearing Model): same maths as `sottek_hearing_model.shm_roughness_ecma`,
reorganised to need far less memory. Results must match the package (see dev-tests/bench_ecma.py and
dev-tests/test_roughness_lean.py).

Derived from sottek_hearing_model (https://github.com/acoustics-code-salford/sottek-hearing-model), developed within
the RefMap project (www.refmap.eu).
Original copyright (C) Mike JB Lotinga, University of Salford (AGPL-3.0-only).
Modified in December 2026 by Henrique Alende da Silveira for PySQA Web. Copyright (C) 2026 Henrique Alende da Silveira and the PySQA Web contributors.
Licensed under the GNU Affero General Public License v3.0 (see LICENSE), WITHOUT ANY WARRANTY.

The standard's stages are unchanged (the per-band and per-block helpers are the package's own functions); only the
organisation of the computation differs (issue #46):

  * the 53 auditory filters run band by band, inside the envelope extraction: the package kept all 53 filtered
    signals (53 x the signal) at once;
  * the modulation spectra (Equation 66) are computed one band at a time and written over the envelope buffer, the
    noise reduction (Section 7.1.4) and the weighting (Equation 69) reuse one second buffer, instead of the package's
    half a dozen full-size temporaries (windowed copy, masks, broadcast scalings, complex FFT of every band at once);
  * the envelopes (Section 7.1.2: Hilbert envelope, then every 32nd sample) come from a real FFT of each block folded
    into 512 bins and a 512-point inverse FFT, which gives exactly those samples (the package ran the full 16384-point
    inverse FFT and dropped 31 samples in 32); the result differs from the package only by rounding (about 1e-13);
  * the peak picking and the fundamental-rate estimation call the package's functions in plain loops (one thread
    gains nothing on these small calls and thousands of futures cost memory).

The memory left grows with the duration through arrays of about 2 x 512 x (duration / 85 ms) x 53 values (about
5 MB per second of audio) instead of about 110 MB per second.
"""
import numpy as np
from scipy.fft import fft, ifft, rfft
from scipy.interpolate import PchipInterpolator
from scipy.signal import hilbert, lfilter, windows
from sottek_hearing_model.shm_roughness_ecma import shm_fundamental_mod_rate, shm_spectral_weight
from sottek_hearing_model.shm_subs import (shm_basis_loudness, shm_dimensional, shm_downsample, shm_in_check,
                                           shm_mod_lowpass, shm_mod_weight, shm_outmid_ear_filter, shm_pre_proc,
                                           shm_resample, shm_signal_segment, shm_signal_segment_blocks)

from .auditory_filterbank import filter_coefficients
from .tonality_exact import thread_count


def _band_signal(signal, z):
    """Band z of the auditory filter bank (Section 5.1.4.2), as `shm_auditory_filtbank` gives it."""
    b_m, a_m = filter_coefficients(z)
    return 2 * np.real(lfilter(b_m, a_m, signal, axis=0))


def _decimated_envelope(blocks, downsample):
    """``shm_downsample(abs(hilbert(blocks, axis=0)), downsample)`` without the full-length inverse FFT.

    Only every ``downsample``-th sample of the analytic signal is kept, and those samples are the inverse FFT of the
    analytic spectrum folded into ``n / downsample`` bins (aliasing in frequency = sampling in time), divided by
    ``downsample``. The forward transform is a real FFT (the analytic spectrum is zero above n/2).
    """
    n = blocks.shape[0]
    if n % (2 * downsample) or n < 2 * downsample:
        return shm_downsample(np.abs(hilbert(blocks, axis=0)), downsample=downsample)
    m = n // downsample
    spec = rfft(blocks, axis=0)                     # bins 0 ... n/2
    spec[1:n // 2] *= 2                             # analytic signal: positive frequencies doubled, DC and n/2 kept
    folded = spec[:n // 2].reshape(downsample // 2, m, -1).sum(axis=0)
    folded[0] += spec[n // 2]                       # bin n/2 folds onto bin 0
    return np.abs(ifft(folded, axis=0)) / downsample


def _envelopes(z_band, block_size, overlap, i_start, band_centre_freq, pn_omz_band, downsample=32):
    """`sottek_hearing_model.shm_roughness_ecma.shm_envelopes`, with the envelope of `_decimated_envelope`."""
    pn_lz, l_blocks_out = shm_signal_segment(pn_omz_band, block_size=block_size, overlap=overlap, i_start=i_start,
                                             end_shrink=True)
    band_envelopes = _decimated_envelope(pn_lz, downsample)
    _, band_basis_loudness, _ = shm_basis_loudness(signal_segmented=pn_lz, band_centre_freq=band_centre_freq)
    return z_band, l_blocks_out, band_basis_loudness, band_envelopes


def shm_roughness_ecma(p, samp_rate_in, axis=0, soundfield='free_frontal', wait_bar=False, out_plot=False,
                       binaural=True):
    """Same interface and output dictionary as `sottek_hearing_model.shm_roughness_ecma` (no plotting)."""
    p, chans_in, chans = shm_in_check(p, samp_rate_in, axis, soundfield, wait_bar, False, binaural)
    chans_out = 3 if (chans_in > 1 and binaural) else chans_in

    signal_t = p.shape[0] / samp_rate_in
    samp_rate48k = 48e3
    delta_freq0, c, dz = 81.9289, 0.1618, 0.5
    half_bark = np.arange(0.5, 27, dz)
    n_bands = len(half_bark)
    band_centre_freqs = (delta_freq0 / c) * np.sinh(c * half_bark)

    overlap = 0.75
    block_size = 16384
    hop_size = int(((1 - overlap) * block_size))
    downsample = 32
    samp_rate1500 = samp_rate48k / downsample
    block_size1500 = int(block_size / downsample)
    res_dft1500 = samp_rate1500 / block_size1500

    error_correction = np.array([0.0000, 0.0457, 0.0907, 0.1346, 0.1765, 0.2157, 0.2515, 0.2828, 0.3084, 0.3269,
                                 0.3364, 0.3348, 0.3188, 0.2844, 0.2259, 0.1351, 0.0000])
    error_correction = np.hstack((error_correction, np.flip(-error_correction[0:-1]), 0))

    rough_scale_params = np.vstack(([0.3560, 0.8024], [0.8049, 0.9333]))
    rough_scale_params = np.vstack((rough_scale_params[:, 0] * np.ones([np.sum(band_centre_freqs < 1e3), 2]),
                                    rough_scale_params[:, 1] * np.ones([np.sum(band_centre_freqs >= 1e3), 2]))).T
    rough_scale = 1 / (1 + rough_scale_params[0, :] * np.abs(np.log2(band_centre_freqs / 1000))
                       ** rough_scale_params[1, :])
    rough_scale = shm_dimensional(rough_scale, target_dim=3, where='first')
    mod_freq_max_weight = 72.6937 * (1 - 1.1739 * np.exp(-5.4583 * band_centre_freqs / 1000))
    rough_hi_weight_params = np.vstack((1.2822 * np.ones(band_centre_freqs.size),
                                        0.2471 * np.ones(band_centre_freqs.size)))
    mask = band_centre_freqs / 1000 >= 2 ** -3.4253
    rough_hi_weight_params[1, mask] = 0.2471 + 0.0129 * (np.log2(band_centre_freqs[mask] / 1000) + 3.4253) ** 2
    rough_hi_weight_params = np.expand_dims(rough_hi_weight_params, axis=1)
    rough_lo_weight_params = np.vstack((0.7066 * np.ones(band_centre_freqs.size),
                                        1.0967 - 0.064 * np.log2(band_centre_freqs / 1000)))
    rough_lo_weight_params = np.expand_dims(rough_lo_weight_params, axis=1)

    samp_rate50 = 50
    cal_R = 0.0180909
    cal_Rx = 1 / 1.0011565
    n_threads = min(n_bands, thread_count())

    # Input pre-processing, Sections 5.1.1 to 5.1.3
    p_re = shm_resample(p, samp_rate_in)[0] if samp_rate_in != samp_rate48k else p
    n_samples = p_re.shape[0]
    l50_last = int(np.floor(n_samples / samp_rate48k * samp_rate50) + 1)
    pn = shm_pre_proc(p_re, block_size=block_size, hop_size=hop_size, pad_start=True, pad_end=False)
    pn_om = shm_outmid_ear_filter(pn, soundfield)
    del pn, p_re

    hann = windows.hann(block_size1500, sym=False) / np.sqrt(0.375)
    spec_roughness = np.zeros([l50_last, n_bands, chans_out], order='F')
    theta = np.arange(34)

    for chan in range(chans_in):
        sig = np.ascontiguousarray(pn_om[:, chan])
        i_start = 0
        _, n_blocks, _ = shm_signal_segment_blocks(sig, block_size=block_size, overlap=overlap, i_start=i_start,
                                                   end_shrink=True)
        basis_loudness = np.zeros([n_blocks, n_bands], order='F')
        buf = np.zeros([block_size1500, n_blocks, n_bands], order='F')       # envelopes, then modulation spectra

        # Filter bank, segmentation, basis loudness and envelopes (Sections 5.1.4 to 5.1.9, 7.1.2), band by band
        def envelope(z):
            return _envelopes(z, block_size, overlap, i_start, band_centre_freqs[z], _band_signal(sig, z), downsample)

        if n_threads > 1:
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(max_workers=n_threads) as ex:
                results = ex.map(envelope, range(n_bands))
                for z, l_blocks_out, band_basis_loudness, band_envelopes in results:
                    basis_loudness[:, z] = band_basis_loudness
                    buf[:, :, z] = band_envelopes
        else:
            for z in range(n_bands):
                _, l_blocks_out, band_basis_loudness, band_envelopes = envelope(z)
                basis_loudness[:, z] = band_basis_loudness
                buf[:, :, z] = band_envelopes
        del sig

        # Section 7.1.3, Equations 66 and 67: windowed envelopes, scaled power spectra (band by band, in place)
        max_loud = np.max(basis_loudness, 1)
        for z in range(n_bands):
            env_win = buf[:, :, z] * hann[:, None]
            denom = max_loud * np.sum(env_win ** 2, 0)
            keep = denom != 0
            scaling = np.divide(basis_loudness[:, z] ** 2, denom, out=np.zeros_like(denom), where=keep)
            spec = np.zeros_like(env_win)
            if np.any(keep):
                spec[:, keep] = scaling[keep] * np.abs(fft(env_win[:, keep], axis=0)) ** 2
            buf[:, :, z] = spec
        mod_spectra = buf
        del env_win, spec

        # Section 7.1.4: envelope noise reduction (average of neighbouring bands, the edge bands kept)
        mod_avg = np.empty_like(mod_spectra)
        mod_avg[:, :, 0] = mod_spectra[:, :, 0]
        mod_avg[:, :, -1] = mod_spectra[:, :, -1]
        for z in range(1, n_bands - 1):
            mod_avg[:, :, z] = mod_spectra[:, :, z - 1:z + 2].mean(axis=2)
        del mod_spectra, buf

        mod_avg_sum = np.sum(mod_avg, axis=2)                                    # Equation 68
        half = int(mod_avg.shape[0] / 2)
        clip_weight = (0.0856 * mod_avg_sum[0:half + 1, :]                        # Equation 71
                       / (np.median(mod_avg_sum[2:half, :], axis=0) + 1e-10)
                       * shm_dimensional(np.minimum(np.maximum(0.1891 * np.exp(0.012 * np.arange(0, half + 1)), 0),
                                                    1)))
        weighting_factor1 = np.zeros(mod_avg_sum[0:257, :].shape, order='F')     # Equation 70
        mask = clip_weight >= 0.05 * np.max(clip_weight[2:256, :], axis=0)
        weighting_factor1[mask] = np.minimum(np.maximum(clip_weight[mask] - 0.1407, 0), 1)
        weighting_factor = np.concatenate((weighting_factor1, np.flipud(weighting_factor1[1:256, :])), axis=0)
        mod_avg *= weighting_factor[:, :, None]                                    # Equation 69
        mod_weight_spectra_avg = mod_avg

        # Section 7.1.5.1: modulation peak picking and weighting
        mod_amp = np.zeros([10, n_blocks, n_bands], order='F')
        mod_rate = np.zeros([10, n_blocks, n_bands], order='F')
        for z in range(n_bands):
            for blk in range(n_blocks):
                _, _, amp, rate = shm_spectral_weight(z, blk, error_correction, res_dft1500, theta,
                                                      mod_weight_spectra_avg[:, blk, z])
                mod_amp[:, blk, z] = amp
                mod_rate[:, blk, z] = rate
        del mod_avg, mod_weight_spectra_avg

        # Section 7.1.5.2: weighting for high modulation rates (Equations 83 to 85)
        rough_hi_weight = shm_mod_weight(mod_rate, mod_freq_max_weight, rough_hi_weight_params)
        mod_amp_hi_weight = mod_amp * rough_scale
        mod_amp_hi_weight[mod_rate <= res_dft1500] = 0
        mask = mod_rate > mod_freq_max_weight
        mod_amp_hi_weight[mask] = mod_amp_hi_weight[mask] * rough_hi_weight[mask]

        # Section 7.1.5.3: fundamental modulation rate
        mod_fund_rate = np.zeros([n_blocks, n_bands], order='F')
        mod_max_weight = np.zeros([10, n_blocks, n_bands], order='F')
        for z in range(n_bands):
            for blk in range(n_blocks):
                _, _, fund, maxw = shm_fundamental_mod_rate(z, blk, mod_rate[:, blk, z], mod_amp_hi_weight[:, blk, z])
                mod_fund_rate[blk, z] = fund
                mod_max_weight[:, blk, z] = maxw

        # Equation 95
        rough_lo_weight = shm_mod_weight(mod_fund_rate, mod_freq_max_weight, rough_lo_weight_params)
        mod_max_weight_sum = np.sum(mod_max_weight, axis=0)
        mod_max_lo_weight = np.sum(rough_lo_weight * mod_max_weight, axis=0)
        mod_max_lo_weight[mod_fund_rate <= res_dft1500] = 0
        mask = mod_fund_rate > mod_freq_max_weight
        mod_max_lo_weight[mask] = mod_max_weight_sum[mask]
        mod_amp_max = mod_max_lo_weight
        mod_amp_max[mod_amp_max < 0.074376] = 0

        # Section 7.1.7: time-dependent specific roughness at 50 Hz
        t = l_blocks_out / samp_rate48k
        t50 = np.linspace(0, signal_t, l50_last)
        spec_rough_est = np.zeros([l50_last, n_bands], order='F')
        for z in range(n_bands):
            spec_rough_est[:, z] = PchipInterpolator(t, mod_amp_max[:, z], axis=0)(t50)
        spec_rough_est[spec_rough_est < 0] = 0
        spec_rough_est_rms = np.sqrt(np.mean(spec_rough_est ** 2, axis=1))      # Equation 107
        spec_rough_est_avg = np.mean(spec_rough_est, axis=1)                     # Equation 108
        exp_b_l50 = np.zeros(spec_rough_est_avg.size)                            # Equation 106
        mask = spec_rough_est_avg != 0
        exp_b_l50[mask] = spec_rough_est_rms[mask] / spec_rough_est_avg[mask]
        exp_l50 = (0.95555 - 0.58449) * (np.tanh(1.6407 * (exp_b_l50 - 2.5804)) + 1) * 0.5 + 0.58449   # Equation 105
        spec_rough_est_tform = cal_R * cal_Rx * (spec_rough_est.T ** exp_l50).T  # Equation 104
        spec_roughness[:, :, chan] = shm_mod_lowpass(spec_rough_est_tform, samp_rate50, 0.0625, 0.5)  # Eq. 109-110

    # Section 7.1.11: binaural roughness, Equation 112
    if chans_in == 2 and binaural:
        spec_roughness[:, :, 2] = np.sqrt(np.sum(spec_roughness[:, :, 0:2] ** 2, axis=2) / 2)

    spec_roughness_avg = np.mean(spec_roughness[16:, :, :], axis=0)            # Section 7.1.8
    roughness_t = np.sum(spec_roughness * dz, axis=1)                            # Section 7.1.9, Equation 111
    if chans_out == 1:
        spec_roughness_avg = shm_dimensional(spec_roughness_avg)
        roughness_t = shm_dimensional(roughness_t)
    roughness90pc = np.percentile(roughness_t[16:, :], 90, axis=0)               # Section 7.1.10
    time_out = np.arange(0, (spec_roughness.shape[0])) / samp_rate50

    if chans_out == 1:
        spec_roughness = np.squeeze(spec_roughness)
        spec_roughness_avg = np.squeeze(spec_roughness_avg)
        roughness_t = np.squeeze(roughness_t)
    if chans_out == 3:
        return {'spec_roughness': spec_roughness[:, :, 0:2], 'spec_roughness_avg': spec_roughness_avg[:, 0:2],
                'roughness_t': roughness_t[:, 0:2], 'roughness90pc': roughness90pc[0:2],
                'spec_roughness_bin': spec_roughness[:, :, 2], 'spec_roughness_avg_bin': spec_roughness_avg[:, 2],
                'roughness_t_bin': roughness_t[:, 2], 'roughness90pc_bin': np.array(roughness90pc[2]),
                'band_centre_freqs': band_centre_freqs, 'time_out': time_out, 'soundfield': soundfield}
    return {'spec_roughness': spec_roughness, 'spec_roughness_avg': spec_roughness_avg, 'roughness_t': roughness_t,
            'roughness90pc': roughness90pc, 'band_centre_freqs': band_centre_freqs, 'time_out': time_out,
            'soundfield': soundfield}
