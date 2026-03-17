import { BEAM } from "../../Categories";
import { Channels } from "../../Channel";
import {
    DeviceModel,
    type DeviceController,
    type DeviceControllerContext,
    type DeviceRenderContext,
} from "../../DeviceModel";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import beamModelUrl from "./models/beam.fbx?url";
import { RangeVariable } from "../../plugins/RangeVariable";

type MotorAxisState = {
    current: number;
    target: number;
    velocity: number;
    maxSpeed: number;
    acceleration: number;
};

export default class extends DeviceModel {
    public static ID = "BEAM_1";
    public static LABEL = "Basic Beam";
    public static CATEGORY = BEAM;
    public static CHANNELS = [
        Channels.Pan,
        Channels.Tilt,
        Channels.Color,
        Channels.Dimmer,
    ];

    public static PLUGINS = {
        range: new RangeVariable(50, 30),
    };

    public static PRESERVE_PLACEMENT_PREVIEW_OPACITY = true;

    private static modelPromise: Promise<THREE.Object3D> | null = null;
    private static readonly FOOTPRINT_SIZE = 1;
    private static readonly MIN_AXIS_SIZE = 1e-4;
    private static readonly MAX_AXIS_SCALE = 25;
    private static readonly BASE_AXIS_LOCAL = new THREE.Vector3(0, -1, 0);
    private static readonly DEFAULT_MOUNT_NORMAL = new THREE.Vector3(0, -1, 0);
    private static readonly ATTACH_CELL_HALF_EXTENT = 0.5;
    private static readonly ATTACH_EPSILON = 0.001;
    private static readonly FALLBACK_MESH_COLOR = "#6b89b3";
    private static readonly PAN_RANGE_DEGREES = 540;
    private static readonly TILT_RANGE_DEGREES = 270;
    private static readonly PAN_FULL_TRAVEL_SECONDS = 2.4;
    private static readonly TILT_FULL_TRAVEL_SECONDS = 1.8;
    private static readonly MOTOR_ACCELERATION_SECONDS = 0.22;
    private static readonly MOTOR_POSITION_EPSILON_RADIANS = THREE.MathUtils.degToRad(0.05);
    private static readonly MOTOR_SPEED_EPSILON = THREE.MathUtils.degToRad(0.05);
    private static readonly PAN_DIRECTION = 1;
    private static readonly TILT_DIRECTION = 1;
    private static readonly PAN_AXIS_FALLBACK = new THREE.Vector3(0, 1, 0);
    private static readonly TILT_AXIS_PRIMARY = new THREE.Vector3(0, 0, 1);
    private static readonly TILT_AXIS_SECONDARY = new THREE.Vector3(1, 0, 0);
    private static readonly AIM_AXIS_FALLBACK = new THREE.Vector3(0, 1, 0);
    private static readonly DEFAULT_BEAM_RANGE = 20;
    private static readonly RANGE_PLUGIN_KEY = "range";
    private static readonly BEAM_NEAR_RADIUS = 0.25;
    private static readonly BEAM_FAR_RADIUS = 0.25;
    private static readonly BEAM_INTENSITY = 0.24;
    private static readonly BEAM_LENGTH_FALLOFF_EXPONENT = 0.85;
    private static readonly BEAM_FRESNEL_EXPONENT = 0.85;
    private static readonly BEAM_BASE_ALPHA = 0.4;
    private static readonly BEAM_FRESNEL_WEIGHT = 0.22;
    private static readonly SPOT_EMITTER_OFFSET = 0.06;
    private static readonly REAL_LIGHT_INTENSITY = 2.6;
    private static readonly REAL_LIGHT_ANGLE = THREE.MathUtils.degToRad(6);
    private static readonly REAL_LIGHT_PENUMBRA = 0.2;
    private static readonly REAL_LIGHT_DECAY = 1.3;
    private static readonly PROJECTION_DISK_RADIUS = 0.2;
    private static readonly PROJECTION_DISK_SEGMENTS = 48;
    private static readonly PROJECTION_DISK_INTENSITY = 1.8;
    private static readonly PROJECTION_DISK_MIN_OPACITY = 0.3;
    private static readonly PROJECTION_DISK_MAX_OPACITY = 0.95;
    private static readonly COLOR_OPEN_THRESHOLD = 0.04;
    private static readonly COLOR_WHEEL_SATURATION = 1;
    private static readonly COLOR_WHEEL_LIGHTNESS = 0.5;

