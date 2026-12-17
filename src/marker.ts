/**
 * Shader for the ring around the active token. Owlbear runs it on every
 * client and supplies `size` (the effect's pixel size) and `time` (seconds),
 * so the animation costs no network traffic: the item itself never changes.
 *
 * A solid ring that swells with a two-second pulse, a halo of the same
 * colour that brightens with it, and a ripple that spreads outward and fades
 * each beat.
 */
export const MARKER_SKSL = `
uniform vec2 size;
uniform float time;
uniform vec3 color;
uniform float radius;

half4 main(float2 coord) {
  // Centre the space on the token: the effect's edge is at a distance of 1.
  vec2 p = (coord - size * 0.5) / (size.x * 0.5);
  // Distance outward from the ring; negative inside it.
  float d = length(p) - radius;
  float pixel = 2.0 / size.x;

  // One beat every two seconds.
  float beat = fract(time * 0.5);
  float pulse = 0.5 + 0.5 * cos(beat * 6.2832);

  float thickness = 0.018 + 0.008 * pulse;
  float line = 1.0 - smoothstep(thickness - pixel, thickness + pixel, abs(d));

  float halo = exp(-d * d / 0.012) * (0.25 + 0.55 * pulse);

  // The ripple leaves the ring at the top of each beat and fades as it goes.
  float fromRipple = d - beat * 0.24;
  float fade = (1.0 - beat) * (1.0 - beat);
  float ripple = exp(-fromRipple * fromRipple / 0.0008) * fade * 0.9;

  float glow = clamp(halo + ripple, 0.0, 1.0);
  float alpha = clamp(line + glow * (1.0 - line), 0.0, 1.0);
  // Skia expects premultiplied colour.
  return half4(color * alpha, alpha);
}
`;

/** Effect size relative to the token: room for the ring and its glow. */
export const MARKER_SCALE = 1.6;
/** Ring radius as a fraction of the effect's half-width: 15% outside the token. */
export const MARKER_RADIUS = 1.15 / MARKER_SCALE;
/**
 * A mid-toned blue: it stands out about equally against white paper and black
 * ink, which pale yellow does not.
 */
export const MARKER_HEX = "#1a73e8";
/** MARKER_HEX as 0-1 red, green, blue, the form the shader takes. */
export const MARKER_RGB = { x: 0.102, y: 0.451, z: 0.91 };
