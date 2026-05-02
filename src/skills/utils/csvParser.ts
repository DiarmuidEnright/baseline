/**
 * RFC 4180-compliant CSV parser.
 * Handles quoted fields, embedded commas, escaped double-quotes (""), and CRLF/LF line endings.
 * Returns an array of rows, each row being an array of trimmed string values.
 * Completely blank rows are excluded.
 */
export function parseCSV(csv: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = "";
    let inQuotes = false;
    let i = 0;

    const pushRow = () => {
        const trimmed = row.map(f => f.trim());
        if (trimmed.some(f => f !== "")) rows.push(trimmed);
        row = [];
        field = "";
    };

    while (i < csv.length) {
        const ch = csv[i];

        if (inQuotes) {
            if (ch === '"') {
                if (csv[i + 1] === '"') {
                    // Escaped double-quote inside quoted field
                    field += '"';
                    i += 2;
                } else {
                    inQuotes = false;
                    i++;
                }
            } else {
                field += ch;
                i++;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
                i++;
            } else if (ch === ',') {
                row.push(field);
                field = "";
                i++;
            } else if (ch === '\r' && csv[i + 1] === '\n') {
                row.push(field);
                pushRow();
                i += 2;
            } else if (ch === '\n') {
                row.push(field);
                pushRow();
                i++;
            } else {
                field += ch;
                i++;
            }
        }
    }

    // Flush last field/row
    row.push(field);
    pushRow();

    return rows;
}
