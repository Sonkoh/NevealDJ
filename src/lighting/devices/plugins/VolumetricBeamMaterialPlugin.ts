import * as THREE from "three";
import volumetricBeamVertexShader from "../shaders/volumetricBeam.vert?raw";
import volumetricBeamFragmentShader from "../shaders/volumetricBeam.frag?raw";

export function createVolumetricBeamMaterial(options: {
    length: number;
    lengthFalloffExponent: number;
    fresnelExponent: number;
    baseAlpha: number;
    fresnelWeight: number;
}): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        uniforms: {
            uColor: { value: new THREE.Color("#ffffff") },
            uStrength: { value: 0 },
            uLength: { value: options.length },
            uLengthFalloff: { value: options.lengthFalloffExponent },
            uFresnelExponent: { value: options.fresnelExponent },
            uBaseAlpha: { value: options.baseAlpha },
            uFresnelWeight: { value: options.fresnelWeight },
        },
        vertexShader: volumetricBeamVertexShader,
        fragmentShader: volumetricBeamFragmentShader,
    });
}
