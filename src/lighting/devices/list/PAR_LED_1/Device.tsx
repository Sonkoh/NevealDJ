import { PAR_LED } from "../../Categories";
import { Channels } from "../../Channel";
import { DeviceModel, type DeviceRenderContext } from "../../DeviceModel";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import parLedModelUrl from "./models/par_led.fbx?url";

export default class extends DeviceModel {
    public static ID = "PAR_LED_1";
    public static LABEL = "Par Led RGB";
    public static CATEGORY = PAR_LED;
    public static CHANNELS = [
        Channels.Red,
        Channels.Green,
        Channels.Blue
    ];

    private static modelPromise: Promise<THREE.Object3D> | null = null;
    private static readonly FIT_SIZE = 0.92;
    private static readonly BASE_AXIS_LOCAL = new THREE.Vector3(0, -1, 0);
    private static readonly DEFAULT_MOUNT_NORMAL = new THREE.Vector3(0, -1, 0);
    private static readonly BONE_DIRECTION_Z = 90;

    private static async loadModel(): Promise<THREE.Object3D> {
        if (this.modelPromise) return this.modelPromise;
        const loader = new FBXLoader();
        this.modelPromise = loader.loadAsync(parLedModelUrl).then((object) => {
            this.normalizeTemplate(object);
            object.traverse((child) => {
                if (!(child instanceof THREE.Mesh)) return;
                child.castShadow = true;
                child.receiveShadow = true;
                child.material = Array.isArray(child.material)
                    ? child.material.map((material) => material.clone())
                    : child.material.clone();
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
            child.geometry = child.geometry.clone();
            child.material = Array.isArray(child.material)
                ? child.material.map((material) => material.clone())
                : child.material.clone();
        });
        return root;
    }

    private static findAimBone(root: THREE.Object3D): THREE.Bone | null {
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

    private static getBoneAimAxisLocal(bone: THREE.Bone): THREE.Vector3 {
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

    private static alignBoneToDeviceDirection(root: THREE.Object3D) {
        const bone = this.findAimBone(root);
        if (!bone) return;

        root.updateMatrixWorld(true);
        const desiredDirectionParent = new THREE.Vector3(0, 0, this.BONE_DIRECTION_Z);
        if (desiredDirectionParent.lengthSq() <= 1e-8) return;
        desiredDirectionParent.normalize();

        const restAimLocal = this.getBoneAimAxisLocal(bone);
        const restAimParent = restAimLocal.clone().applyQuaternion(bone.quaternion);
        if (restAimParent.lengthSq() <= 1e-8) return;
        restAimParent.normalize();

        const deltaParent = this.setFromUnitVectorsStable(restAimParent, desiredDirectionParent);
        bone.quaternion.copy(deltaParent.multiply(bone.quaternion));
        bone.updateMatrixWorld(true);
    }

    public static async render({ position, rotation, mountNormal }: DeviceRenderContext): Promise<THREE.Object3D> {
        const template = await this.loadModel();
        const root = this.cloneTemplate(template);
        const spinRadians = rotation?.z ?? rotation?.y ?? 0;
        const resolvedMountNormal = mountNormal
            ? new THREE.Vector3(mountNormal.x, mountNormal.y, mountNormal.z)
            : this.DEFAULT_MOUNT_NORMAL.clone();
        this.applyMountOrientation(root, resolvedMountNormal, spinRadians);
        root.position.set(position.x + 0.5, position.y + 0.5, position.z + 0.5);
        this.alignBoneToDeviceDirection(root);

        return root;
    }
}
