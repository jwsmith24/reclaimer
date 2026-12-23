// What is done to the picture after it is drawn, with high graphics on: soft shadow where things meet, a glow around
// fire, and graded color. three.js draws straight to the screen without it.
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { MIST_END } from './common';
import { EVENING, golden, SUN_WAY } from './golden';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const DEPTH = `
  uniform sampler2D tDepth; uniform vec2 uRange;
  /** Meters ahead of the camera. */
  float ahead(vec2 at) {
    float d = texture2D(tDepth, at).x;
    return uRange.x * uRange.y / (uRange.y - d * (uRange.y - uRange.x));
  }`;

const quad = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string) =>
  new FullScreenQuad(new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false }));

function build() {
  const scene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  scene.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const half = () => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const [shade, blurred] = [half(), half()];
  const range = { value: new THREE.Vector2(0.1, 400) };
  const depth = { value: scene.depthTexture };
  const pixel = { value: new THREE.Vector2() };
  /** Half the view's width and height, a meter ahead of the camera. */
  const lens = { value: new THREE.Vector2() };

  /** Turns directions as the camera sees them into the world's. */
  const uEye = { value: new THREE.Matrix3() };

  const occlude = quad(
    { tDepth: depth, uRange: range, uPixel: pixel, uLens: lens },
    `varying vec2 vUv; uniform vec2 uPixel, uLens; ${DEPTH}
    vec3 place(vec2 at) { return vec3((at * 2.0 - 1.0) * uLens, -1.0) * ahead(at); }
    const float REACH = 0.55;
    void main() {
      vec3 p = place(vUv);
      float far = -p.z;
      gl_FragColor = vec4(1.0);
      if (far > ${(MIST_END * 0.6).toFixed(1)}) return;
      // Which way the surface faces, from whichever neighbors lie on it
      vec2 dx = vec2(uPixel.x, 0.0), dy = vec2(0.0, uPixel.y);
      vec3 r = place(vUv + dx) - p, l = p - place(vUv - dx), u = place(vUv + dy) - p, d = p - place(vUv - dy);
      vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
      float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float reach = min(REACH / far / uLens.y * 0.5, 0.16);
      float hidden = 0.0;
      for (int i = 0; i < 10; i++) {
        float k = (float(i) + turn) / 10.0;
        float a = (float(i) + turn) * 2.39996;
        vec2 at = vUv + vec2(cos(a) * uLens.y / uLens.x, sin(a)) * reach * sqrt(k);
        vec3 to = place(at) - p;
        float gap = length(to);
        hidden += max(0.0, dot(to, n) / (gap + 0.001) - 0.12) * smoothstep(REACH * 1.6, REACH * 0.4, gap);
      }
      gl_FragColor = vec4(vec3(clamp(1.0 - hidden / 10.0 * 2.7, 0.0, 1.0)), 1.0);
    }`,
  );

  const blur = quad(
    { tDepth: depth, uRange: range, uPixel: pixel, tShade: { value: shade.texture } },
    `varying vec2 vUv; uniform vec2 uPixel; uniform sampler2D tShade; ${DEPTH}
    void main() {
      float here = ahead(vUv), sum = 0.0, of = 0.0;
      for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
        vec2 at = vUv + (vec2(x, y) - 1.5) * uPixel;
        // Only from the same surface, or shadow would bleed off its edge
        float w = max(0.0, 1.0 - abs(ahead(at) - here) / (0.05 * here + 0.05)) + 1e-4;
        sum += texture2D(tShade, at).r * w;
        of += w;
      }
      gl_FragColor = vec4(vec3(sum / of), 1.0);
    }`,
  );

  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.34, 0.6, 1.0);
  // It adds the glow to the picture by itself, before the tones are mapped.
  const finish = quad(
    { tScene: { value: scene.texture }, tShade: { value: blurred.texture }, uOpen: { value: 1 }, tDepth: depth, uRange: range, uLens: lens, uEye, uSun: { value: SUN_WAY } },
    `varying vec2 vUv; uniform sampler2D tScene, tShade; uniform float uOpen;
    #include <common>
    ${golden ? `uniform vec2 uLens; uniform mat3 uEye; uniform vec3 uSun; ${DEPTH} ${EVENING}
    /** Mist and sky, and the light that comes through between the trees. */
    vec3 open(vec3 c) {
      vec3 way = normalize(uEye * vec3((vUv * 2.0 - 1.0) * uLens, -1.0));
      float far = ahead(vUv);
      float mist = 1.0 - exp(-pow(max(0.0, far - 9.0) / 42.0, 1.25));
      if (far > ${(MIST_END * 0.8).toFixed(1)}) mist = max(mist, smoothstep(${(MIST_END * 0.8).toFixed(1)}, ${MIST_END.toFixed(1)}, far));
      c = mix(c, evening(vec3(way.x, max(way.y, far > 300.0 ? 0.0 : 0.02), way.z), uSun), mist);
      vec3 to = transpose(uEye) * uSun;
      if (to.z > -0.05) return c;
      vec2 sun = to.xy / -to.z / uLens * 0.5 + 0.5;
      float lit = 0.0, turn = rand(gl_FragCoord.xy);
      for (int i = 0; i < 40; i++) {
        vec2 at = mix(vUv, sun, (float(i) + turn) / 40.0 * 0.9);
        bool off = at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0;
        lit += off ? 0.35 : smoothstep(30.0, 85.0, ahead(at));
      }
      lit /= 40.0;
      float near = max(dot(way, uSun), 0.0);
      return c + vec3(1.0, 0.60, 0.26) * lit * lit * (0.03 + 0.75 * pow(near, 10.0)) * (0.35 + 0.65 * smoothstep(3.0, 30.0, far));
    }` : ''}
    void main() {
      vec3 c = max(texture2D(tScene, vUv).rgb, 0.0);
      float shade = texture2D(tShade, vUv).r;
      // Fire is not dimmed by what is around it
      float bright = smoothstep(0.7, 1.6, max(c.r, max(c.g, c.b)));
      c *= mix(vec3(1.0), mix(vec3(0.16, 0.15, 0.18), vec3(1.0), shade), 1.0 - bright);
      ${golden ? 'if (uOpen > 0.5) c = open(c);' : ''}
      c = toneMapping(c);
      // Cool shadows and warm lights, a little more contrast, and corners that fall away, though less where it is dark already
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.20);
      c *= mix(vec3(0.97, 0.99, 1.05), vec3(1.05, 1.0, 0.94), smoothstep(0.02, 0.45, l));
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.28 * uOpen);
      c *= 1.0 - (0.15 + 0.27 * uOpen) * smoothstep(0.25, 0.85, length(vUv - 0.5) * 1.15);
      gl_FragColor = linearToOutputTexel(vec4(max(c, 0.0), 1.0));
      gl_FragColor.rgb += (rand(gl_FragCoord.xy) - 0.5) / 255.0;
    }`,
  );
  (finish.material as THREE.ShaderMaterial).toneMapped = true;
  return { scene, shade, blurred, range, pixel, lens, uEye, occlude, blur, bloom, finish };
}

