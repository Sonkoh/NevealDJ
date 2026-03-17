import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

type NormalizeTemplateFn = (root: THREE.Object3D) => void;

export function cloneMeshMaterial(
    material: THREE.Material | THREE.Material[] | null | undefined,
    fallbackMeshColor: string,
): THREE.Material | THREE.Material[] {
    if (Array.isArray(material)) {
        return material.map((entry) =>
            entry ? entry.clone() : new THREE.MeshStandardMaterial({ color: fallbackMeshColor }),
        );
    }
    if (material) {
        return material.clone();
    }
    return new THREE.MeshStandardMaterial({ color: fallbackMeshColor });
}

export function prepareTemplateObject(
    root: THREE.Object3D,
    options: {
        fallbackMeshColor: string;
        normalizeTemplate?: NormalizeTemplateFn;
    },
) {
    options.normalizeTemplate?.(root);
    root.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = true;
        child.receiveShadow = true;
        child.material = cloneMeshMaterial(child.material, options.fallbackMeshColor);
    });
}

export function cloneTemplateObject(
    template: THREE.Object3D,
    fallbackMeshColor: string,
): THREE.Object3D {
    const root = SkeletonUtils.clone(template);
    root.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        const meshUserData = child.userData as Record<string, unknown>;
        meshUserData.__skipGeometryDispose = true;
        child.material = cloneMeshMaterial(child.material, fallbackMeshColor);
    });
    return root;
}

