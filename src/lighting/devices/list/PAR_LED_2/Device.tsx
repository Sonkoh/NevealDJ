import { PAR_LED } from "../../Categories";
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
import parLedModelUrl from "./models/par_led.fbx?url";
import { RangeVariable } from "../../plugins/RangeVariable";

export default class extends DeviceModel {
    public static ID = "PAR_LED_2";
    public static LABEL = "Par Led RGB";
    public static CATEGORY = PAR_LED;
    public static CHANNELS = [
        Channels.Dimmer,
        Channels.Red,
        Channels.Green,
        Channels.Blue
    ];

    public static PLUGINS = {
        range: new RangeVariable(50, 12),
    };

    public static PRESERVE_PLACEMENT_PREVIEW_OPACITY = true;

    private static modelPromise: Promise<THREE.Object3D> | null = null;
    private static readonly FIT_SIZE = 0.92;
    private static readonly BASE_AXIS_LOCAL = new THREE.Vector3(0, -1, 0);
    private static readonly DEFAULT_MOUNT_NORMAL = new THREE.Vector3(0, -1, 0);
    private static readonly BONE_ROTATION_AXIS_LOCAL_X = new THREE.Vector3(1, 0, 0);
    private static readonly ATTACH_CELL_HALF_EXTENT = 0.5;
    private static readonly ATTACH_EPSILON = 0.001;
    private static readonly BONE_DIRECTION_X = 0;
    private static readonly BONE_DIRECTION_X_OFFSET = -0;
    private static readonly DEFAULT_BEAM_RANGE = 20;
    private static readonly RANGE_PLUGIN_KEY = "range";
    private static readonly BEAM_NEAR_RADIUS = 0.35;
    private static readonly BEAM_FAR_RADIUS = 3.6;
    private static readonly BEAM_INTENSITY = 0.2;
    private static readonly BEAM_LENGTH_FALLOFF_EXPONENT = 0.85;
    private static readonly BEAM_FRESNEL_EXPONENT = 0.85;
    private static readonly BEAM_BASE_ALPHA = 0.4;
    private static readonly BEAM_FRESNEL_WEIGHT = 0.22;
    private static readonly SPOT_EMITTER_OFFSET = 0.08;
    private static readonly REAL_LIGHT_INTENSITY = 2.2;
    private static readonly REAL_LIGHT_ANGLE = THREE.MathUtils.degToRad(8);
    private static readonly REAL_LIGHT_PENUMBRA = 0.25;
    private static readonly REAL_LIGHT_DECAY = 1.3;
    private static readonly PROJECTION_DISK_RADIUS = 0.35;
    private static readonly PROJECTION_DISK_SEGMENTS = 48;
    private static readonly PROJECTION_DISK_INTENSITY = 1.8;
    private static readonly PROJECTION_DISK_MIN_OPACITY = 0.35;
    private static readonly PROJECTION_DISK_MAX_OPACITY = 1;
    private static readonly FALLBACK_MESH_COLOR = "#6b89b3";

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
        this.modelPromise = loader.loadAsync(parLedModelUrl).then((object) => {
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
        const box = new THREE.Box3().setFromObject(root);
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);
        if (size.x <= 0 || size.y <= 0 || size.z <= 0) return;

        root.position.sub(center);

        const maxSize = Math.max(size.x, size.y, size.z);
        const scale = maxSize > 0 ? this.FIT_SIZE / maxSize : 1;
        root.scale.setScalar(scale);
        root.updateMatrixWorld(true);

        const fittedCenter = new THREE.Vector3();
        new THREE.Box3().setFromObject(root).getCenter(fittedCenter);
        root.position.sub(fittedCenter);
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

    private static findAimBone(root: THREE.Object3D): THREE.Bone | null {
        let skeletonBone: THREE.Bone | null = null;
        root.traverse((child) => {
            if (skeletonBone || !(child instanceof THREE.SkinnedMesh)) return;
            const candidate = child.skeleton.bones.find((bone) => {
                const boneName = bone.name.toLowerCase();
                if (boneName.endsWith("_end")) return false;
                const hasParentBone = bone.parent instanceof THREE.Bone;
                const hasChildBone = bone.children.some((node) =>
                    node instanceof THREE.Bone && !node.name.toLowerCase().endsWith("_end"),
                );
                return hasParentBone || hasChildBone;
            }) ?? child.skeleton.bones.find((bone) => !bone.name.toLowerCase().endsWith("_end"));
            if (candidate) {
                skeletonBone = candidate;
            }
        });
        if (skeletonBone) return skeletonBone;

        let fallback: THREE.Bone | null = null;
        let preferred: THREE.Bone | null = null;
        root.traverse((child) => {
            if (!(child instanceof THREE.Bone)) return;
            const boneName = child.name.toLowerCase();
            if (boneName.endsWith("_end")) return;
            if (!fallback) fallback = child;
            const hasMeshChild = child.children.some((node) =>
                node instanceof THREE.Mesh || node instanceof THREE.SkinnedMesh,
            );
            if (hasMeshChild && !preferred) {
                preferred = child;
            }
        });
        return preferred ?? fallback;
    }

    private static setFromUnitVectorsStable(from: THREE.Vector3, to: THREE.Vector3): THREE.Quaternion {
        const fromNorm = from.clone().normalize();
        const toNorm = to.clone().normalize();
        const dot = fromNorm.dot(toNorm);
        if (dot > -0.999999) {
            return new THREE.Quaternion().setFromUnitVectors(fromNorm, toNorm);
        }

        // Anti-parallel vectors are ambiguous and can flip unpredictably.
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

        // Keep the model centered on the two axes orthogonal to the mount normal,
        // then shift only along the mount normal until it touches the neighbor cell.
        const translation = cellCenter.clone().sub(center);
        const normalShift = this.ATTACH_CELL_HALF_EXTENT - support + center.dot(normal) + this.ATTACH_EPSILON;
        translation.addScaledVector(normal, normalShift);
        root.position.copy(translation);
        root.updateMatrixWorld(true);
    }

    private static alignBoneToDeviceDirection(root: THREE.Object3D, boneDirectionXDegrees: number) {
        const bone = this.findAimBone(root);
        if (!bone) return;

        const baseQuaternion = bone.quaternion.clone();
        const baseScale = bone.scale.clone();
        const xRotation = new THREE.Quaternion().setFromAxisAngle(
            this.BONE_ROTATION_AXIS_LOCAL_X,
            THREE.MathUtils.degToRad(boneDirectionXDegrees + this.BONE_DIRECTION_X_OFFSET),
        );
        bone.quaternion.copy(baseQuaternion).multiply(xRotation);
        bone.scale.copy(baseScale);
        bone.updateMatrixWorld(true);
    }

    private static getAimAxisLocal(bone: THREE.Bone): THREE.Vector3 {
        const nextBone = bone.children.find((child) =>
            child instanceof THREE.Bone && !child.name.toLowerCase().endsWith("_end"),
        ) as THREE.Bone | undefined;
        if (nextBone) {
            const axis = nextBone.position.clone();
            if (axis.lengthSq() > 1e-8) return axis.normalize();
        }
        const fallbackEnd = bone.children.find((child) => child instanceof THREE.Bone) as THREE.Bone | undefined;
        if (fallbackEnd) {
            const axis = fallbackEnd.position.clone();
            if (axis.lengthSq() > 1e-8) return axis.normalize();
        }
        return new THREE.Vector3(0, 1, 0);
    }

    private static getBoneTipDistanceLocal(bone: THREE.Bone): number {
        const nextBone = bone.children.find((child) =>
            child instanceof THREE.Bone && !child.name.toLowerCase().endsWith("_end"),
        ) as THREE.Bone | undefined;
        if (nextBone) {
            const length = nextBone.position.length();
            if (length > 1e-4) return length;
        }
        const fallbackEnd = bone.children.find((child) => child instanceof THREE.Bone) as THREE.Bone | undefined;
        if (fallbackEnd) {
            const length = fallbackEnd.position.length();
            if (length > 1e-4) return length;
        }
        return 0.2;
    }

    private static resolveBeamRange(context: DeviceControllerContext): number {
        const pluginRange = context.plugins.get<number>(this.RANGE_PLUGIN_KEY);
        const range = Number(pluginRange);
        if (!Number.isFinite(range)) return this.DEFAULT_BEAM_RANGE;
        return Math.max(0, range);
    }

    public static async render({ position, rotation, mountNormal, boneDirectionX }: DeviceRenderContext): Promise<THREE.Object3D> {
        const template = await this.loadModel();
        const root = this.cloneTemplate(template);
        const spinRadians = rotation?.z ?? rotation?.y ?? 0;
        const mountNormalInput = mountNormal
            ? new THREE.Vector3(mountNormal.x, mountNormal.y, mountNormal.z)
            : this.DEFAULT_MOUNT_NORMAL.clone();
        const resolvedMountNormal = mountNormalInput.lengthSq() > 1e-8
            ? mountNormalInput.normalize()
            : this.DEFAULT_MOUNT_NORMAL.clone();
        this.applyMountOrientation(root, resolvedMountNormal, spinRadians);
        this.alignBoneToDeviceDirection(root, boneDirectionX ?? this.BONE_DIRECTION_X);
        const cellCenter = new THREE.Vector3(position.x + 0.5, position.y + 0.5, position.z + 0.5);
        this.placeAttachedToCell(root, cellCenter, resolvedMountNormal);

        return root;
    }

    public static controller(context: DeviceControllerContext): DeviceController | null {
        const root = context.object;
        const beamRange = this.resolveBeamRange(context);
        if (beamRange <= 1e-8) return null;
        const aimBone = this.findAimBone(root);
        const axisLocal = aimBone
            ? this.getAimAxisLocal(aimBone)
            : new THREE.Vector3(0, 1, 0);
        const tipDistanceLocal = aimBone
            ? this.getBoneTipDistanceLocal(aimBone)
            : 0.2;
        root.updateMatrixWorld(true);

        const orientationQuaternionWorld = new THREE.Quaternion();
        if (aimBone) {
            aimBone.getWorldQuaternion(orientationQuaternionWorld);
        } else {
            root.getWorldQuaternion(orientationQuaternionWorld);
        }
        const aimDirectionWorld = axisLocal.clone().applyQuaternion(orientationQuaternionWorld).normalize();
        if (aimDirectionWorld.lengthSq() <= 1e-8) return null;

        const tipWorld = aimBone
            ? aimBone.localToWorld(
                axisLocal.clone().multiplyScalar(tipDistanceLocal + this.SPOT_EMITTER_OFFSET),
            )
            : root.localToWorld(axisLocal.clone().multiplyScalar(tipDistanceLocal + this.SPOT_EMITTER_OFFSET));
        const targetWorld = tipWorld.clone().addScaledVector(aimDirectionWorld, beamRange);
        const tipRoot = root.worldToLocal(tipWorld.clone());
        const targetRoot = root.worldToLocal(targetWorld.clone());
        const beamVectorRoot = targetRoot.clone().sub(tipRoot);
        const beamLengthLocal = beamVectorRoot.length();
        if (beamLengthLocal <= 1e-8) return null;
        const beamDirectionRoot = beamVectorRoot.clone().multiplyScalar(1 / beamLengthLocal);
        if (beamDirectionRoot.lengthSq() <= 1e-8) return null;
        const localUnitsPerWorld = beamLengthLocal / beamRange;
        const beamNearRadiusLocal = this.BEAM_NEAR_RADIUS * localUnitsPerWorld;
        const beamFarRadiusLocal = this.BEAM_FAR_RADIUS * localUnitsPerWorld;
        let beamGeometry: THREE.CylinderGeometry | null = null;
        let beamMaterial: THREE.ShaderMaterial | null = null;
        let beam: THREE.Mesh | null = null;
        let focusedLight: THREE.SpotLight | null = null;
        let focusedTarget: THREE.Object3D | null = null;
        let projectionDiskGeometry: THREE.CircleGeometry | null = null;
        let projectionDiskMaterial: THREE.MeshBasicMaterial | null = null;
        let projectionDisk: THREE.Mesh | null = null;
        let lightRigBuildScheduled = false;
        let controllerDisposed = false;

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
            beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), beamDirectionRoot);
            beam.position.copy(tipRoot).addScaledVector(beamDirectionRoot, beamLengthLocal * 0.5);
            root.add(beam);

