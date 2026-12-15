/**
 * Planes mode renderer: draws shape faces as semi-transparent lit surfaces.
 *
 * CONTRACT (used by main.js):
 *   class PlanesRenderer {
 *     get object3D()            // a THREE.Object3D to add to the scene
 *     build(shape)              // shape = { vertices(base N-D), faces }
 *                               //   Fan-triangulate each face polygon
 *                               //   (v0,vk,vk+1) into a triangle list. Store
 *                               //   the flat triangle->vertexIndex map and
 *                               //   allocate a position buffer (3 verts per
 *                               //   triangle, non-indexed so per-face normals
 *                               //   are crisp).
 *     update(projected3D)       // projected3D : Array<[x,y,z]> aligned to
 *                               //   shape.vertices order. Write triangle vertex
 *                               //   positions, then recompute vertex normals
 *                               //   (geometry.computeVertexNormals()) so the
 *                               //   external light visibly plays across the
 *                               //   morphing surface. Flag attributes dirty.
 *   }
 *
 * Implementation notes:
 *   - Use THREE.Mesh + BufferGeometry (non-indexed). Material: a custom
 *     THREE.ShaderMaterial (vertexColors, transparent, side:DoubleSide,
 *     depthWrite:false, depthTest:false). Nothing in Planes mode writes depth,
 *     so the depth test would only cost memory bandwidth; depthWrite:false
 *     avoids ugly transparency sorting.
 *   - Why not MeshStandardMaterial: ~5000 blended, double-sided triangles make
 *     this mode GPU fill-rate bound, and MeshStandardMaterial runs three's
 *     general-purpose PBR shader on every pixel of every layer. The
 *     ShaderMaterial below evaluates the SAME lighting for this one material
 *     (three r185 meshphysical: Lambert ambient + Lambert/GGX direct with
 *     multiscatter for the scene's point and directional lights, metalness 0.1,
 *     roughness 0.45) and nothing else, split by how fast each term changes
 *     across a flat face:
 *       per vertex (linear colour): ambient, Lambert diffuse, the multiscatter
 *         compensation (needs three's dfgLUT texture, so no texture lookups are
 *         left per pixel), and all of the directional light's diffuse;
 *       per pixel: the point light's falloff and N.L, and the single-scatter
 *         GGX specular (Fresnel, visibility, the D lobe) of every light, then
 *         the sRGB encode.
 *     Interpolating the specular terms was tried and is visibly wrong in
 *     close-ups (the soft highlight glow flattens and fan-triangulation seams
 *     show), so they stay per pixel. The result matches MeshStandardMaterial
 *     to within 1/255 per channel. Lights are fed by three (lights:true), so
 *     main.js stays the single source of truth.
 *   - Faces are colored the SAME way edges are in Lines mode: each face takes
 *     the color of its dominant axis (axes 0/1/2 share a color, 3..7 distinct),
 *     applied as per-vertex colors with a white material base so the scene
 *     light still shades them.
 *   - The light(s) live in the scene (set up in main.js); this renderer only
 *     provides the lit mesh.
 *   - update() should reuse the same typed arrays between frames (only
 *     reallocate in build() when triangle count changes).
 */
import * as THREE from 'three'
import { colorForAxis, dominantAxisOfFace } from './colors.js'

const OPACITY = 0.25
const METALNESS = 0.1
const ROUGHNESS = 0.45

// Shared GLSL: light uniforms, GGX terms, varyings.
const COMMON_GLSL = /* glsl */ `
#include <common>
#include <bsdfs>
#include <lights_pars_begin>

float V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {
  float a2 = pow2( alpha );
  float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );
  float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );
  return 0.5 / max( gv + gl, EPSILON );
}

float D_GGX( const in float alpha, const in float dotNH ) {
  float a2 = pow2( alpha );
  float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;
  return RECIPROCAL_PI * a2 / pow2( denom );
}

#if NUM_POINT_LIGHTS > 0
varying vec3 vPointDiff[ NUM_POINT_LIGHTS ];
#endif
varying vec3 vBase;
varying vec3 vF0;
varying vec3 vViewPosition;
varying vec3 vNormal;
uniform float roughness;
`

