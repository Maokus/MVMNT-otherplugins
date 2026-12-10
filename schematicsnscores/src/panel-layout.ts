import { clamp, hash, languages, MAX_PANEL_CELLS, random, type Language, type Page } from './model';
import type { Box } from './bounds';

export interface Panel extends Box { language: Language; column: number; row: number; columnSpan: number; rowSpan: number }
export interface GridOptions { columns?: number; rows?: number; variation?: number }
export function gridMetrics(width: number, height: number, padding: number, gutter: number, options: GridOptions = {}) {
    // Grid capacity is derived from the rendering budget, rather than an aesthetic property ceiling.
    const columns = Math.max(1, Math.min(MAX_PANEL_CELLS, Math.round(options.columns ?? 12)));
    const rows = Math.max(1, Math.min(Math.floor(MAX_PANEL_CELLS / columns), Math.round(options.rows ?? 8)));
    const innerWidth = Math.max(Number.EPSILON, width - padding * 2), innerHeight = Math.max(Number.EPSILON, height - padding * 2);
    const fitWidth = columns > 1 ? innerWidth / (columns - 1) : Infinity;
    const fitHeight = rows > 1 ? innerHeight / (rows - 1) : Infinity;
    const gap = Math.max(0, Math.min(gutter, fitWidth * (1 - 1e-9), fitHeight * (1 - 1e-9)));
    return { columns, rows, gap, pitchX: (innerWidth + gap) / columns, pitchY: (innerHeight + gap) / rows };
}

/** Integer cell partitions preserve aligned tracks while allowing hero regions and tiny modules. */
export function panelLayout(width: number, height: number, padding: number, requested: number, gutter: number, seed: number, options: GridOptions = {}): Panel[] {
    const rng = random(hash(`grid-layout:${seed}`));
    const grid = gridMetrics(width, height, padding, gutter, options);
    const variation = Math.max(0, options.variation ?? 2);
    type CellRect = { column: number; row: number; columnSpan: number; rowSpan: number };
    const rects: CellRect[] = [{ column: 0, row: 0, columnSpan: grid.columns, rowSpan: grid.rows }];
    const count = Math.max(1, Math.min(grid.columns * grid.rows, Math.round(requested)));
    while (rects.length < count) {
        const eligible = rects.map((rect, i) => ({ rect, i, area: rect.columnSpan * rect.rowSpan }))
            .filter(({ rect }) => rect.columnSpan > 1 || rect.rowSpan > 1).sort((a, b) => b.area - a.area || a.i - b.i);
        if (!eligible.length) break;
        let chosen = eligible[0];
        if (variation > 0 && rng() < variation / (1 + variation)) {
            // Prefer subdividing smaller regions, leaving larger areas intact instead of continually equalizing them.
            const smallest = eligible[eligible.length - 1].area;
            const weights = eligible.map(e => Math.pow(smallest / e.area, Math.log1p(variation)));
            let pick = rng() * weights.reduce((a, b) => a + b, 0);
            for (let j = 0; j < eligible.length; j++) { pick -= weights[j]; if (pick <= 0) { chosen = eligible[j]; break; } }
        }
        const { rect: r, i } = chosen;
        const canX = r.columnSpan > 1, canY = r.rowSpan > 1;
        const physicalW = r.columnSpan * grid.pitchX, physicalH = r.rowSpan * grid.pitchY;
        const horizontal = canX && (!canY || rng() < physicalW / (physicalW + physicalH));
        const span = horizontal ? r.columnSpan : r.rowSpan;
        const edge = variation === 0 ? .5 : Math.pow(rng(), 1 + variation) * .5;
        const fraction = rng() < .5 ? edge : 1 - edge;
        const cut = clamp(Math.round(span * fraction), 1, span - 1);
        const a = { ...r }, b = { ...r };
        if (horizontal) { a.columnSpan = cut; b.column += cut; b.columnSpan -= cut; }
        else { a.rowSpan = cut; b.row += cut; b.rowSpan -= cut; }
        rects.splice(i, 1, a, b);
    }
    rects.sort((a, b) => a.row - b.row || a.column - b.column);
    const assigned: Language[] = [];
    while (assigned.length < rects.length) {
        const cycle = [...languages];
        for (let i = cycle.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1)); [cycle[i], cycle[j]] = [cycle[j], cycle[i]];
        }
        assigned.push(...cycle);
    }
    return rects.map((r, i) => ({ ...r, language: assigned[i],
        x: padding + r.column * grid.pitchX, y: padding + r.row * grid.pitchY,
        w: Math.max(Number.EPSILON, r.columnSpan * grid.pitchX - grid.gap), h: Math.max(Number.EPSILON, r.rowSpan * grid.pitchY - grid.gap),
    }));
}

/** Original normalized positions/ranges survive partitioning; chords never split across panels. */
export function partitionPage(page: Page, count: number): Page[] {
    const result = Array.from({ length: count }, () => ({ ...page, notes: [] as Page['notes'] }));
    let groupStart = -Infinity, group = -1;
    for (const note of page.notes) {
        if (group < 0 || note.start - groupStart > .001 + 1e-9) { group++; groupStart = note.start; }
        result[group % count].notes.push(note);
    }
    return result;
}
