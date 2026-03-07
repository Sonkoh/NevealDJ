import { Category } from "./Categories";
import type { CategoryClass } from "./Categories";
import type { ChannelType } from "./Channel";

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