/** What the scene is drawn into, if not the screen. Shaders are built for one or the other, so `Prepare` needs to know. */
export const canvas: { target: THREE.WebGLRenderTarget | null } = { target: null };

export function Post({ dark }: { dark: boolean }) {
  const { gl, scene, camera, size, viewport } = useThree();
  const p = useMemo(build, []);
  useEffect(() => {
    canvas.target = p.scene;
    return () => {
      canvas.target = null;
      for (const t of [p.scene, p.shade, p.blurred]) t.dispose();
      for (const q of [p.occlude, p.blur, p.finish]) {
        q.material.dispose();
        q.dispose();
      }
      p.bloom.dispose();
    };
  }, [p]);
  useEffect(() => {
    const { x: w, y: h } = gl.getDrawingBufferSize(new THREE.Vector2());
    p.scene.setSize(w, h);
    const [hw, hh] = [Math.ceil(w / 2), Math.ceil(h / 2)];
    p.shade.setSize(hw, hh);
    p.blurred.setSize(hw, hh);
    p.bloom.setSize(hw, hh);
    p.pixel.value.set(1 / hw, 1 / hh);
  }, [gl, p, size, viewport.dpr]);
  useEffect(() => void ((p.finish.material as THREE.ShaderMaterial).uniforms.uOpen.value = dark ? 0 : 1), [p, dark]);
  // Anything above 0 takes over the drawing.
  useFrame(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const up = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    p.lens.value.set(up * camera.aspect, up);
    p.range.value.set(camera.near, camera.far);
    p.uEye.value.setFromMatrix4(camera.matrixWorld);
    gl.setRenderTarget(p.scene);
    gl.render(scene, camera);
    gl.setRenderTarget(p.shade);
    p.occlude.render(gl);
    gl.setRenderTarget(p.blurred);
    p.blur.render(gl);
    p.bloom.render(gl, p.scene, p.scene, 0, false);
    gl.setRenderTarget(null);
    p.finish.render(gl);
  }, 1);
  return null;
}
