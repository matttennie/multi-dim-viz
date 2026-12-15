/**
 * Planes mode renderer: draws the shape's faces as translucent lit surfaces.
 *
 * - build(shape) fan-triangulates every face, (v0, vk, vk+1), into a
 *   non-indexed triangle list so each triangle keeps its own normal. Each face
 *   gets the color of its dominant axis, computed from the un-rotated vertices
 *   so colors stay put while the shape turns.
 * - update(projected3D) rewrites the triangle positions in place and recomputes
 *   the normals, so the lights play across the surface as it morphs.
 *   `projected3D` is indexed like shape.vertices.
 * - object3D is the object to add to the scene. The lights live in the scene
 *   (see main.js); this renderer supplies only the lit mesh.
 */
import * as THREE from 'three'
import { colorForAxis, dominantAxisOfFace } from './colors.js'

const OPACITY = 0.25
const METALNESS = 0.1
const ROUGHNESS = 0.45

// Lighting shader.
//
// The mesh uses a custom ShaderMaterial instead of MeshStandardMaterial. Planes
// mode blends thousands of double-sided translucent triangles, so it is limited
// by fill rate, and MeshStandardMaterial would run three's general PBR shader
// for every pixel of every layer. This shader computes only the terms this one
// material needs. They are the same ones as three's physical shading (Lambert
// ambient and diffuse, GGX specular, multiscatter compensation, for the scene's
// point and directional lights), and the output matches MeshStandardMaterial to
// within 1/255 per channel. Three supplies the light uniforms (`lights: true`),
// so main.js stays the single place where lights are defined.
//
// Each term is evaluated where it is cheapest without a visible change:
//   - Per vertex, in linear color: ambient, Lambert diffuse, the multiscatter
//     compensation, and all of the directional light's diffuse. These vary
//     smoothly across a face. The compensation reads three's DFG lookup texture
//     (`dfgLUT`), so evaluating it here leaves no texture lookups per pixel.
//   - Per pixel: each point light's falloff and N.L, and the GGX specular
//     (Fresnel, visibility and the D lobe) of every light, followed by the sRGB
//     encode. Interpolating the specular terms across a triangle flattens the
//     highlight and exposes the seams between the fan triangles of a face.
//
// The GLSL relies on three's `lights_pars_begin` and `bsdfs` chunks (the light
// info helpers, F_Schlick, BRDF_Lambert) and on three filling the `dfgLUT`
// uniform at draw time, as it does for MeshStandardMaterial. A three upgrade
// that renames any of these needs matching changes here.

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

// Vertex stage: the terms that stay smooth across a flat face, in linear color
// (ambient, Lambert diffuse, multiscatter compensation). Directional-light
// diffuse is constant over a face, so it is summed here. Point-light diffuse is
// passed on per unit of irradiance, because falloff and N.L change sharply
// across a face seen up close and are applied per pixel.
const VERTEX_SHADER = /* glsl */ `
${COMMON_GLSL}
uniform float metalness;
uniform sampler2D dfgLUT; // set by three, the same table MeshStandardMaterial uses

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
  if ( dot( N, P ) > 0.0 ) N = -N; // flip back faces toward the eye (double sided)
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

// Fragment stage: the GGX specular and the point-light irradiance, per pixel.
// They are added in linear space to the interpolated per-vertex base, then
// sRGB-encoded as three does.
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
          dfgLUT: { value: null }, // three fills this in at draw time
          metalness: { value: METALNESS },
        },
      ]),
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      lights: true,
      vertexColors: true,
      transparent: true,
      side: THREE.DoubleSide,
      // Translucent faces must not hide one another, so depth is not written.
      // Nothing else in this mode writes depth either, so testing it would only
      // cost memory bandwidth.
      depthWrite: false,
      depthTest: false,
    })
    // ShaderMaterial draws double-sided transparent meshes in a single pass by
    // default. Turning that off makes three draw the back faces first and the
    // front faces second, which blends overlapping translucent triangles
    // correctly.
    this._material.forceSinglePass = false
    this._mesh = new THREE.Mesh(this._geometry, this._material)

    // Positions change every frame, so three's cached bounding sphere would be
    // stale. The shape is always in view, so skip frustum culling.
    this._mesh.frustumCulled = false

    // Vertex index of every triangle corner, 3 per triangle, in draw order.
    this._triIndices = []
    this._positions = null // Float32Array, reused between frames
  }

  get object3D() {
    return this._mesh
  }

  build(shape) {
    const faces = shape.faces || []
    const baseVerts = shape.vertices || []

    // Fan-triangulate each face: [v0, v1, ..., vk] becomes (v0, v1, v2),
    // (v0, v2, v3), ... Every corner of a face's triangles gets the face's
    // dominant-axis color, kept in a parallel array.
    const triIndices = []
    const colorList = [] // r,g,b per emitted triangle vertex
    for (let f = 0; f < faces.length; f++) {
      const face = faces[f]
      const c = colorForAxis(dominantAxisOfFace(baseVerts, face))
      for (let i = 1; i < face.length - 1; i++) {
        triIndices.push(face[0], face[i], face[i + 1])
        colorList.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b)
      }
    }
    this._triIndices = triIndices

    const floatCount = triIndices.length * 3 // each index -> x,y,z

    // The geometry is non-indexed: each triangle owns its three vertices, so
    // computed normals are flat per triangle. Reallocate only when the
    // triangle count changes.
    if (!this._positions || this._positions.length !== floatCount) {
      this._positions = new Float32Array(floatCount)
      this._geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(this._positions, 3),
      )
      // The old normals have the wrong size; update() recreates them.
      this._geometry.deleteAttribute('normal')
    }

    // Colors depend only on the shape, so they are rebuilt here, not per frame.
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
    // The surface changes shape every frame, so its normals are recomputed too
    // (this also marks the normal attribute for upload).
    this._geometry.computeVertexNormals()
  }
}
