// SPDX-License-Identifier: Apache-2.0
//! Standard scalar and complex DSP math helpers (exponential smoothing,
//! ordinary least-squares slope, normalized sinc, and Hamming window).

use crate::digital::drm::dsp::Cplx;

/// Exponential decay factor `exp(-1 / (tau * rate))` for a first-order IIR
/// smoother with time constant `tau` (seconds) sampled at `rate` (Hz).
pub fn iir1_lambda(tau: f64, rate: f64) -> f64 {
    (-1.0 / (tau * rate)).exp()
}

/// First-order exponential smoothing update: `y <- lambda * y + (1 - lambda) * x`.
#[inline]
pub fn iir1(y: &mut f64, x: f64, lambda: f64) {
    *y = x + lambda * (*y - x);
}

/// Complex first-order exponential smoothing update.
#[inline]
pub fn iir1_c(y: &mut Cplx, x: Cplx, lambda: f64) {
    *y = x + (*y - x) * lambda;
}

/// Ordinary least-squares linear regression slope of `y` with respect to `x`.
pub fn linear_regression_slope(x: &[f64], y: &[f64]) -> f64 {
    let count = x.len().min(y.len());
    if count == 0 {
        return 0.0;
    }
    let inv_n = 1.0 / count as f64;
    let mean_x = x[..count].iter().sum::<f64>() * inv_n;
    let mean_y = y[..count].iter().sum::<f64>() * inv_n;
    let (cov, var) = x[..count]
        .iter()
        .zip(&y[..count])
        .fold((0.0, 0.0), |(c, v), (&xi, &yi)| {
            let dx = xi - mean_x;
            (c + dx * (yi - mean_y), v + dx * dx)
        });
    if var == 0.0 { 0.0 } else { cov / var }
}

/// Normalized sinc function: `sin(pi * x) / (pi * x)` with `sinc(0) = 1`.
pub fn sinc(x: f64) -> f64 {
    if x == 0.0 {
        return 1.0;
    }
    let arg = core::f64::consts::PI * x;
    arg.sin() / arg
}

/// Symmetric Hamming window of length `n`: `0.54 - 0.46 * cos(2 * pi * k / (n - 1))`.
pub fn hamming(n: usize) -> Vec<f64> {
    if n == 0 {
        return Vec::new();
    }
    if n == 1 {
        return vec![1.0];
    }
    let step = 2.0 * core::f64::consts::PI / (n - 1) as f64;
    (0..n).map(|k| 0.54 - 0.46 * (step * k as f64).cos()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sinc_is_one_at_zero_and_decays() {
        assert_eq!(sinc(0.0), 1.0);
        assert!((sinc(0.5) - core::f64::consts::FRAC_2_PI).abs() < 1e-12);
        assert!(sinc(1.0).abs() < 1e-12, "sinc(1) is a zero");
    }

    #[test]
    fn iir_smooths_towards_the_input() {
        let mut y = 0.0;
        iir1(&mut y, 1.0, 0.5);
        assert_eq!(y, 0.5);
        iir1(&mut y, 1.0, 0.5);
        assert_eq!(y, 0.75);
    }

    #[test]
    fn hamming_has_the_expected_shape() {
        let w = hamming(5);
        // First and last taps are the minimum (0.08), the centre the maximum (1.0).
        assert!((w[0] - 0.08).abs() < 1e-12);
        assert!((w[2] - 1.0).abs() < 1e-12);
        assert!((w[4] - 0.08).abs() < 1e-12);
    }
}
