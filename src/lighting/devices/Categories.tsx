export class Category {
    public static ID = "UNKNOWN";
    public static LABEL = "Unknown";
    public static DESCRIPTION = "Unknown";
}

export class PAR_LED extends Category {
    public static ID = "PAR_LED";
    public static LABEL = "Par Led";
    public static DESCRIPTION = "lorem20";
}

export type CategoryClass = typeof Category;

export const List: CategoryClass[] = [
    PAR_LED
];
