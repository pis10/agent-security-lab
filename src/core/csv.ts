/**Excel 公式前缀加单引号，并按 RFC 4180 转义。 */
function csvCell(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: 防止表格软件跳过控制字符后执行公式
  const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**带 BOM，Excel 按 UTF-8 打开。 */
export function csvTable(rows: string[][]): string {
  return `\uFEFF${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function csvDate(ts: number | null): string {
  return ts === null ? "" : new Date(ts * 1000).toISOString();
}
