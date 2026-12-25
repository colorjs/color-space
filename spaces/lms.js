/**
 * LMS — the cone-response space of human vision, where L, M and S are the retina's long-,
 * medium- and short-wavelength-sensitive cones. Describing color as the photoreceptors respond
 * makes it the natural space for chromatic adaptation: predicting how a color must shift to
 * look unchanged under another light. Competing cone and adaptation matrices model that
 * differently, among them von Kries, Bradford, CAT02 and CAT16.
 *
 * @see {@link https://cie.co.at/publications/colour-appearance-model-colour-management-systems-ciecam02}
 * @wiki {@link https://en.wikipedia.org/wiki/LMS_color_space}
 * @year 1979
 * @by Estévez, Hunt & Pointer
 * @use Chromatic adaptation (von Kries, Bradford, CAT16); the basis of the CIECAM and CAM16 appearance models.
 * @channel {L} 0 100 Long
 * @channel {M} 0 105 Medium
 * @channel {S} 0 110 Short
 * @method matrix
 * @encoding linear
 * @referred display
 * @dynamic sdr
 */
import xyz, { M_BRADFORD } from './xyz.js';

var lms = {
	name: 'lms',
	range: [[0, 100], [0, 105], [0, 110]],


	//transform matrices
	matrix: {
		HPE: [
			0.38971, 0.68898, -0.07868,
			-0.22981, 1.18340, 0.04641,
			0.00000, 0.00000, 1.00000],
		VONKRIES: [
			0.4002, 0.7076, -0.0808,
			-0.2263, 1.1653, 0.0457,
			0.00000, 0.00000, 0.9182],
		BFD: M_BRADFORD,   // Lam 1985 – one copy, the one xyz.js adapts with (this table once read -0.0686 for -0.0685)
		// linear transform of the revised CIECAM97s (Fairchild 2001, Eq. 2)
		CAT97: [
			0.8562, 0.3372, -0.1934,
			-0.8360, 1.8327, 0.0033,
			0.0357, -0.0469, 1.0112],
		CAT00: [
			0.7982, 0.3389, -0.1371,
			-0.5918, 1.5512, 0.0406,
			0.0008, 0.0239, 0.9753],
		CAT02: [
			0.7328, 0.4296, -0.1624,
			-0.7036, 1.6975, 0.0061,
			0.0030, 0.0136, 0.9834],
		// CAM16 chromatic-adaptation transform (Li et al. 2017)
		CAT16: [
			0.401288, 0.650173, -0.051461,
			-0.250268, 1.204414, 0.045854,
			-0.002079, 0.048952, 0.953127],
		// Stockman & Sharpe 2000 cone fundamentals from the CIE 2012 2° XYZ (not the 1931 XYZ): inverse of CIE 170-2's LMS → XYZ
		SS2000: [
			0.210576, 0.855098, -0.0396983,
			-0.417076, 1.17726, 0.0786283,
			0.0, 0.0, 0.516835]
	}
};

export default lms;

lms.xyz = function (l, m, s, matrix) {
	if (!matrix) {
		matrix = [
			1.096123820835514, -0.278869000218287, +0.182745179382773,
			0.454369041975359, + 0.473533154307412, +0.072097803717229,
			-0.009627608738429, -0.005698031216113, +1.015325639954543
		];
	}

	return [
		l * matrix[0] + m * matrix[1] + s * matrix[2],
		l * matrix[3] + m * matrix[4] + s * matrix[5],
		l * matrix[6] + m * matrix[7] + s * matrix[8]
	];
};

xyz.lms = function (x, y, z, matrix) {
	if (!matrix) {
		matrix = lms.matrix.CAT02
	}

	return [
		x * matrix[0] + y * matrix[1] + z * matrix[2],
		x * matrix[3] + y * matrix[4] + z * matrix[5],
		x * matrix[6] + y * matrix[7] + z * matrix[8]
	];
};