    private static cloneMeshMaterial(
        material: THREE.Material | THREE.Material[] | null | undefined,
    ): THREE.Material | THREE.Material[] {
        if (Array.isArray(material)) {
            return material.map((entry) =>
                entry ? entry.clone() : new THREE.MeshStandardMaterial({ color: this.FALLBACK_MESH_COLOR }),
            );
        }
        if (material) {
            return material.clone();
        }
        return new THREE.MeshStandardMaterial({ color: this.FALLBACK_MESH_COLOR });
    }

    private static async loadModel(): Promise<THREE.Object3D> {
        if (this.modelPromise) return this.modelPromise;
        const loader = new FBXLoader();
        this.modelPromise = loader.loadAsync(beamModelUrl).then((object) => {
            this.normalizeTemplate(object);
            object.traverse((child) => {
                if (!(child instanceof THREE.Mesh)) return;
                child.castShadow = true;
                child.receiveShadow = true;
                child.material = this.cloneMeshMaterial(child.material);
            });
            return object;
        });
        return this.modelPromise;
    }

    private static normalizeTemplate(root: THREE.Object3D) {
        root.position.set(0, 0, 0);
        root.updateMatrixWorld(true);

        const initialBox = new THREE.Box3().setFromObject(root);
        const initialSize = new THREE.Vector3();
        initialBox.getSize(initialSize);
        if (initialSize.x <= 0 || initialSize.y <= 0 || initialSize.z <= 0) return;

        // Normalize footprint to exactly 1x1 on the ground plane (XZ).
        const safeSizeX = Math.max(initialSize.x, this.MIN_AXIS_SIZE);
        const safeSizeZ = Math.max(initialSize.z, this.MIN_AXIS_SIZE);
        const scaleX = Math.min(this.FOOTPRINT_SIZE / safeSizeX, this.MAX_AXIS_SCALE);
        const scaleZ = Math.min(this.FOOTPRINT_SIZE / safeSizeZ, this.MAX_AXIS_SCALE);
        // Keep vertical scale coherent with footprint scaling to avoid extreme height.
        const scaleY = Math.min(Math.min(scaleX, scaleZ), this.MAX_AXIS_SCALE);
        root.scale.set(
            root.scale.x * scaleX,
            root.scale.y * scaleY,
            root.scale.z * scaleZ,
        );
        root.updateMatrixWorld(true);

        const fittedBox = new THREE.Box3().setFromObject(root);
        const centerX = (fittedBox.min.x + fittedBox.max.x) * 0.5;
        const centerZ = (fittedBox.min.z + fittedBox.max.z) * 0.5;
        const baseY = fittedBox.min.y;
        root.position.set(
            root.position.x - centerX,
            root.position.y - baseY,
            root.position.z - centerZ,
        );
        root.updateMatrixWorld(true);
    }