            focusedLight = new THREE.SpotLight(
                "#ffffff",
                0,
                Math.max(1e-3, beamRange),
                this.REAL_LIGHT_ANGLE,
                this.REAL_LIGHT_PENUMBRA,
                this.REAL_LIGHT_DECAY,
            );
            focusedLight.castShadow = false;
            focusedLight.visible = false;
            focusedLight.position.copy(tipRoot);
            focusedTarget = new THREE.Object3D();
            focusedTarget.position.copy(targetRoot);
            root.add(focusedLight);
            root.add(focusedTarget);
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
                .copy(tipRoot)
                .addScaledVector(beamDirectionRoot, 0.01 * localUnitsPerWorld);
            projectionDisk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), beamDirectionRoot);
            root.add(projectionDisk);
        };

        const scheduleLightRigBuild = () => {
            if (lightRigBuildScheduled || controllerDisposed) return;
            lightRigBuildScheduled = true;
            window.setTimeout(() => {
                lightRigBuildScheduled = false;
                if (controllerDisposed) return;
                ensureLightRig();
                updateColorFromChannels();
            }, 0);
        };

        const updateColorFromChannels = () => {
            const red = context.channels.getByType(Channels.Red) / 255;
            const green = context.channels.getByType(Channels.Green) / 255;
            const blue = context.channels.getByType(Channels.Blue) / 255;
            const brightness = Math.max(red, green, blue);
            const visible = brightness > 1e-3;
            if (!visible) {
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
                return;
            }

            if (!beam || !beamMaterial || !focusedLight || !projectionDisk || !projectionDiskMaterial) {
                scheduleLightRigBuild();
                return;
            }

            const saturationScale = visible ? 1 / brightness : 0;
            const saturatedRed = red * saturationScale;
            const saturatedGreen = green * saturationScale;
            const saturatedBlue = blue * saturationScale;

            beamMaterial.uniforms.uColor.value.setRGB(red, green, blue);
            beamMaterial.uniforms.uStrength.value = this.BEAM_INTENSITY * brightness;
            beam.visible = visible;

            focusedLight.color.setRGB(red, green, blue);
            focusedLight.intensity = this.REAL_LIGHT_INTENSITY * brightness;
            focusedLight.visible = visible;

            projectionDiskMaterial.color.setRGB(
                saturatedRed * this.PROJECTION_DISK_INTENSITY,
                saturatedGreen * this.PROJECTION_DISK_INTENSITY,
                saturatedBlue * this.PROJECTION_DISK_INTENSITY,
            );
            projectionDiskMaterial.opacity = visible
                ? this.PROJECTION_DISK_MIN_OPACITY + (
                    (this.PROJECTION_DISK_MAX_OPACITY - this.PROJECTION_DISK_MIN_OPACITY) * brightness
                )
                : 0;
            projectionDisk.visible = visible;
        };

        updateColorFromChannels();
        const unsubscribe = context.channels.subscribe(updateColorFromChannels);

        return {
            dispose: () => {
                controllerDisposed = true;
                unsubscribe();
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
