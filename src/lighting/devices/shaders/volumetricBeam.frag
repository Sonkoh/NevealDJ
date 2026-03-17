varying float vAlong;
varying float vFresnel;
uniform vec3 uColor;
uniform float uStrength;
uniform float uLengthFalloff;
uniform float uBaseAlpha;
uniform float uFresnelWeight;

void main() {
    float alongFalloff = pow(max(1.0 - vAlong, 0.0), uLengthFalloff);
    float volumetricShape = uBaseAlpha + (uFresnelWeight * vFresnel);
    float alpha = uStrength * alongFalloff * volumetricShape;
    if (alpha <= 0.0005) discard;
    gl_FragColor = vec4(uColor, alpha);
}

