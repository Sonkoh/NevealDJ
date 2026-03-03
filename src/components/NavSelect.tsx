import React from "react";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/i18n";

type NavSelectItem = {
    value: string;
    content: React.ReactNode;
    selected?: boolean;
    disabled?: boolean;
};

type NavSelectProps = {
    items: NavSelectItem[];
    value?: string;
    onValueChange?: (value: string) => void;
    label?: string;
    placeholder?: string;
};

export function NavSelect({
    items,
    value,
    onValueChange,
    label,
    placeholder,
}: NavSelectProps) {
    const { t } = useI18n();
    const resolvedLabel = label ?? t("topbar.decks.label");
    const resolvedPlaceholder = placeholder ?? t("common.select");
    const selectedItem = items.find((item) => item.selected);
    const defaultValue = selectedItem?.value;

    return (
        <Select value={value} defaultValue={value ? undefined : defaultValue} onValueChange={onValueChange}>
            <SelectTrigger
                showIcon={false}
                data-tauri-drag-region="false"
                className="no-drag border-0 outline-none! ring-0! bg-transparent flex items-center justify-between gap-1 cursor-pointer p-0 m-0 h-[27px]!"
                style={{ WebkitAppRegion: "no-drag" }}
            >
                <span className="material-symbols-outlined text-gray-600">keyboard_arrow_left</span>
                <span className="text-gray-400 text-sm font-semibold">
                    <SelectValue placeholder={resolvedPlaceholder} />
                </span>
                <span className="material-symbols-outlined text-gray-600">keyboard_arrow_right</span>
            </SelectTrigger>
            <SelectContent position="popper" className="bg-module text-white border border-white/10 rounded" data-tauri-drag-region="false">
                <SelectGroup>
                    <SelectLabel className="font-semibold">{resolvedLabel}</SelectLabel>
                    {items.map((item) => (
                        <SelectItem
                            key={item.value}
                            value={item.value}
                            disabled={item.disabled}
                            className="cursor-pointer"
                        >
                            {item.content}
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}
