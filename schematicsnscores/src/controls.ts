import { prop, type ElementPropertyDefinition, type ElementSchema } from '@mvmnt-app/plugin-sdk';
import type { Language, ElementKind } from './model';

export const titles: Record<ElementKind, string> = {
    cage: 'Cage', penderecki: 'Penderecki', decesare: 'De Cesare', notation: 'Notation', schematic: 'Schematic',
    isometric: 'Isometric', wall: 'Wall', mechanism: 'Mechanism', field: 'Field', matrix: 'Matrix',
    panels: 'Score Panels',
};
export const descriptions: Record<ElementKind, string> = {
    cage: 'Sparse points and fine curves suspended in open space.',
    penderecki: 'Massed tone clusters, wedges, and fine hatching.',
    decesare: 'Irregular boxed cells and a geometric glyph vocabulary.',
    notation: 'Decorative five-line scores shaped by MIDI pitches and durations.',
    schematic: 'Dimensioned engineering diagrams, arrows, and mathematical annotations.',
    isometric: 'Axonometric wireframes with MIDI-driven elevations and played nodes.',
    wall: 'Long, layered pitch contours stretched across a phrase.',
    mechanism: 'Pulley trains and belts driven by the MIDI phrase.',
    field: 'Scattered clusters of small, varied marks.',
    matrix: 'A punch-card grid of MIDI-driven cells and slots.',
    panels: 'Seeded unequal panels distribute MIDI onset groups across the ten mark languages.',
};
const fractions = new Set(['density', 'connections', 'scatter', 'beltDetail', 'accentStrength', 'transitionStagger']);
const counts = new Set(['pageBars', 'staffCount', 'contourCount', 'rows', 'subdivision', 'panelCount', 'gridColumns', 'gridRows']);
const signed = new Set(['seed', 'layoutSeed', 'motionSpeed']);
const n = (key: string, label: string, value: number, step = .1) => prop.number(key, label, value, {
    ...(signed.has(key) ? {} : { min: counts.has(key) ? 1 : 0 }), ...(fractions.has(key) ? { max: 1 } : {}), step,
});
const specific: Record<Language, ElementPropertyDefinition[]> = {
    cage: [n('pointSize', 'Point Size', 1.6), n('connections', 'Connections', .35, .05)],
    penderecki: [n('bandThickness', 'Band Thickness', 1), n('hatchSpacing', 'Hatch Spacing', 4, 1)],
    decesare: [n('cellSize', 'Cell Size', 22, 1), prop.boolean('showBoxes', 'Show Boxes', true)],
    notation: [n('staffCount', 'Staff Count', 1, 1), n('noteScale', 'Note Scale', 1)],
    schematic: [n('diagramScale', 'Diagram Scale', 1), prop.boolean('showAnnotations', 'Show Annotations', true)],
    isometric: [n('projectionDepth', 'Projection Depth', 20, 1), n('nodeSize', 'Node Size', 2.2)],
    wall: [n('contourCount', 'Contour Count', 5, 1), n('contourSpread', 'Contour Spread', 3, .5)],
    mechanism: [n('pulleySize', 'Pulley Size', 1), n('beltDetail', 'Belt Detail', .6, .05)],
    field: [n('markSize', 'Mark Size', 3, .5), n('scatter', 'Scatter', .7, .05)],
    matrix: [n('rows', 'Rows', 12, 1), n('subdivision', 'Columns per Beat', 2, 1)],
};
export function schema(language: ElementKind): ElementSchema {
    return {
        tabs: [
            { id: 'content', label: 'Content', groups: [
                { id: 'midi', label: 'Notes & Pages', properties: [
                    prop.boolean('random', 'Random', false),
                    prop.number('randomDensity', 'Random Density', .25, { min: 0, max: 1, step: .05, visibleWhen: [{ key: 'random', equals: true }], description: 'Number of generated notes per page: 0 is empty, 1 generates 256 notes. Uses Seed for repeatable patterns.' }),
                    prop.midiTrack('midiTrackId', 'MIDI Track', { visibleWhen: [{ key: 'random', equals: false }] }),
                    n('pageBars', 'Bars per Page', 4, 1),
                    prop.number('pageOffset', 'Page Offset (beats)', 0, { step: .25, description: 'Shift phrase boundaries relative to timeline beat zero.' }),
                ] },
                { id: 'layout', label: 'Layout', properties: [
                    n('width', 'Width', language === 'panels' ? 1280 : 960, 1), n('height', 'Height', language === 'panels' ? 720 : 320, 1), n('padding', 'Padding', 12, 1),
                    prop.select('orientation', 'Orientation', 'horizontal', [{ value: 'horizontal', label: 'Horizontal' }, { value: 'vertical', label: 'Vertical' }]),
                ] },
                { id: 'composition', label: 'Composition', properties: [
                    n('density', 'Note Coverage', .65, .05),
                    prop.number('visualDensity', 'Visual Density', 1, { min: 1, step: .1, description: 'Add companion structures and fine detail without adding MIDI events or moving the primary marks.' }),
                    n('seed', 'Seed', 1998, 1),
                    prop.boolean('autoRange', 'Auto Pitch Range', true),
                    prop.number('minNote', 'Lowest MIDI Pitch', 36, { min: 0, max: 127, step: 1, visibleWhen: [{ key: 'autoRange', equals: false }] }),
                    prop.number('maxNote', 'Highest MIDI Pitch', 84, { min: 0, max: 127, step: 1, visibleWhen: [{ key: 'autoRange', equals: false }] }),
                    ...(language === 'panels' ? [
                        n('panelCount', 'Panel Count', 10, 1), n('panelGutter', 'Gutter', 12, 1),
                        n('layoutSeed', 'Layout Seed', 1998, 1),
                        n('gridColumns', 'Grid Columns', 12, 1), n('gridRows', 'Grid Rows', 8, 1),
                        n('sizeVariation', 'Size Variation', 2), prop.boolean('showDividers', 'Show Panel Dividers', false),
                    ] : specific[language]),
                ] },
            ] },
            { id: 'appearance', label: 'Appearance', groups: [
                { id: 'palette', label: 'Palette & Marks', properties: [
                    prop.colorAlpha('inkColor', 'Ink', '#F5F1E8FF'), prop.colorAlpha('accentColor', 'Accent', '#C76760FF', { visibleWhen: [{ key: 'accentMode', equals: 'spot' }] }),
                    prop.colorAlpha('guideColor', 'Guides', '#F5F1E830'), prop.colorAlpha('backgroundColor', 'Background', '#00000000'),
                    n('strokeWidth', 'Stroke Width', .8), n('markScale', 'Mark Scale', 1),
                    prop.boolean('showGuides', 'Show Structural Guides', false),
                ], presets: [
                    { id: 'monochrome', label: 'Monochrome', values: { inkColor: '#F5F1E8FF', accentColor: '#F5F1E8FF', guideColor: '#F5F1E830', backgroundColor: '#00000000' } },
                    { id: 'paper', label: 'Ink on Paper', values: { inkColor: '#191715FF', accentColor: '#B64E49FF', guideColor: '#19171530', backgroundColor: '#F1EBDDFF' } },
                    { id: 'blueprint', label: 'Blueprint', values: { inkColor: '#E3EEF5FF', accentColor: '#EAB76CFF', guideColor: '#E3EEF530', backgroundColor: '#102E46FF' } },
                ] },
                { id: 'playback', label: 'Playback', properties: [
                    prop.select('accentMode', 'Accent Mode', 'ink', [{ value: 'ink', label: 'Ink' }, { value: 'spot', label: 'Spot Color' }, { value: 'none', label: 'None' }]),
                    n('accentStrength', 'Accent Strength', .55, .05), n('release', 'Release (seconds)', .45, .05),
                    prop.select('motionStyle', 'Motion', 'character', [
                        { value: 'character', label: 'By Language' }, { value: 'draw', label: 'Trace & Scan' },
                        { value: 'unfold', label: 'Unfold' }, { value: 'step', label: 'Indexed Steps' },
                        { value: 'orbit', label: 'Orbit' }, { value: 'rotate', label: 'Rotate' }, { value: 'none', label: 'None' },
                    ]),
                    n('motionSpeed', 'Motion Speed', 1), n('motionAmount', 'Motion Amount', .5), prop.boolean('showPlayhead', 'Show Playhead', false),
                ] },
                { id: 'transitions', label: 'Phrase Transitions', properties: [
                    prop.select('transition', 'Transition', 'slide', [{ value: 'none', label: 'None' }, { value: 'slide', label: 'Slide & Fade' }, { value: 'scale', label: 'Shrink & Grow' }, { value: 'draw', label: 'Retract & Draw' }]),
                    n('transitionDuration', 'Duration (seconds)', .8, .05),
                    n('transitionStagger', 'Stagger', .55, .05),
                    prop.number('transitionTravel', 'Travel Distance (px)', 12, { min: 0, step: 1, visibleWhen: [{ key: 'transition', equals: 'slide' }] }),
                ] },
            ] },
        ],
    };
}