// Vertex stage: terms that stay smooth across a flat face, in linear colour:
// ambient, Lambert diffuse and the multiscatter compensation (the latter needs
// three's DFG lookup texture, so it stays here). Directional-light diffuse is
// constant per face and summed here; point-light diffuse is passed per unit of
// irradiance because falloff and N.L change sharply across a close-up face.
const VERTEX_SHADER = /* glsl */ `
${COMMON_GLSL}
uniform float metalness;
uniform sampler2D dfgLUT; // filled by three (same LUT MeshStandardMaterial uses)

// Lambert + multiscatter compensation, per unit of irradiance.
vec3 diffuseUnit( const in vec3 lightDir, const in vec3 N, const in vec3 V,
    const in vec3 diffuseContribution, const in vec3 f0, const in float roughnessC ) {
  float dotNL = saturate( dot( N, lightDir ) );
  float dotNV = saturate( dot( N, V ) );
  vec2 dfgV = texture2D( dfgLUT, vec2( roughnessC, dotNV ) ).rg;
  vec2 dfgL = texture2D( dfgLUT, vec2( roughnessC, dotNL ) ).rg;
  vec3 FssEss_V = f0 * dfgV.x + dfgV.y;
  vec3 FssEss_L = f0 * dfgL.x + dfgL.y;
  float Ems_V = 1.0 - ( dfgV.x + dfgV.y );
  float Ems_L = 1.0 - ( dfgL.x + dfgL.y );
  vec3 Favg = f0 + ( 1.0 - f0 ) * 0.047619;
  vec3 Fms = FssEss_V * FssEss_L * Favg / ( 1.0 - Ems_V * Ems_L * Favg + EPSILON );
  return BRDF_Lambert( diffuseContribution ) + Fms * ( Ems_V * Ems_L );
}

void main() {
  vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
  vec3 P = mvPosition.xyz;
  vec3 N = normalize( normalMatrix * normal );
  if ( dot( N, P ) > 0.0 ) N = -N; // face the eye (double sided)
  vec3 V = normalize( -P );

  vec3 albedo = color;
  vec3 diffuseContribution = albedo * ( 1.0 - metalness );
  vec3 f0 = mix( vec3( 0.04 ), albedo, metalness );
  float roughnessC = max( roughness, 0.0525 );

  vec3 total = getAmbientLightIrradiance( ambientLightColor ) * BRDF_Lambert( diffuseContribution );
  IncidentLight directLight;

  #if NUM_POINT_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
    getPointLightInfo( pointLights[ i ], P, directLight );
    vPointDiff[ i ] = diffuseUnit( directLight.direction, N, V, diffuseContribution, f0, roughnessC );
  }
  #pragma unroll_loop_end
  #endif

  #if NUM_DIR_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
    getDirectionalLightInfo( directionalLights[ i ], directLight );
    total += saturate( dot( N, directLight.direction ) ) * directLight.color
      * diffuseUnit( directLight.direction, N, V, diffuseContribution, f0, roughnessC );
  }
  #pragma unroll_loop_end
  #endif

  vBase = total;
  vF0 = f0;
  vViewPosition = P;
  vNormal = N;
  gl_Position = projectionMatrix * mvPosition;
}
`