    private static cloneTemplate(template: THREE.Object3D): THREE.Object3D {
        const root = SkeletonUtils.clone(template);
        root.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return;
            const meshUserData = child.userData as Record<string, unknown>;
            meshUserData.__skipGeometryDispose = true;
            child.material = this.cloneMeshMaterial(child.material);
        });
        return root;
    }

    private static isTerminalBone(bone: THREE.Bone): boolean {
        return bone.name.toLowerCase().endsWith("_end");
    }

    private static findPanTiltBones(root: THREE.Object3D): { panBone: THREE.Bone | null; tiltBone: THREE.Bone | null } {
        const activeBones: THREE.Bone[] = [];
        root.traverse((child) => {
            if (!(child instanceof THREE.Bone)) return;
            if (this.isTerminalBone(child)) return;
            activeBones.push(child);
        });

        for (const panCandidate of activeBones) {
            const tiltCandidate = panCandidate.children.find((node) =>
                node instanceof THREE.Bone && !this.isTerminalBone(node),
            ) as THREE.Bone | undefined;
            if (!tiltCandidate) continue;
            return {
                panBone: panCandidate,
                tiltBone: tiltCandidate,
            };
        }

        if (activeBones.length >= 2) {
            return {
                panBone: activeBones[0],
                tiltBone: activeBones[1],
            };
        }

        if (activeBones.length === 1) {
            return {
                panBone: activeBones[0],
                tiltBone: null,
            };
        }

        return {
            panBone: null,
            tiltBone: null,
        };
    }

    private static resolvePanAxisLocal(panBone: THREE.Bone, tiltBone: THREE.Bone | null): THREE.Vector3 {
        if (tiltBone && tiltBone.parent === panBone && tiltBone.position.lengthSq() > 1e-8) {
            return tiltBone.position.clone().normalize();
        }
        return this.PAN_AXIS_FALLBACK.clone();
    }

    private static resolveTiltAxisLocal(panAxisLocal: THREE.Vector3): THREE.Vector3 {
        const primary = this.TILT_AXIS_PRIMARY.clone().normalize();
        if (Math.abs(primary.dot(panAxisLocal)) < 0.98) {
            return primary;
        }
        return this.TILT_AXIS_SECONDARY.clone().normalize();
    }

    private static getAimAxisLocal(tiltBone: THREE.Bone): THREE.Vector3 {
        const childBone = tiltBone.children.find((child) =>
            child instanceof THREE.Bone && !this.isTerminalBone(child),
        ) as THREE.Bone | undefined;
        if (childBone && childBone.position.lengthSq() > 1e-8) {
            return childBone.position.clone().normalize();
        }

        const fallbackEndBone = tiltBone.children.find((child) => child instanceof THREE.Bone) as THREE.Bone | undefined;
        if (fallbackEndBone && fallbackEndBone.position.lengthSq() > 1e-8) {
            return fallbackEndBone.position.clone().normalize();
        }

        return this.AIM_AXIS_FALLBACK.clone();
    }

    private static getBoneTipDistanceLocal(tiltBone: THREE.Bone): number {
        const childBone = tiltBone.children.find((child) =>
            child instanceof THREE.Bone && !this.isTerminalBone(child),
        ) as THREE.Bone | undefined;
        if (childBone) {
            const length = childBone.position.length();
            if (length > 1e-4) return length;
        }

        const fallbackEndBone = tiltBone.children.find((child) => child instanceof THREE.Bone) as THREE.Bone | undefined;
        if (fallbackEndBone) {
            const length = fallbackEndBone.position.length();
            if (length > 1e-4) return length;
        }

        return 0.2;
    }

    private static setBeamColorFromColorChannel(colorValue: number, target: THREE.Color) {
        const normalized = THREE.MathUtils.clamp(colorValue, 0, 255) / 255;
        if (normalized <= this.COLOR_OPEN_THRESHOLD) {
            target.setRGB(1, 1, 1);
            return;
        }
        const hue = (normalized - this.COLOR_OPEN_THRESHOLD) / (1 - this.COLOR_OPEN_THRESHOLD);
        target.setHSL(hue, this.COLOR_WHEEL_SATURATION, this.COLOR_WHEEL_LIGHTNESS);
    }

    private static setFromUnitVectorsStable(from: THREE.Vector3, to: THREE.Vector3): THREE.Quaternion {
        const fromNorm = from.clone().normalize();
        const toNorm = to.clone().normalize();
        const dot = fromNorm.dot(toNorm);
        if (dot > -0.999999) {
            return new THREE.Quaternion().setFromUnitVectors(fromNorm, toNorm);
        }

        const axis = new THREE.Vector3(1, 0, 0).cross(fromNorm);
        if (axis.lengthSq() <= 1e-8) {
            axis.set(0, 0, 1).cross(fromNorm);
        }
        axis.normalize();
        return new THREE.Quaternion().setFromAxisAngle(axis, Math.PI);
    }

    private static applyMountOrientation(root: THREE.Object3D, mountNormal: THREE.Vector3, spinRadians: number) {
        const resolvedNormal = mountNormal.lengthSq() > 1e-8
            ? mountNormal.clone().normalize()
            : this.DEFAULT_MOUNT_NORMAL.clone();
        const mountQuaternion = this.setFromUnitVectorsStable(this.BASE_AXIS_LOCAL, resolvedNormal);
        const spinQuaternion = new THREE.Quaternion().setFromAxisAngle(resolvedNormal, spinRadians);
        root.quaternion.copy(spinQuaternion.multiply(mountQuaternion));
    }

    private static placeAttachedToCell(
        root: THREE.Object3D,
        cellCenter: THREE.Vector3,
        normal: THREE.Vector3,
    ) {
        if (normal.lengthSq() <= 1e-8) {
            root.position.copy(cellCenter);
            root.updateMatrixWorld(true);
            return;
        }

        root.position.set(0, 0, 0);
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        if (box.isEmpty()) {
            root.position.copy(cellCenter);
            root.updateMatrixWorld(true);
            return;
        }

        const center = new THREE.Vector3();
        box.getCenter(center);

        const { min, max } = box;
        const corners = [
            new THREE.Vector3(min.x, min.y, min.z),
            new THREE.Vector3(min.x, min.y, max.z),
            new THREE.Vector3(min.x, max.y, min.z),
            new THREE.Vector3(min.x, max.y, max.z),
            new THREE.Vector3(max.x, min.y, min.z),
            new THREE.Vector3(max.x, min.y, max.z),
            new THREE.Vector3(max.x, max.y, min.z),
            new THREE.Vector3(max.x, max.y, max.z),
        ];
        let support = -Infinity;
        corners.forEach((corner) => {
            support = Math.max(support, corner.dot(normal));
        });
        if (!Number.isFinite(support)) {
            root.position.copy(cellCenter);
            root.updateMatrixWorld(true);
            return;
        }

        const translation = cellCenter.clone().sub(center);
        const normalShift = this.ATTACH_CELL_HALF_EXTENT - support + center.dot(normal) + this.ATTACH_EPSILON;
        translation.addScaledVector(normal, normalShift);
        root.position.copy(translation);
        root.updateMatrixWorld(true);
    }

    public static async render({ position, mountNormal }: DeviceRenderContext): Promise<THREE.Object3D> {
        const template = await this.loadModel();
        const root = this.cloneTemplate(template);
        const spinRadians = 0;
        const mountNormalInput = mountNormal
            ? new THREE.Vector3(mountNormal.x, mountNormal.y, mountNormal.z)
            : this.DEFAULT_MOUNT_NORMAL.clone();
        const resolvedMountNormal = mountNormalInput.lengthSq() > 1e-8
            ? mountNormalInput.normalize()
            : this.DEFAULT_MOUNT_NORMAL.clone();
        this.applyMountOrientation(root, resolvedMountNormal, spinRadians);
        const cellCenter = new THREE.Vector3(position.x + 0.5, position.y + 0.5, position.z + 0.5);
        this.placeAttachedToCell(root, cellCenter, resolvedMountNormal);
        return root;
    }

    private static mapDmxToAxisRadians(value: number, rangeDegrees: number, direction: number): number {
        const normalized = THREE.MathUtils.clamp(value, 0, 255) / 255;
        return THREE.MathUtils.degToRad(rangeDegrees) * normalized * direction;
    }

    private static mapDmxToCenteredAxisRadians(value: number, rangeDegrees: number, direction: number): number {
        const normalized = THREE.MathUtils.clamp(value, 0, 255) / 255;
        const centered = normalized - 0.5;
        return THREE.MathUtils.degToRad(rangeDegrees) * centered * direction;
    }

    private static resolveBeamRange(context: DeviceControllerContext): number {
        const pluginRange = context.plugins.get<number>(this.RANGE_PLUGIN_KEY);
        const range = Number(pluginRange);
        if (!Number.isFinite(range)) return this.DEFAULT_BEAM_RANGE;
        return Math.max(0, range);
    }

    private static isAxisSettled(state: MotorAxisState): boolean {
        return Math.abs(state.target - state.current) <= this.MOTOR_POSITION_EPSILON_RADIANS
            && Math.abs(state.velocity) <= this.MOTOR_SPEED_EPSILON;
    }

    private static stepMotorAxis(state: MotorAxisState, deltaSeconds: number): boolean {
        if (deltaSeconds <= 0) return false;
        const previousCurrent = state.current;
        const previousVelocity = state.velocity;

        const distance = state.target - state.current;
        const distanceAbs = Math.abs(distance);
        const speedAbs = Math.abs(state.velocity);

        if (distanceAbs <= this.MOTOR_POSITION_EPSILON_RADIANS && speedAbs <= this.MOTOR_SPEED_EPSILON) {
            state.current = state.target;
            state.velocity = 0;
            return Math.abs(state.current - previousCurrent) > 1e-8 || Math.abs(state.velocity - previousVelocity) > 1e-8;
        }

        const directionToTarget = distanceAbs > this.MOTOR_POSITION_EPSILON_RADIANS
            ? Math.sign(distance)
            : 0;
        const acceleration = Math.max(state.acceleration, 1e-6);
        const brakingDistance = (speedAbs * speedAbs) / (2 * acceleration);

        let nextSpeedAbs = speedAbs;
        if (directionToTarget === 0 || brakingDistance >= distanceAbs) {
            nextSpeedAbs = Math.max(0, speedAbs - acceleration * deltaSeconds);
        } else {
            nextSpeedAbs = Math.min(state.maxSpeed, speedAbs + acceleration * deltaSeconds);
        }

        let nextVelocity = directionToTarget === 0
            ? Math.sign(state.velocity || 1) * nextSpeedAbs
            : directionToTarget * nextSpeedAbs;
        let delta = nextVelocity * deltaSeconds;

        if (Math.abs(delta) > distanceAbs) {
            delta = distance;
            nextVelocity = 0;
        }

        state.current += delta;
        state.velocity = nextVelocity;

        if (Math.abs(state.target - state.current) <= this.MOTOR_POSITION_EPSILON_RADIANS
            && Math.abs(state.velocity) <= this.MOTOR_SPEED_EPSILON
        ) {
            state.current = state.target;
            state.velocity = 0;
        }

        return Math.abs(state.current - previousCurrent) > 1e-8 || Math.abs(state.velocity - previousVelocity) > 1e-8;
    }

    public static controller(context: DeviceControllerContext): DeviceController | null {
        const root = context.object;
        const { panBone, tiltBone } = this.findPanTiltBones(root);
        if (!panBone || !tiltBone) return null;

        const panAxisLocal = this.resolvePanAxisLocal(panBone, tiltBone);
        const tiltAxisLocal = this.resolveTiltAxisLocal(panAxisLocal);
        const panBaseQuaternion = panBone.quaternion.clone();
        const tiltBaseQuaternion = tiltBone.quaternion.clone();
        const panRotation = new THREE.Quaternion();
        const tiltRotation = new THREE.Quaternion();
        const panRangeRadians = THREE.MathUtils.degToRad(this.PAN_RANGE_DEGREES);
        const tiltRangeRadians = THREE.MathUtils.degToRad(this.TILT_RANGE_DEGREES);
        const aimAxisLocal = this.getAimAxisLocal(tiltBone);
        const tipDistanceLocal = this.getBoneTipDistanceLocal(tiltBone);
        const configuredBeamRange = this.resolveBeamRange(context);
        const rangeEnabled = configuredBeamRange > 1e-3;
        const beamRange = Math.max(configuredBeamRange, 1e-3);

        const panState: MotorAxisState = {
            current: this.mapDmxToAxisRadians(
                context.channels.getByType(Channels.Pan),
                this.PAN_RANGE_DEGREES,
                this.PAN_DIRECTION,
            ),
            target: 0,
            velocity: 0,
            maxSpeed: panRangeRadians / this.PAN_FULL_TRAVEL_SECONDS,
            acceleration: (panRangeRadians / this.PAN_FULL_TRAVEL_SECONDS) / this.MOTOR_ACCELERATION_SECONDS,
        };
        panState.target = panState.current;

        const tiltState: MotorAxisState = {
            current: this.mapDmxToCenteredAxisRadians(
                context.channels.getByType(Channels.Tilt),
                this.TILT_RANGE_DEGREES,
                this.TILT_DIRECTION,
            ),
            target: 0,
            velocity: 0,
            maxSpeed: tiltRangeRadians / this.TILT_FULL_TRAVEL_SECONDS,
            acceleration: (tiltRangeRadians / this.TILT_FULL_TRAVEL_SECONDS) / this.MOTOR_ACCELERATION_SECONDS,
        };
        tiltState.target = tiltState.current;

        const applyCurrentAngles = () => {
            panRotation.setFromAxisAngle(panAxisLocal, panState.current);
            panBone.quaternion.copy(panBaseQuaternion).multiply(panRotation);

            tiltRotation.setFromAxisAngle(tiltAxisLocal, tiltState.current);
            tiltBone.quaternion.copy(tiltBaseQuaternion).multiply(tiltRotation);
        };

        root.updateMatrixWorld(true);
        const tiltBoneWorldPosition = tiltBone.getWorldPosition(new THREE.Vector3());
        const axisProbeWorldPosition = tiltBone.localToWorld(aimAxisLocal.clone());
        const worldUnitsPerLocal = Math.max(axisProbeWorldPosition.distanceTo(tiltBoneWorldPosition), 1e-6);
        const localUnitsPerWorld = 1 / worldUnitsPerLocal;
        const beamLengthLocal = beamRange * localUnitsPerWorld;
        const beamNearRadiusLocal = this.BEAM_NEAR_RADIUS * localUnitsPerWorld;
        const beamFarRadiusLocal = this.BEAM_FAR_RADIUS * localUnitsPerWorld;
        const emitterDistanceLocal = tipDistanceLocal + this.SPOT_EMITTER_OFFSET;
        const beamDirectionQuaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), aimAxisLocal);
        const projectionDirectionQuaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), aimAxisLocal);
        const beamColor = new THREE.Color("#ffffff");
        const projectionColor = new THREE.Color("#ffffff");

        let beamGeometry: THREE.CylinderGeometry | null = null;
        let beamMaterial: THREE.ShaderMaterial | null = null;
        let beam: THREE.Mesh | null = null;
        let focusedLight: THREE.SpotLight | null = null;
        let focusedTarget: THREE.Object3D | null = null;
        let projectionDiskGeometry: THREE.CircleGeometry | null = null;
        let projectionDiskMaterial: THREE.MeshBasicMaterial | null = null;
        let projectionDisk: THREE.Mesh | null = null;

        const ensureLightRig = () => {
            if (beam && beamMaterial && focusedLight && focusedTarget && projectionDisk && projectionDiskMaterial) {
                return;
            }

            beamGeometry = new THREE.CylinderGeometry(
                beamFarRadiusLocal,
                beamNearRadiusLocal,
                beamLengthLocal,
                24,
                1,
                true,
            );
            beamMaterial = new THREE.ShaderMaterial({
                transparent: true,
                depthWrite: false,
                depthTest: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide,
                toneMapped: false,
                uniforms: {
                    uColor: { value: new THREE.Color("#ffffff") },
                    uStrength: { value: 0 },
                    uLength: { value: beamLengthLocal },
                    uLengthFalloff: { value: this.BEAM_LENGTH_FALLOFF_EXPONENT },
                    uFresnelExponent: { value: this.BEAM_FRESNEL_EXPONENT },
                    uBaseAlpha: { value: this.BEAM_BASE_ALPHA },
                    uFresnelWeight: { value: this.BEAM_FRESNEL_WEIGHT },
                },
                vertexShader: `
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
                `,
                fragmentShader: `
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
                `,
            });
            beam = new THREE.Mesh(beamGeometry, beamMaterial);
            beam.visible = false;
            beam.frustumCulled = false;
            beam.renderOrder = 10;
            beam.quaternion.copy(beamDirectionQuaternion);
            beam.position.copy(aimAxisLocal).multiplyScalar(emitterDistanceLocal + (beamLengthLocal * 0.5));
            tiltBone.add(beam);

            focusedLight = new THREE.SpotLight(
                "#ffffff",
                0,
                beamRange,
                this.REAL_LIGHT_ANGLE,
                this.REAL_LIGHT_PENUMBRA,
                this.REAL_LIGHT_DECAY,
            );
            focusedLight.castShadow = false;
            focusedLight.visible = false;
            focusedLight.position.copy(aimAxisLocal).multiplyScalar(emitterDistanceLocal);
            focusedTarget = new THREE.Object3D();
            focusedTarget.position.copy(aimAxisLocal).multiplyScalar(emitterDistanceLocal + beamLengthLocal);
            tiltBone.add(focusedLight);
            tiltBone.add(focusedTarget);
            focusedLight.target = focusedTarget;

            projectionDiskGeometry = new THREE.CircleGeometry(
                this.PROJECTION_DISK_RADIUS * localUnitsPerWorld,
                this.PROJECTION_DISK_SEGMENTS,
            );
            projectionDiskMaterial = new THREE.MeshBasicMaterial({
                color: "#ffffff",
                side: THREE.FrontSide,
                transparent: true,
                opacity: 0,
                depthWrite: false,
                depthTest: false,
                toneMapped: false,
            });
            projectionDisk = new THREE.Mesh(projectionDiskGeometry, projectionDiskMaterial);
            projectionDisk.visible = false;
            projectionDisk.frustumCulled = false;
            projectionDisk.renderOrder = 11;
            projectionDisk.position
                .copy(aimAxisLocal)
                .multiplyScalar(emitterDistanceLocal + (0.01 * localUnitsPerWorld));
            projectionDisk.quaternion.copy(projectionDirectionQuaternion);
            tiltBone.add(projectionDisk);
        };

        let disposed = false;
        let animationFrameId = 0;
        let previousTimestamp: number | null = null;

        const ensureAnimationLoop = () => {
            if (disposed || animationFrameId !== 0) return;
            animationFrameId = window.requestAnimationFrame(stepFrame);
        };

        const updateTargetsFromChannels = () => {
            panState.target = this.mapDmxToAxisRadians(
                context.channels.getByType(Channels.Pan),
                this.PAN_RANGE_DEGREES,
                this.PAN_DIRECTION,
            );
            tiltState.target = this.mapDmxToCenteredAxisRadians(
                context.channels.getByType(Channels.Tilt),
                this.TILT_RANGE_DEGREES,
                this.TILT_DIRECTION,
            );
            if (!this.isAxisSettled(panState) || !this.isAxisSettled(tiltState)) {
                ensureAnimationLoop();
            }
        };

        const updateBeamFromChannels = () => {
            const dimmer = context.channels.getByType(Channels.Dimmer) / 255;
            this.setBeamColorFromColorChannel(context.channels.getByType(Channels.Color), beamColor);
            if (!rangeEnabled) {
                if (beam) {
                    beam.visible = false;
                }
                if (focusedLight) {
                    focusedLight.intensity = 0;
                    focusedLight.visible = false;
                }
                if (projectionDisk) {
                    projectionDisk.visible = false;
                }
                if (projectionDiskMaterial) {
                    projectionDiskMaterial.opacity = 0;
                }
                return;
            }
            const visible = dimmer > 1e-3;

            if (!beam || !beamMaterial || !focusedLight || !projectionDisk || !projectionDiskMaterial) {
                ensureLightRig();
            }
            if (!beam || !beamMaterial || !focusedLight || !projectionDisk || !projectionDiskMaterial) {
                return;
            }

            if (!visible) {
                beam.visible = false;
                focusedLight.intensity = 0;
                focusedLight.visible = false;
                projectionDisk.visible = false;
                projectionDiskMaterial.opacity = 0;
                return;
            }

            beamMaterial.uniforms.uColor.value.copy(beamColor);
            beamMaterial.uniforms.uStrength.value = this.BEAM_INTENSITY * dimmer;
            beam.visible = true;

            focusedLight.color.copy(beamColor);
            focusedLight.intensity = this.REAL_LIGHT_INTENSITY * dimmer;
            focusedLight.visible = true;

            projectionColor.copy(beamColor).multiplyScalar(this.PROJECTION_DISK_INTENSITY);
            projectionDiskMaterial.color.copy(projectionColor);
            projectionDiskMaterial.opacity = this.PROJECTION_DISK_MIN_OPACITY + (
                (this.PROJECTION_DISK_MAX_OPACITY - this.PROJECTION_DISK_MIN_OPACITY) * dimmer
            );
            projectionDisk.visible = true;
        };

        const stepFrame = (timestamp: number) => {
            if (disposed) return;
            animationFrameId = 0;

            const deltaSeconds = previousTimestamp == null
                ? 1 / 60
                : Math.min((timestamp - previousTimestamp) / 1000, 0.05);
            previousTimestamp = timestamp;

            const panChanged = this.stepMotorAxis(panState, deltaSeconds);
            const tiltChanged = this.stepMotorAxis(tiltState, deltaSeconds);
            if (panChanged || tiltChanged) {
                applyCurrentAngles();
            }

            if (!this.isAxisSettled(panState) || !this.isAxisSettled(tiltState)) {
                animationFrameId = window.requestAnimationFrame(stepFrame);
                return;
            }

            previousTimestamp = null;
        };

        applyCurrentAngles();
        if (rangeEnabled) {
            ensureLightRig();
        }
        updateBeamFromChannels();
        const unsubscribe = context.channels.subscribe(() => {
            updateTargetsFromChannels();
            updateBeamFromChannels();
        });
        updateTargetsFromChannels();

        return {
            dispose: () => {
                disposed = true;
                unsubscribe();
                if (animationFrameId !== 0) {
                    window.cancelAnimationFrame(animationFrameId);
                    animationFrameId = 0;
                }

                if (beam && beam.parent) {
                    beam.parent.remove(beam);
                }
                if (focusedLight && focusedLight.parent) {
                    focusedLight.parent.remove(focusedLight);
                }
                if (focusedTarget && focusedTarget.parent) {
                    focusedTarget.parent.remove(focusedTarget);
                }
                if (projectionDisk && projectionDisk.parent) {
                    projectionDisk.parent.remove(projectionDisk);
                }

                beamGeometry?.dispose();
                beamMaterial?.dispose();
                projectionDiskGeometry?.dispose();
                projectionDiskMaterial?.dispose();
            },
        };
    }
}
