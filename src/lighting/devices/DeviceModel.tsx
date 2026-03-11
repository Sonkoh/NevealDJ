import { Category } from "./Categories";
import type { CategoryClass } from "./Categories";
import type { ChannelType } from "./Channel";
import * as THREE from "three";

export type DeviceRenderContext = {
    position: {
        x: number;
        y: number;
        z: number;
    };
    rotation?: {
        x?: number;
        y?: number;
        z?: number;
    };
    mountNormal?: {
        x: number;
        y: number;
        z: number;
    };
    lookAt?: {
        x: number;
        y: number;
        z: number;
    };
    boneDirectionX?: number;
    variant?: "default" | "hub" | "large";
    axis?: "x" | "y" | "z";
};

const imageModules = import.meta.glob("./**/image.png", {
    eager: true,
    import: "default",
}) as Record<string, string>;

const imagesByFolder = new Map<string, string>();
Object.entries(imageModules).forEach(([rawPath, image]) => {
    const normalizedPath = rawPath.replace(/\\/g, "/");
    const relativePath = normalizedPath.startsWith("./") ? normalizedPath.slice(2) : normalizedPath;
    const suffix = "/image.png";
    if (!relativePath.toLowerCase().endsWith(suffix)) return;
    const folder = relativePath.slice(0, -suffix.length).toLowerCase();
    if (!folder) return;
    imagesByFolder.set(folder, image);
});

export class DeviceModel {
    public static ID = "";
    public static LABEL = "";
    public static BRAND = "Unknown";
    public static MODEL = "Unknown";
    public static CATEGORY: CategoryClass = Category;
    public static CHANNELS: readonly ChannelType[] = [];
    public static IMAGE = "";

    public static async render({ position, rotation }: DeviceRenderContext): Promise<THREE.Object3D> {
        const group = new THREE.Group();
        const geometry = new THREE.BoxGeometry(1, 1, 1);
        const material = new THREE.MeshStandardMaterial({
            color: "#95cfff",
            roughness: 0.35,
            metalness: 0.05,
        });
        const edges = new THREE.EdgesGeometry(geometry);
        const edgeMaterial = new THREE.LineBasicMaterial({
            color: "#0b1526",
            transparent: true,
            opacity: 0.95,
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(position.x + 0.5, position.y + 0.5, position.z + 0.5);
        if (rotation) {
            mesh.rotation.set(rotation.x ?? 0, rotation.y ?? 0, rotation.z ?? 0);
        }
        const edgeLines = new THREE.LineSegments(edges, edgeMaterial);
        mesh.add(edgeLines);
        group.add(mesh);

        return group;
    }

    public static get image(): string {
        if (typeof this.IMAGE === "string" && this.IMAGE.length > 0) {
            return this.IMAGE;
        }
        if (typeof this.ID !== "string" || this.ID.length === 0) {
            return "";
        }
        const id = this.ID.trim().toLowerCase();
        if (!id) return "";
        const direct = imagesByFolder.get(id);
        if (direct) return direct;

        for (const [folder, image] of imagesByFolder.entries()) {
            const folderName = folder.split("/").pop();
            if (folderName === id) return image;
        }

        return "";
    }
}