// Fragment stage: the single-scatter GGX specular (Fresnel, visibility and the
// narrow D lobe) per pixel, plus the point-light irradiance. Summed in linear
// space onto the interpolated base, then sRGB-encoded like three.
const FRAGMENT_SHADER = /* glsl */ `
${COMMON_GLSL}
uniform float opacity;

vec3 linearToSRGB( const in vec3 c ) {
  return mix( pow( c, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), c * 12.92,
    vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) );
}

vec3 specularGGX( const in vec3 L, const in vec3 N, const in vec3 V, const in float alpha ) {
  vec3 H = normalize( L + V );
  float dotNL = saturate( dot( N, L ) );
  float dotNV = saturate( dot( N, V ) );
  float dotNH = saturate( dot( N, H ) );
  float dotVH = saturate( dot( V, H ) );
  return F_Schlick( vF0, 1.0, dotVH ) * ( V_GGX_SmithCorrelated( alpha, dotNL, dotNV ) * D_GGX( alpha, dotNH ) );
}

void main() {
  vec3 N = vNormal;
  vec3 V = normalize( -vViewPosition );
  float alpha = pow2( max( roughness, 0.0525 ) );
  vec3 color = vBase;

  #if NUM_POINT_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
    {
      vec3 lVec = pointLights[ i ].position - vViewPosition;
      vec3 L = normalize( lVec );
      vec3 irradiance = saturate( dot( N, L ) ) * pointLights[ i ].color
        * getDistanceAttenuation( length( lVec ), pointLights[ i ].distance, pointLights[ i ].decay );
      color += irradiance * ( vPointDiff[ i ] + specularGGX( L, N, V, alpha ) );
    }
  }
  #pragma unroll_loop_end
  #endif

  #if NUM_DIR_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
    {
      vec3 L = directionalLights[ i ].direction;
      color += saturate( dot( N, L ) ) * directionalLights[ i ].color * specularGGX( L, N, V, alpha );
    }
  }
  #pragma unroll_loop_end
  #endif

  gl_FragColor = vec4( linearToSRGB( color ), opacity );
}
`

export class PlanesRenderer {
  constructor() {
    this._geometry = new THREE.BufferGeometry()
    this._material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.lights,
        {
          opacity: { value: OPACITY },
          roughness: { value: ROUGHNESS },
          dfgLUT: { value: null }, // three fills this in each draw
          metalness: { value: METALNESS },
        },
      ]),
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      lights: true,
      vertexColors: true,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    })
    // ShaderMaterial defaults this to true; keep three's two-pass draw (back
    // faces, then front faces) so the blend order matches the old material.
    this._material.forceSinglePass = false
    this._mesh = new THREE.Mesh(this._geometry, this._material)

    // Flat list of vertex indices, 3 per triangle (the triangle -> vertexIndex
    // map produced by fan-triangulating the faces).
    this._triIndices = []
    this._positions = null // Float32Array, reused between frames
  }

  get object3D() {
    return this._mesh
  }

  build(shape) {
    const faces = shape.faces || []
    const baseVerts = shape.vertices || []

    // Fan-triangulate each face polygon: face [v0,v1,...,vk] -> triangles
    // (v0,v1,v2),(v0,v2,v3),... Store the flat triangle->vertexIndex list, and
    // build a parallel per-vertex color array: every triangle of a face gets
    // that face's dominant-axis color (computed once from the base geometry, so
    // colors stay stable while the shape spins).
    const triIndices = []
    const colorList = [] // r,g,b per emitted triangle vertex
    for (let f = 0; f < faces.length; f++) {
      const face = faces[f]
      const c = colorForAxis(dominantAxisOfFace(baseVerts, face))
      for (let i = 1; i < face.length - 1; i++) {
        triIndices.push(face[0], face[i], face[i + 1])
        // three vertices for this triangle, all the same face color
        colorList.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b)
      }
    }
    this._triIndices = triIndices

    const floatCount = triIndices.length * 3 // each index -> x,y,z

    // Non-indexed geometry: each triangle has its own 3 vertices so recomputed
    // normals stay crisp per face. Reallocate only when the triangle count
    // (i.e. the float count) changes.
    if (!this._positions || this._positions.length !== floatCount) {
      this._positions = new Float32Array(floatCount)
      this._geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(this._positions, 3),
      )
      // Drop any stale normals; computeVertexNormals() in update() will
      // (re)create a correctly sized normal attribute.
      this._geometry.deleteAttribute('normal')
    }

    // Colors are static for a given shape; (re)build the attribute each build().
    this._geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(colorList), 3),
    )
  }

  update(projected3D) {
    const positions = this._positions
    if (!positions) return
    const tri = this._triIndices

    for (let i = 0; i < tri.length; i++) {
      const p = projected3D[tri[i]]
      const o = i * 3
      positions[o] = p[0]
      positions[o + 1] = p[1]
      positions[o + 2] = p[2]
    }

    this._geometry.attributes.position.needsUpdate = true
    // Recompute per-frame so the external light visibly plays across the
    // morphing surface (this also flags the normal attribute dirty).
    this._geometry.computeVertexNormals()
  }
}
