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
import parLedModelUrl from "./models/par_led.fbx?url";
import { RangeVariable } from "../../plugins/RangeVariable";
import { createVolumetricBeamMaterial } from "../../plugins/VolumetricBeamMaterialPlugin";
import { resolvePluginRange } from "../../plugins/RangePluginHelpers";
import {
    LightOcclusionSampler,
    markObjectAsLightNonOccluder,
} from "../../plugins/LightInteractionPlugin";
import {
    prepareTemplateObject,
    cloneTemplateObject,
} from "../../plugins/MeshTemplatePlugin";
import {
    applyMountOrientation,
    placeAttachedToCell,
} from "../../plugins/MountPlacementPlugin";
import {
    alignBoneToDeviceDirection,
    findAimBone,
    getAimAxisLocal,
    getBoneTipDistanceLocal,
} from "../../plugins/AimBonePlugin";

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
    private static readonly MIN_EFFECTIVE_BEAM_DISTANCE = 0.02;
    private static readonly FALLBACK_MESH_COLOR = "#6b89b3";

    private static async loadModel(): Promise<THREE.Object3D> {
        if (this.modelPromise) return this.modelPromise;
        const loader = new FBXLoader();
        this.modelPromise = loader.loadAsync(parLedModelUrl).then((object) => {
            prepareTemplateObject(object, {
                fallbackMeshColor: this.FALLBACK_MESH_COLOR,
                normalizeTemplate: this.normalizeTemplate.bind(this),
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

    public static async render({ position, rotation, mountNormal, boneDirectionX }: DeviceRenderContext): Promise<THREE.Object3D> {
        const template = await this.loadModel();
        const root = cloneTemplateObject(template, this.FALLBACK_MESH_COLOR);
        const spinRadians = rotation?.z ?? rotation?.y ?? 0;
        const mountNormalInput = mountNormal
            ? new THREE.Vector3(mountNormal.x, mountNormal.y, mountNormal.z)
            : this.DEFAULT_MOUNT_NORMAL.clone();
        const resolvedMountNormal = mountNormalInput.lengthSq() > 1e-8
            ? mountNormalInput.normalize()
            : this.DEFAULT_MOUNT_NORMAL.clone();
        applyMountOrientation(root, {
            mountNormal: resolvedMountNormal,
            defaultMountNormal: this.DEFAULT_MOUNT_NORMAL,
            baseAxisLocal: this.BASE_AXIS_LOCAL,
            spinRadians,
        });
        alignBoneToDeviceDirection(root, {
            degrees: boneDirectionX ?? this.BONE_DIRECTION_X,
            axisLocal: this.BONE_ROTATION_AXIS_LOCAL_X,
            degreesOffset: this.BONE_DIRECTION_X_OFFSET,
        });
        const cellCenter = new THREE.Vector3(position.x + 0.5, position.y + 0.5, position.z + 0.5);
        placeAttachedToCell(root, {
            cellCenter,
            normal: resolvedMountNormal,
            attachCellHalfExtent: this.ATTACH_CELL_HALF_EXTENT,
            attachEpsilon: this.ATTACH_EPSILON,
        });

        return root;
    }

    public static controller(context: DeviceControllerContext): DeviceController | null {
        const root = context.object;
        const beamRange = resolvePluginRange(context, {
            pluginKey: this.RANGE_PLUGIN_KEY,
            defaultValue: this.DEFAULT_BEAM_RANGE,
        });
        if (beamRange <= 1e-8) return null;
        const aimBone = findAimBone(root);
        const axisLocal = aimBone
            ? getAimAxisLocal(aimBone)
            : new THREE.Vector3(0, 1, 0);
        const tipDistanceLocal = aimBone
            ? getBoneTipDistanceLocal(aimBone)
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
        const minimumBeamDistanceLocal = this.MIN_EFFECTIVE_BEAM_DISTANCE * localUnitsPerWorld;
        const occlusionSampler = new LightOcclusionSampler(root);
        const rootWorldQuaternion = new THREE.Quaternion();
        const dynamicTipWorld = new THREE.Vector3();
        const beamDirectionWorld = new THREE.Vector3();
        const hitPointWorld = new THREE.Vector3();
        const hitNormalWorld = new THREE.Vector3();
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
        let deferredOcclusionFrame = 0;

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
            beamMaterial = createVolumetricBeamMaterial({
                length: beamLengthLocal,
                lengthFalloffExponent: this.BEAM_LENGTH_FALLOFF_EXPONENT,
                fresnelExponent: this.BEAM_FRESNEL_EXPONENT,
                baseAlpha: this.BEAM_BASE_ALPHA,
                fresnelWeight: this.BEAM_FRESNEL_WEIGHT,
            });
            beam = new THREE.Mesh(beamGeometry, beamMaterial);
            beam.visible = false;
            beam.frustumCulled = false;
            beam.renderOrder = 10;
            beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), beamDirectionRoot);
            beam.position.copy(tipRoot).addScaledVector(beamDirectionRoot, beamLengthLocal * 0.5);
            markObjectAsLightNonOccluder(beam);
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
            markObjectAsLightNonOccluder(focusedLight);
            focusedTarget = new THREE.Object3D();
            focusedTarget.position.copy(targetRoot);
            markObjectAsLightNonOccluder(focusedTarget);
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
                depthTest: true,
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
            markObjectAsLightNonOccluder(projectionDisk);
            root.add(projectionDisk);
        };

        const scheduleDeferredOcclusionUpdate = () => {
            if (controllerDisposed || deferredOcclusionFrame !== 0) return;
            deferredOcclusionFrame = window.requestAnimationFrame(() => {
                deferredOcclusionFrame = 0;
                if (controllerDisposed) return;
                updateBeamOcclusion();
            });
        };

        const updateBeamOcclusion = () => {
            if (!beam || !beamMaterial || !focusedLight || !focusedTarget || !projectionDisk) return;

            root.updateMatrixWorld(true);
            root.getWorldQuaternion(rootWorldQuaternion);
            dynamicTipWorld.copy(tipRoot);
            root.localToWorld(dynamicTipWorld);
            beamDirectionWorld.copy(beamDirectionRoot).applyQuaternion(rootWorldQuaternion).normalize();
            const occlusion = occlusionSampler.sample({
                originWorld: dynamicTipWorld,
                directionWorld: beamDirectionWorld,
                maxDistanceWorld: beamRange,
                outPointWorld: hitPointWorld,
                outNormalWorld: hitNormalWorld,
            });
            const effectiveLengthLocal = Math.max(
                minimumBeamDistanceLocal,
                occlusion.distanceWorld * localUnitsPerWorld,
            );
            const beamScaleY = Math.max(effectiveLengthLocal / beamLengthLocal, 1e-6);
            beam.scale.set(1, beamScaleY, 1);
            beam.position.copy(tipRoot).addScaledVector(beamDirectionRoot, effectiveLengthLocal * 0.5);
            beamMaterial.uniforms.uLength.value = effectiveLengthLocal;

            focusedLight.distance = Math.max(this.MIN_EFFECTIVE_BEAM_DISTANCE, occlusion.distanceWorld);
            focusedTarget.position.copy(tipRoot).addScaledVector(beamDirectionRoot, effectiveLengthLocal);
            focusedTarget.updateMatrixWorld(true);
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
            const dimmer = context.channels.getByType(Channels.Dimmer) / 255;
            const red = context.channels.getByType(Channels.Red) / 255;
            const green = context.channels.getByType(Channels.Green) / 255;
            const blue = context.channels.getByType(Channels.Blue) / 255;
            const colorStrength = Math.max(red, green, blue);
            const alpha = Math.max(0, Math.min(1, dimmer));
            const visible = colorStrength > 1e-3 && alpha > 1e-3;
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
                if (projectionDiskMaterial) {
                    projectionDiskMaterial.opacity = 0;
                }
                return;
            }

            if (!beam || !beamMaterial || !focusedLight || !focusedTarget || !projectionDisk || !projectionDiskMaterial) {
                scheduleLightRigBuild();
                return;
            }

            const saturationScale = colorStrength > 1e-3 ? 1 / colorStrength : 0;
            const saturatedRed = red * saturationScale;
            const saturatedGreen = green * saturationScale;
            const saturatedBlue = blue * saturationScale;

            beamMaterial.uniforms.uColor.value.setRGB(red, green, blue);
            beamMaterial.uniforms.uStrength.value = this.BEAM_INTENSITY * alpha;
            beam.visible = visible;

            focusedLight.color.setRGB(red, green, blue);
            focusedLight.intensity = this.REAL_LIGHT_INTENSITY * alpha;
            focusedLight.visible = visible;

            projectionDiskMaterial.color.setRGB(
                saturatedRed * this.PROJECTION_DISK_INTENSITY,
                saturatedGreen * this.PROJECTION_DISK_INTENSITY,
                saturatedBlue * this.PROJECTION_DISK_INTENSITY,
            );
            projectionDiskMaterial.opacity = visible
                ? this.PROJECTION_DISK_MIN_OPACITY + (
                    (this.PROJECTION_DISK_MAX_OPACITY - this.PROJECTION_DISK_MIN_OPACITY) * alpha
                )
                : 0;
            projectionDisk.visible = visible;
            updateBeamOcclusion();
            scheduleDeferredOcclusionUpdate();
        };

        updateColorFromChannels();
        const unsubscribe = context.channels.subscribe(updateColorFromChannels);

        return {
            dispose: () => {
                controllerDisposed = true;
                if (deferredOcclusionFrame !== 0) {
                    window.cancelAnimationFrame(deferredOcclusionFrame);
                    deferredOcclusionFrame = 0;
                }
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
