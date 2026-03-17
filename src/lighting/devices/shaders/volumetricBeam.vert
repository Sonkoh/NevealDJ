varying float vAlong;
varying float vFresnel;
uniform float uLength;
uniform float uFresnelExponent;

void main() {
    float along = clamp((position.y + (uLength * 0.5)) / uLength, 0.0, 1.0);
    vAlong = along;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 viewDir = normalize(-mvPosition.xyz);
    vec3 viewNormal = normalize(normalMatrix * normal);
    float fresnel = 1.0 - abs(dot(viewNormal, viewDir));
    vFresnel = pow(clamp(fresnel, 0.0, 1.0), uFresnelExponent);
    gl_Position = projectionMatrix * mvPosition;
}

