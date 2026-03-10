import { PAR_LED } from "../../Categories";
import { Channels } from "../../Channel";
import { DeviceModel, type DeviceRenderContext } from "../../DeviceModel";
import * as THREE from "three";

export default class extends DeviceModel {
    public static ID = "PAR_LED_2";
    public static LABEL = "Par Led DRGB";
    public static CATEGORY = PAR_LED;
    public static CHANNELS = [
        Channels.Dimmer,
        Channels.Red,
        Channels.Green,
        Channels.Blue
    ];

    public static async render({ position, rotation }: DeviceRenderContext): Promise<THREE.Object3D> {
        const group = new THREE.Group();
        group.position.set(position.x + 0.5, position.y + 0.5, position.z + 0.5);
        if (rotation) {
            group.rotation.set(rotation.x ?? 0, rotation.y ?? 0, rotation.z ?? 0);
        }

        const bodyGeometry = new THREE.BoxGeometry(1, 1, 1);
        const bodyMaterial = new THREE.MeshStandardMaterial({
            color: "#4a4055",
            roughness: 0.55,
            metalness: 0.2,
        });
        const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
        body.position.set(0, 0, 0);

        const lensGeometry = new THREE.CircleGeometry(0.32, 24);
        const lensMaterial = new THREE.MeshStandardMaterial({
            color: "#ff5f9a",
            emissive: "#6b2342",
            roughness: 0.45,
            metalness: 0.1,
        });
        const lens = new THREE.Mesh(lensGeometry, lensMaterial);
        lens.position.set(0, 0, 0.51);

        const edges = new THREE.LineSegments(
            new THREE.EdgesGeometry(bodyGeometry),
            new THREE.LineBasicMaterial({ color: "#0b1526", transparent: true, opacity: 0.95 }),
        );
        body.add(edges);
        group.add(body, lens);

        return group;
    }
}
