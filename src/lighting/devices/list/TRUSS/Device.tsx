import { DECORATION } from "../../Categories";
import { DeviceModel, type DeviceRenderContext } from "../../DeviceModel";
import * as THREE from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import trussHubModelUrl from "./models/truss_hub.obj?url";
import trussLargeModelUrl from "./models/truss_large.obj?url";

const LARGE_TRUSS_SPAN_HORIZONTAL = 2.2;
const LARGE_TRUSS_SPAN_VERTICAL = 2;

export default class extends DeviceModel {
    public static ID = "TRUSS";
    public static LABEL = "Truss";
    public static CATEGORY = DECORATION;

    private static hubModelPromise: Promise<THREE.Object3D> | null = null;
    private static largeModelPromise: Promise<THREE.Object3D> | null = null;

    private static loadModel(url: string, setTarget: "hub" | "large"): Promise<THREE.Object3D> {
        const cached = setTarget === "hub" ? this.hubModelPromise : this.largeModelPromise;
        if (cached) return cached;
        const loader = new OBJLoader();
        const promise = loader.loadAsync(url).then((object) => {
            object.traverse((child) => {
                if (!(child instanceof THREE.Mesh)) return;
                child.castShadow = true;
                child.receiveShadow = true;
                child.material = new THREE.MeshStandardMaterial({
                    color: "#8f97a6",
                    roughness: 0.4,
                    metalness: 0.35,
                });
            });
            return object;
        });
        if (setTarget === "hub") {
            this.hubModelPromise = promise;
        } else {
            this.largeModelPromise = promise;
        }
        return promise;
    }

    private static async loadHubModel(): Promise<THREE.Object3D> {
        if (!this.hubModelPromise) {
            this.hubModelPromise = this.loadModel(trussHubModelUrl, "hub");
        }
        return this.hubModelPromise;
    }

    private static async loadLargeModel(): Promise<THREE.Object3D> {
        if (!this.largeModelPromise) {
            this.largeModelPromise = this.loadModel(trussLargeModelUrl, "large");
        }
        return this.largeModelPromise;
    }

    private static cloneTemplate(template: THREE.Object3D): THREE.Object3D {
        const root = template.clone(true);
        root.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return;
            child.geometry = child.geometry.clone();
            child.material = Array.isArray(child.material)
                ? child.material.map((material) => material.clone())
                : child.material.clone();
        });
        return root;
    }

    private static fitLargeTrussToTwoBlocks(root: THREE.Object3D, axis: "x" | "y" | "z") {
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        const initialBox = new THREE.Box3().setFromObject(root);
        initialBox.getCenter(center);
        initialBox.getSize(size);
        if (size.x <= 0 || size.y <= 0 || size.z <= 0) return;

        root.position.sub(center);

        // The source mesh's long axis is local Y. Scale in native orientation first,
        // then rotate, so horizontal span is applied to the visible axis correctly.
        const target = axis === "y"
            ? new THREE.Vector3(1, LARGE_TRUSS_SPAN_VERTICAL, 1)
            : new THREE.Vector3(1, LARGE_TRUSS_SPAN_HORIZONTAL, 1);
        root.scale.set(
            target.x / size.x,
            target.y / size.y,
            target.z / size.z,
        );

        if (axis === "x") {
            root.rotation.z = Math.PI / 2;
        } else if (axis === "z") {
            root.rotation.x = -Math.PI / 2;
        }

        root.updateMatrixWorld(true);
        const fittedCenter = new THREE.Vector3();
        new THREE.Box3().setFromObject(root).getCenter(fittedCenter);
        root.position.sub(fittedCenter);
    }

    public static async render(context: DeviceRenderContext): Promise<THREE.Object3D> {
        const axis = context.axis === "y" ? "y" : context.axis === "z" ? "z" : "x";
        if (context.variant === "large") {
            const template = await this.loadLargeModel();
            const root = this.cloneTemplate(template);
            this.fitLargeTrussToTwoBlocks(root, axis);
            root.position.set(
                context.position.x + (axis === "x" ? 1 : 0.5),
                context.position.y + (axis === "y" ? 1 : 0.5),
                context.position.z + (axis === "z" ? 1 : 0.5),
            );
            return root;
        }

        const template = await this.loadHubModel();
        const root = this.cloneTemplate(template);
        root.position.set(context.position.x + 0.5, context.position.y + 0.5, context.position.z + 0.5);
        return root;
    }
}
