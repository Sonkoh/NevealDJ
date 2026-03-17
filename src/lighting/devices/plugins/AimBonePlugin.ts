import * as THREE from "three";

const TERMINAL_SUFFIX = "_end";

function isTerminalBoneName(name: string): boolean {
    return name.toLowerCase().endsWith(TERMINAL_SUFFIX);
}

export function findAimBone(root: THREE.Object3D): THREE.Bone | null {
    let skeletonBone: THREE.Bone | null = null;
    root.traverse((child) => {
        if (skeletonBone || !(child instanceof THREE.SkinnedMesh)) return;
        const candidate = child.skeleton.bones.find((bone) => {
            const boneName = bone.name.toLowerCase();
            if (boneName.endsWith(TERMINAL_SUFFIX)) return false;
            const hasParentBone = bone.parent instanceof THREE.Bone;
            const hasChildBone = bone.children.some((node) =>
                node instanceof THREE.Bone && !isTerminalBoneName(node.name),
            );
            return hasParentBone || hasChildBone;
        }) ?? child.skeleton.bones.find((bone) => !isTerminalBoneName(bone.name));
        if (candidate) {
            skeletonBone = candidate;
        }
    });
    if (skeletonBone) return skeletonBone;

    let fallback: THREE.Bone | null = null;
    let preferred: THREE.Bone | null = null;
    root.traverse((child) => {
        if (!(child instanceof THREE.Bone)) return;
        if (isTerminalBoneName(child.name)) return;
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

export function alignBoneToDeviceDirection(
    root: THREE.Object3D,
    options: {
        degrees: number;
        axisLocal: THREE.Vector3;
        degreesOffset?: number;
    },
) {
    const bone = findAimBone(root);
    if (!bone) return;

    const baseQuaternion = bone.quaternion.clone();
    const baseScale = bone.scale.clone();
    const xRotation = new THREE.Quaternion().setFromAxisAngle(
        options.axisLocal,
        THREE.MathUtils.degToRad(options.degrees + (options.degreesOffset ?? 0)),
    );
    bone.quaternion.copy(baseQuaternion).multiply(xRotation);
    bone.scale.copy(baseScale);
    bone.updateMatrixWorld(true);
}

export function getAimAxisLocal(
    bone: THREE.Bone,
    fallbackAxis: THREE.Vector3 = new THREE.Vector3(0, 1, 0),
): THREE.Vector3 {
    const nextBone = bone.children.find((child) =>
        child instanceof THREE.Bone && !isTerminalBoneName(child.name),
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
    return fallbackAxis.clone();
}

export function getBoneTipDistanceLocal(
    bone: THREE.Bone,
    fallbackDistance = 0.2,
): number {
    const nextBone = bone.children.find((child) =>
        child instanceof THREE.Bone && !isTerminalBoneName(child.name),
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
    return fallbackDistance;
}

