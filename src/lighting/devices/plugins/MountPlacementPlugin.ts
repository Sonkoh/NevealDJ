import * as THREE from "three";

export function setFromUnitVectorsStable(from: THREE.Vector3, to: THREE.Vector3): THREE.Quaternion {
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

export function applyMountOrientation(
    root: THREE.Object3D,
    options: {
        mountNormal: THREE.Vector3;
        defaultMountNormal: THREE.Vector3;
        baseAxisLocal: THREE.Vector3;
        spinRadians: number;
    },
) {
    const resolvedNormal = options.mountNormal.lengthSq() > 1e-8
        ? options.mountNormal.clone().normalize()
        : options.defaultMountNormal.clone();
    const mountQuaternion = setFromUnitVectorsStable(options.baseAxisLocal, resolvedNormal);
    const spinQuaternion = new THREE.Quaternion().setFromAxisAngle(resolvedNormal, options.spinRadians);
    root.quaternion.copy(spinQuaternion.multiply(mountQuaternion));
}

export function placeAttachedToCell(
    root: THREE.Object3D,
    options: {
        cellCenter: THREE.Vector3;
        normal: THREE.Vector3;
        attachCellHalfExtent?: number;
        attachEpsilon?: number;
    },
) {
    const attachCellHalfExtent = options.attachCellHalfExtent ?? 0.5;
    const attachEpsilon = options.attachEpsilon ?? 0.001;
    const normal = options.normal;
    const cellCenter = options.cellCenter;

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
    const normalShift = attachCellHalfExtent - support + center.dot(normal) + attachEpsilon;
    translation.addScaledVector(normal, normalShift);
    root.position.copy(translation);
    root.updateMatrixWorld(true);
}

