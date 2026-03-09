import { DECORATION } from "../../Categories";
import { DeviceModel, type DeviceRenderContext } from "../../DeviceModel";
import * as THREE from "three";

export default class extends DeviceModel {
    public static ID = "FLOOR";
    public static LABEL = "Floor";
    public static CATEGORY = DECORATION;

    public static async render({ position }: DeviceRenderContext): Promise<THREE.Object3D> {
        const group = new THREE.Group();
        const bodyGeometry = new THREE.BoxGeometry(1, 1, 1);
        const bodyMaterial = new THREE.MeshStandardMaterial({
            color: "#050505",
            roughness: 0.95,
            metalness: 0.02,
        });
        const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
        body.position.set(position.x + 0.5, position.y + 0.5, position.z + 0.5);

        const edges = new THREE.LineSegments(
            new THREE.EdgesGeometry(bodyGeometry),
            new THREE.LineBasicMaterial({ color: "#121212", transparent: true, opacity: 0.9 }),
        );
        body.add(edges);
        group.add(body);

        return group;
    }
}
