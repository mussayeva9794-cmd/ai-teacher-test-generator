/** Text that is safe inside a file name on Windows, macOS and phones. */
export const safeFileText = (text: string) => text.replace(/[\p{C}\s<>:"/\\|?*]+/gu, " ").replace(/^[. ]+/, "").trimEnd();
