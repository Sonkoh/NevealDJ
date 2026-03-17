import * as THREE from "three";

const LIGHT_OCCLUDER_FLAG = "__lightOccluder";
const MIN_RAYCAST_DISTANCE = 1e-4;

function isMaterialVisible(material: THREE.Material | null | undefined): boolean {
    if (!material) return false;
    const anyMaterial = material as THREE.Material & {
        transparent?: boolean;
        opacity?: number;
    };
    if (anyMaterial.transparent && Number.isFinite(anyMaterial.opacity) && (anyMaterial.opacity ?? 1) <= 1e-3) {
        return false;
    }
    return true;
}

function isOccluderMesh(node: THREE.Object3D): node is THREE.Mesh {
    if (!(node instanceof THREE.Mesh)) return false;
    if (!node.visible) return false;
    if ((node.userData as Record<string, unknown>)[LIGHT_OCCLUDER_FLAG] === false) return false;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    return materials.some((material) => isMaterialVisible(material));
}

export function markObjectAsLightNonOccluder(object: THREE.Object3D) {
    (object.userData as Record<string, unknown>)[LIGHT_OCCLUDER_FLAG] = false;
}

export class LightOcclusionSampler {
    private readonly sourceRoot: THREE.Object3D;
    private readonly raycaster = new THREE.Raycaster();
    private readonly worldDirection = new THREE.Vector3();
    private readonly normalMatrix = new THREE.Matrix3();
    private readonly occluders: THREE.Mesh[] = [];
    private cachedParent: THREE.Object3D | null = null;
    private cachedChildCount = -1;
    private readonly sampleResult = {
        hit: false,
        distanceWorld: 0,
    };

    public constructor(sourceRoot: THREE.Object3D) {
        this.sourceRoot = sourceRoot;
    }

    private rebuildOccluders(parent: THREE.Object3D | null) {
        this.occluders.length = 0;
        if (!parent) return;
        parent.children.forEach((child) => {
            if (child === this.sourceRoot) return;
            child.traverse((node) => {
                if (!isOccluderMesh(node)) return;
                this.occluders.push(node);
            });
        });
    }

    private ensureOccluders() {
        const parent = this.sourceRoot.parent;
        const childCount = parent?.children.length ?? -1;
        if (parent === this.cachedParent && childCount === this.cachedChildCount) return;
        this.cachedParent = parent;
        this.cachedChildCount = childCount;
        this.rebuildOccluders(parent);
    }

    public sample(options: {
        originWorld: THREE.Vector3;
        directionWorld: THREE.Vector3;
        maxDistanceWorld: number;
        outPointWorld: THREE.Vector3;
        outNormalWorld: THREE.Vector3;
    }): { hit: boolean; distanceWorld: number } {
        const maxDistanceWorld = Math.max(options.maxDistanceWorld, MIN_RAYCAST_DISTANCE);
        this.worldDirection.copy(options.directionWorld);
        if (this.worldDirection.lengthSq() <= 1e-8) {
            options.outPointWorld.copy(options.originWorld);
            options.outNormalWorld.set(0, 1, 0);
            this.sampleResult.hit = false;
            this.sampleResult.distanceWorld = 0;
            return this.sampleResult;
        }
        this.worldDirection.normalize();
        options.outPointWorld.copy(options.originWorld).addScaledVector(this.worldDirection, maxDistanceWorld);
        options.outNormalWorld.copy(this.worldDirection).multiplyScalar(-1);

        this.ensureOccluders();
        if (this.occluders.length === 0) {
            this.sampleResult.hit = false;
            this.sampleResult.distanceWorld = maxDistanceWorld;
            return this.sampleResult;
        }

        this.raycaster.near = MIN_RAYCAST_DISTANCE;
        this.raycaster.far = maxDistanceWorld;
        this.raycaster.set(options.originWorld, this.worldDirection);

        const intersections = this.raycaster.intersectObjects(this.occluders, false);
        const hit = intersections.find((entry) => entry.distance > MIN_RAYCAST_DISTANCE);
        if (!hit) {
            this.sampleResult.hit = false;
            this.sampleResult.distanceWorld = maxDistanceWorld;
            return this.sampleResult;
        }

        options.outPointWorld.copy(hit.point);
        if (hit.object instanceof THREE.Mesh && hit.face) {
            this.normalMatrix.getNormalMatrix(hit.object.matrixWorld);
            options.outNormalWorld.copy(hit.face.normal).applyMatrix3(this.normalMatrix).normalize();
            if (options.outNormalWorld.dot(this.worldDirection) > 0) {
                options.outNormalWorld.multiplyScalar(-1);
            }
        } else {
            options.outNormalWorld.copy(this.worldDirection).multiplyScalar(-1);
        }

        this.sampleResult.hit = true;
        this.sampleResult.distanceWorld = hit.distance;
        return this.sampleResult;
    }
}
