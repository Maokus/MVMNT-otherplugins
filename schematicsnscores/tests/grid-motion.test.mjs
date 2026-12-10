import assert from 'node:assert/strict';
import test from 'node:test';
import { load, defaults, context, note, frame, flatten, fixtures, ClipLayer, Rectangle, Line, Poly, Arc, Text } from './harness.mjs';

const { settings, readPage, languages, MAX_PRIMITIVES, MAX_PANEL_CELLS } = load('model');
const { generate } = load('geometry');
const { panelLayout, gridMetrics } = load('panel-layout');
const { languageMotion, motionFrame, warpShape, motionOverlay } = load('motion');
const { groupFrame } = load('render');

test('panels tile integer grid cells completely without overlapping and share aligned tracks', () => {
    for (const columns of [3, 12, 24]) for (const rows of [2, 8, 16]) for (const seed of [1, 1998, 47]) {
        const grid = gridMetrics(1280, 720, 12, 12, { columns, rows });
        const layout = panelLayout(1280, 720, 12, 10, 12, seed, { columns, rows });
        const cells = new Set();
        assert.equal(layout.length, Math.min(10, columns * rows));
        for (const p of layout) {
            assert.equal(p.x, 12 + p.column * grid.pitchX);
            assert.equal(p.y, 12 + p.row * grid.pitchY);
            assert.equal(p.w, p.columnSpan * grid.pitchX - grid.gap);
            assert.equal(p.h, p.rowSpan * grid.pitchY - grid.gap);
            for (let y = p.row; y < p.row + p.rowSpan; y++) for (let x = p.column; x < p.column + p.columnSpan; x++) {
                const id = `${x}:${y}`;
                assert.ok(!cells.has(id)); cells.add(id);
            }
        }
        assert.equal(cells.size, columns * rows);
    }
});

test('default grids support extreme area contrasts and multiple module sizes', () => {
    const areas = panelLayout(1280, 720, 12, 10, 12, 1998).map(p => p.columnSpan * p.rowSpan);
    assert.ok(Math.max(...areas) / Math.min(...areas) >= 20);
    assert.ok(new Set(areas).size >= 5);
    const regular = panelLayout(1280, 720, 12, 10, 12, 1998, { variation: 0 });
    const uniformAreas = regular.map(p => p.columnSpan * p.rowSpan);
    assert.ok(Math.max(...uniformAreas) / Math.min(...uniformAreas) < Math.max(...areas) / Math.min(...areas));
    assert.notDeepEqual(regular, panelLayout(1280, 720, 12, 10, 12, 1998, { variation: 8 }));
});

test('grid capacity and actual gutter adapt to geometry and resource budgets rather than pixel minima', () => {
    assert.equal(panelLayout(400, 300, 0, 30, 0, 1).length, 30);
    assert.equal(panelLayout(400, 300, 0, 100, 0, 1, { columns: 4, rows: 3 }).length, 12);
    const small = panelLayout(20, 20, 0, 10, 100, 1);
    assert.equal(small.length, 10);
    assert.ok(small.every(p => p.w > 0 && p.h > 0 && p.x + p.w <= 20.00001 && p.y + p.h <= 20.00001));
    const enormous = gridMetrics(1000, 1000, 0, 0, { columns: 1e8, rows: 1e8 });
    assert.ok(enormous.columns * enormous.rows <= MAX_PANEL_CELLS);
});

test('stylistic properties have no inspector maxima and runtime values can exceed the old limits', () => {
    const intrinsic = new Set(['density', 'randomDensity', 'connections', 'scatter', 'beltDetail', 'accentStrength', 'transitionStagger', 'minNote', 'maxNote']);
    for (const kind of [...languages, 'panels']) {
        const properties = load('controls').schema(kind).tabs.flatMap(t => t.groups.flatMap(g => g.properties));
        for (const p of properties.filter(p => p.type === 'number' && !intrinsic.has(p.key))) assert.equal(p.max, undefined, `${kind}.${p.key} should have no aesthetic ceiling`);
    }
    const p = { width: 30000, height: .5, markScale: 12, visualDensity: 10, seed: -9000, release: 30, motionAmount: 40, motionSpeed: -4, pointSize: .01, noteScale: .1, rows: 80, subdivision: 32, staffCount: 20, contourCount: 80, transitionDuration: 12, transitionTravel: 300 };
    const s = settings(p);
    assert.equal(s.width, 30000); assert.equal(s.height, .5); assert.equal(s.scale, 12); assert.equal(s.visualDensity, 10);
    assert.equal(s.seed, -9000); assert.equal(s.release, 30); assert.equal(s.motion, 40); assert.equal(s.motionSpeed, -4);
    assert.equal(s.pointSize, .01); assert.equal(s.noteScale, .1); assert.equal(s.rows, 80); assert.equal(s.subdivision, 32);
    assert.equal(s.staffCount, 20); assert.equal(s.contourCount, 80); assert.equal(s.transitionDuration, 12); assert.equal(s.travel, 300);
    const props = { ...defaults('cage'), midiTrackId: 'midi', pageBars: 32, pageOffset: 8000 };
    const page = readPage(props, 4001, context([]));
    assert.equal(page.beats, 128); assert.equal(page.startBeat, 8000);
});

