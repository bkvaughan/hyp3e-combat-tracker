/**
 * Shader for the ring around the active token. Owlbear runs it on every
 * client and supplies `size` (the effect's pixel size) and `time` (seconds),
 * so the animation costs no network traffic: the item itself never changes.
 *
 * The motion is kept quiet on purpose: the glow breathes slowly and a soft
 * highlight drifts round the ring, enough to catch the eye without flashing.
 */
export const MARKER_SKSL = `
uniform vec2 size;
uniform float time;
uniform vec3 color;
uniform float radius;

half4 main(float2 coord) {
  // Centre the space on the token: the effect's edge is at a distance of 1.
  vec2 p = (coord - size * 0.5) / (size.x * 0.5);
  float fromRing = abs(length(p) - radius);
  float pixel = 2.0 / size.x;

  float thickness = 0.028;
  float line = 1.0 - smoothstep(thickness - pixel, thickness + pixel, fromRing);

  // One breath roughly every three seconds.
  float breath = 0.5 + 0.5 * sin(time * 2.1);
  float glow = exp(-fromRing * fromRing / 0.006) * (0.22 + 0.2 * breath);

  // A brighter arc that takes about ten seconds to circle the token.
  float angle = atan(p.y, p.x);
  float sweep = pow(0.5 + 0.5 * cos(angle - time * 0.63), 3.0);

  float alpha = clamp(line * (0.6 + 0.4 * sweep) + glow, 0.0, 1.0);
  // Skia expects premultiplied colour.
  return half4(color * alpha, alpha);
}
`;

/** Effect size relative to the token: room for the ring and its glow. */
export const MARKER_SCALE = 1.6;
/** Ring radius as a fraction of the effect's half-width: 15% outside the token. */
export const MARKER_RADIUS = 1.15 / MARKER_SCALE;
/** #ffd54f as 0-1 red, green, blue. */
export const MARKER_RGB = { x: 1, y: 0.835, z: 0.31 };
