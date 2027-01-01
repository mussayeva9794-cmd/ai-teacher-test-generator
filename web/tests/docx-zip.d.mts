export function zip(files: Record<string, string>, options?: { stored?: boolean; descriptor?: boolean }): Buffer<ArrayBuffer>;
export function wordParts(body: string, parts?: { styles?: string; numbering?: string }): Record<string, string>;
export function r(text: string, props?: string): string;
export function p(content: string, props?: string): string;
export function li(content: string, list: number, level?: number): string;