test('unbounded count controls still produce bounded work and density can grow beyond level four', () => {
    for (const language of ['notation', 'wall', 'matrix']) {
        const props = { ...defaults(language), midiTrackId: 'midi', staffCount: 1e8, contourCount: 1e8, rows: 1e8, subdivision: 1e8, visualDensity: 1e8 };
        const drawing = generate(language, readPage(props, 1, context(fixtures.sparse)), settings(props));
        assert.ok(drawing.count <= MAX_PRIMITIVES);
        assert.ok(drawing.groups.length <= MAX_PRIMITIVES);
    }
    const props = { ...defaults('field'), midiTrackId: 'midi' }, page = readPage(props, 1, context(fixtures.sparse));
    assert.ok(generate('field', page, settings({ ...props, visualDensity: 10 })).count > generate('field', page, settings({ ...props, visualDensity: 4 })).count);
});

test('language motion includes drawing, scanning, unfolding, indexing, waves, orbiting, and mechanical rotation', () => {
    const kinds = new Set();
    for (const language of languages) {
        const props = { ...defaults(language), midiTrackId: 'midi' }, page = readPage(props, 1, context(fixtures.sparse));
        const drawing = generate(language, page, settings(props));
        for (const g of drawing.groups.filter(g => g.owners.length)) kinds.add(languageMotion(language, g));
    }
    for (const kind of ['draw', 'scan', 'unfold', 'step', 'orbit', 'wave', 'mechanical']) assert.ok(kinds.has(kind));
});

test('motion types change actual geometry and transforms, while none/zero speed/zero amount are still', () => {
    const group = { owners: [0], shapes: [{ kind: 'poly', points: [[10, 10], [40, 10], [90, 30]], closed: false }], phase: 1, pivot: [0, 0], motion: 'trace' };
    const s = settings({ motionAmount: 3 });
    const orbit = motionFrame('cage', { ...group, motion: 'float' }, s, .6, 1, .5);
    assert.notEqual(orbit.dx, 0); assert.notEqual(orbit.dy, 0);
    const unfold = motionFrame('isometric', group, s, .6, 1, .5);
    assert.notEqual(unfold.scaleX, 1); assert.notEqual(unfold.scaleY, 1); assert.equal(unfold.dx, 0);
    assert.notEqual(motionFrame('isometric', group, s, .6, 1, .25).scaleX, motionFrame('isometric', group, { ...s, motionSpeed: 2 }, .6, 1, .25).scaleX);
    assert.ok(motionFrame('isometric', group, { ...s, motionSpeed: -1 }, .6, 1, .5).scaleX < 1);
    const rotate = motionFrame('isometric', group, { ...s, motionStyle: 'rotate' }, .6, 1, .5);
    assert.notEqual(rotate.rotation, 0);
    const wave = motionFrame('wall', group, s, .6, 1, .5);
    assert.notDeepEqual(warpShape(group.shapes[0], wave, s, .6), group.shapes[0]);
    const drawing = motionFrame('notation', group, s, .6, 1, .5);
    assert.ok(motionOverlay(group.shapes[0], drawing, s, .6, 100).length > 0);
    assert.equal(drawing.dx, 0); assert.equal(drawing.dy, 0);
    const scan = motionFrame('matrix', group, s, .6, 1, .5);
    const overlays = motionOverlay({ kind: 'rect', x: 0, y: 0, w: 100, h: 30, fill: true }, scan, s, .6, 100);
    assert.ok(overlays[0].a[0] > 0 && overlays[0].a[0] < 100);
    for (const patch of [{ motionStyle: 'none' }, { motion: 0 }, { motionSpeed: 0 }]) {
        const f = motionFrame('wall', group, { ...s, ...patch }, .6, 1, .5);
        assert.equal(f.kind, 'none'); assert.equal(f.dx, 0); assert.equal(f.scaleX, 1);
    }
});

test('mechanical rotation supports reverse speed and other styles do not double-rotate spokes', () => {
    const group = { owners: [0], shapes: [], phase: 0, pivot: [0, 0], motion: 'spin' };
    const page = { notes: [{ start: 0, end: 1, velocity: 1 }] };
    assert.ok(groupFrame(group, page, settings({ motionSpeed: -1 }), .5).rotation < 0);
    assert.equal(groupFrame(group, page, settings({ motionStyle: 'none' }), .5).rotation, 0);
    assert.equal(groupFrame(group, page, settings({ motionStyle: 'orbit' }), .5).rotation, 0);
});

test('panels retain fixed frames while motion varies, without invalidating cached geometry', () => {
    const definition = load('panels').default, props = { ...defaults('panels'), midiTrackId: 'midi', transition: 'none', accentMode: 'none', motionAmount: 4 };
    const ctx = context(fixtures.dense), cache = definition.createResources({});
    const first = frame(definition, props, ctx, .7, cache), panels = cache.panels, drawings = cache.pages.get(0).drawings;
    const later = frame(definition, props, ctx, 1.4, cache);
    assert.equal(cache.panels, panels); assert.equal(cache.pages.get(0).drawings, drawings);
    const clips = output => flatten(output).filter(o => o instanceof ClipLayer).map(o => [o.x, o.y, o.clipWidth, o.clipHeight]);
    assert.deepEqual(clips(first), clips(later));
    assert.notDeepEqual(first, later);
    const alternate = { ...props, motionStyle: 'unfold', motionSpeed: 2 };
    frame(definition, alternate, ctx, 1.4, cache);
    assert.equal(cache.pages.get(0).drawings, drawings);
    assert.deepEqual(frame(definition, props, ctx, .7, cache), first);
    const isPrimitive = o => o instanceof Rectangle || o instanceof Line || o instanceof Poly || o instanceof Arc || o instanceof Text;
    assert.ok(flatten(later).filter(isPrimitive).length <= load('panels').PANEL_BUDGET);
});
