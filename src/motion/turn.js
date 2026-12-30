// Sums with turns that leave nothing behind for the garbage collector. A turn is a quaternion x, y, z, w, or, as human.pose has it, axis times angle; `o` and `at` say where the result goes.
const { sin, cos, atan2, sqrt } = Math;
/** Axis times angle v[i..] to a quaternion. */
export function quat(v, i, o, at = 0) { const x = v[i], y = v[i + 1], z = v[i + 2], l = sqrt(x * x + y * y + z * z), s = l < 1e-9 ? .5 : sin(l / 2) / l; o[at] = x * s; o[at + 1] = y * s; o[at + 2] = z * s; o[at + 3] = cos(l / 2); return o; }
/** And back, the short way round. */
export function axis(q, i, o, at = 0) { const m = q[i + 3] < 0 ? -1 : 1, x = q[i], y = q[i + 1], z = q[i + 2], s = sqrt(x * x + y * y + z * z), k = m * (s < 1e-9 ? 2 : 2 * atan2(s, m * q[i + 3]) / s); o[at] = x * k; o[at + 1] = y * k; o[at + 2] = z * k; return o; }
/** First b, then a. */
export function mul(a, i, b, j, o, at = 0) { const x = a[i], y = a[i + 1], z = a[i + 2], w = a[i + 3], X = b[j], Y = b[j + 1], Z = b[j + 2], W = b[j + 3]; o[at] = w * X + x * W + y * Z - z * Y; o[at + 1] = w * Y - x * Z + y * W + z * X; o[at + 2] = w * Z + x * Y - y * X + z * W; o[at + 3] = w * W - x * X - y * Y - z * Z; return o; }
export function inv(q, i, o, at = 0) { o[at] = -q[i]; o[at + 1] = -q[i + 1]; o[at + 2] = -q[i + 2]; o[at + 3] = q[i + 3]; return o; }
/** A turn of w radians about the unit vector x, y, z. */
export function about(x, y, z, w, o, at = 0) { const s = sin(w / 2); o[at] = x * s; o[at + 1] = y * s; o[at + 2] = z * s; o[at + 3] = cos(w / 2); return o; }
/** Turns the vector x, y, z. */
export function rot(q, i, x, y, z, o, at = 0) { const a = q[i], b = q[i + 1], c = q[i + 2], w = q[i + 3], X = 2 * (b * z - c * y), Y = 2 * (c * x - a * z), Z = 2 * (a * y - b * x); o[at] = x + w * X + b * Z - c * Y; o[at + 1] = y + w * Y + c * X - a * Z; o[at + 2] = z + w * Z + a * Y - b * X; return o; }
/** Both turns given as axis times angle, first b, then a: into o. */
const A = new Float64Array(4), B = new Float64Array(4), C = new Float64Array(4);
export function then(b, j, a, i, o, at = 0) { quat(a, i, A); quat(b, j, B); mul(A, 0, B, 0, C); return axis(C, 0, o, at); }
/** What has to come after b to make a of it: the difference of two poses. */
export function between(a, i, b, j, o, at = 0) { quat(a, i, A); quat(b, j, B); inv(B, 0, B); mul(A, 0, B, 0, C); return axis(C, 0, o, at); }
export const wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI)), soft = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
