const PRIMARY_COLORS = ['red', 'blue', 'yellow'];

// The colour wheel, clockwise from the forge's top-right edge: the
// three primaries, with each secondary sitting between the two
// primaries that mix to make it. The hex forge has one edge per
// colour in this order; forging a spawner hexagon fills its edge.
// COLOR_HEX is the single source of truth for colour values: shape
// elements carry it as a CSS variable and the stylesheet derives
// the plain/spawner alphas from it.
const COLOR_WHEEL = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
const COLOR_HEX = {
    red: '#FF4757', orange: '#FF8C42', yellow: '#FFD32A',
    green: '#2ED573', blue: '#1E90FF', purple: '#A55EEA'
};

const SHAPE_SIZE = 80;
const BOT_LIMIT = 8;
const BOT_FORMULA_COLORS = PRIMARY_COLORS; // the bot formula: the three primaries
const OFFLINE_TICK_LIMIT = 1200; // 1 hour of 3s ticks
const SHAPE_HALF = SHAPE_SIZE / 2;
const HUNGRY_RATIO = 2; // reward value / menu value
const HUNGRY_MENU_MINUTES = 25; // menu budget in minutes of slot output
const HUNGRY_EAT_COOLDOWN = 2; // ticks digesting after each shape
const HUNGRY_BURST_COOLDOWN = 8; // ticks recovering after a burst
const WRAP_SIDES = 10; // merging to this many sides wraps to mixable
const MAX_SIDES = WRAP_SIDES - 1; // largest shape that exists

// A shape's cost in plain-circle equivalents: a plain shape with
// s sides embodies (s-1)! circles; spawner multiplies by 120 (a
// spawner circle is what a plain hexagon forges into) and mixable
// by the 362,880 circles a mixable circle embodies (9! — merging
// nine nonagons wraps).
function shapeCost(data) {
    let cost = 1;
    for (let i = 2; i < data.sides; i++) cost *= i;
    if (hasAttr(data, 'spawner')) cost *= 120;
    if (hasAttr(data, 'mixable')) cost *= 362880;
    return cost;
}

function hasAttr(data, attr) {
    return !!(data.attributes && data.attributes.includes(attr));
}

// A shape as stored in a spawner slot, the forge, or the trash:
// identity and position dropped, attributes copied.
function slotDataOf(shape) {
    return {
        color: shape.color,
        sides: shape.sides,
        attributes: [...(shape.attributes || [])]
    };
}

let pendingSaveState = null;
let saveQueued = false;
function saveState(state) {
    pendingSaveState = state;
    if (saveQueued) return;
    saveQueued = true;
    queueMicrotask(flushSaveState);
}
function flushSaveState() {
    saveQueued = false;
    if (!pendingSaveState) return;
    const state = pendingSaveState;
    pendingSaveState = null;
    StorageService.save(state.toJSON());
}
// Attribute identity as a comparable key, computed once per shape
// instead of sorting + JSON-stringifying on every comparison.
function attrKey(attributes) {
    return [...(attributes || [])].sort().join('+');
}
// Two mixable circles mix only if their colours are two steps apart
// on the wheel; the result is the colour between them (red + yellow =
// orange, orange + green = yellow, ...). Adjacent colours (red +
// orange) and opposites (red + green) do nothing. With six colours
// this never produces a tertiary.
function mixedColor(a, b) {
    const i = COLOR_WHEEL.indexOf(a);
    const j = COLOR_WHEEL.indexOf(b);
    if (i < 0 || j < 0) return null;
    const diff = (j - i + 6) % 6;
    if (diff === 2) return COLOR_WHEEL[(i + 1) % 6];
    if (diff === 4) return COLOR_WHEEL[(i + 5) % 6];
    return null;
}

const urlParams = new URLSearchParams(window.location.search);
const paramL = parseInt(urlParams.get('l'));
const MAX_SHAPES = isNaN(paramL) ? 64 : paramL;
const paramT = parseInt(urlParams.get('t'));
const SPAWN_INTERVAL = isNaN(paramT) ? 3000 : paramT;
const OFFLINE_SPAWN_LIMIT = MAX_SHAPES;
const CONTAINER = document.getElementById('game-container');

function isPointInElement(el, x, y) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

// Cumulative stats are a flat map: 'color|sides|attrKey' -> count.
// Anything else (including the old nested format) is dropped.
function normalizeStats(stats) {
    const out = {};
    if (!stats || typeof stats !== 'object' || Array.isArray(stats)) {
        return out;
    }
    Object.entries(stats).forEach(([key, count]) => {
        const [color, sides, attrs] = key.split('|');
        if (COLOR_WHEEL.includes(color) &&
            Number.isInteger(Number(sides)) &&
            Number(sides) >= 2 && Number(sides) <= 11 &&
            typeof attrs === 'string' &&
            Number.isFinite(count) && count >= 0) {
            out[key] = count;
        }
    });
    return out;
}

class GameState {
    constructor() {
        this.shapes = []; // array of plain objects
        this.stats = {};  // cumulative: 'color|sides|attrKey' -> count
        this.lastActiveTime = null;
        this.rngSlots = this.getDefaultSlots();
        this.hexSlot = null;
        this.trashSlot = null;
        this.trashBot = null; // {program} — a bot in the trash, rescuable
        this.forgeEdges = []; // colours whose forge edge is filled in
        this.formulaFed = []; // plain hexagons fed into the formula slot
        this.shapeBank = {}; // colour -> one stored shape, safe from bots
        this.botInForge = null; // id of a freshly forged bot sitting in the wheel centre
        this.bots = []; // {id, x, y, program: {color, sides, attributes, destX, destY, destType?} | null}
        this.botsCrafted = 0; // total bots ever forged (hungry shape origin)
        // The hungry shape: {x, y, angle, menu, index, pendingBurst}
        // or null. Menu/reward are hidden; only the next craving and
        // gauge progress show.
        this.hungry = null;
        this.bursts = 0; // hungry-shape menus completed
        // What the player has experienced, for the bot radial menu:
        // undiscovered colours/sides/attributes leave gaps in the rings.
        this.seen = { colors: [...PRIMARY_COLORS], sides: [2], attributes: ['spawner'], attrKeys: ['', 'spawner'] };
    }

    recordSeen(shapeData) {
        if (!this.seen.colors.includes(shapeData.color)) this.seen.colors.push(shapeData.color);
        if (!this.seen.sides.includes(shapeData.sides)) this.seen.sides.push(shapeData.sides);
        (shapeData.attributes || []).forEach(a => {
            if (!this.seen.attributes.includes(a)) this.seen.attributes.push(a);
        });
        const key = attrKey(shapeData.attributes);
        if (!this.seen.attrKeys.includes(key)) this.seen.attrKeys.push(key);
    }

    getDefaultSlots() {
        return [
            { color: PRIMARY_COLORS[0], sides: 2, attributes: ["spawner"] },
            { color: PRIMARY_COLORS[1], sides: 2, attributes: ["spawner"] },
            { color: PRIMARY_COLORS[2], sides: 2, attributes: ["spawner"] }
        ];
    }

    recordSpawn(shapeData) {
        this.recordSeen(shapeData);
        const key = `${shapeData.color}|${shapeData.sides}|` +
            attrKey(shapeData.attributes);
        this.stats[key] = (this.stats[key] || 0) + 1;
    }

    reset() {
        this.shapes = [];
        this.stats = {};
        this.lastActiveTime = null;
        this.rngSlots = this.getDefaultSlots();
        this.hexSlot = null;
        this.trashSlot = null;
        this.trashBot = null;
        this.forgeEdges = [];
        this.formulaFed = [];
        this.shapeBank = {};
        this.bots = [];
        this.botInForge = null;
        this.botsCrafted = 0;
        this.hungry = null;
        this.bursts = 0;
        this.seen = { colors: [...PRIMARY_COLORS], sides: [2], attributes: ['spawner'], attrKeys: ['', 'spawner'] };
    }

    toJSON() {
        return {
            shapes: this.shapes,
            stats: this.stats,
            lastActiveTime: this.lastActiveTime,
            rngSlots: this.rngSlots,
            hexSlot: this.hexSlot,
            trashSlot: this.trashSlot,
            trashBot: this.trashBot,
            forgeEdges: this.forgeEdges,
            formulaFed: this.formulaFed,
            shapeBank: this.shapeBank,
            bots: this.bots,
            botInForge: this.botInForge,
            botsCrafted: this.botsCrafted,
            hungry: this.hungry,
            bursts: this.bursts,
            seen: this.seen
        };
    }

    static fromJSON(data) {
        const state = new GameState();
        state.shapes = data.shapes ?? [];
        state.stats = normalizeStats(data.stats);
        state.lastActiveTime = data.lastActiveTime ?? null;
        state.rngSlots = data.rngSlots ?? state.getDefaultSlots();
        state.hexSlot = data.hexSlot ?? null;
        state.trashSlot = data.trashSlot ?? null;
        state.trashBot = (data.trashBot && typeof data.trashBot === 'object')
            ? { program: data.trashBot.program ?? null } : null;
        state.forgeEdges = Array.isArray(data.forgeEdges)
            ? [...new Set(data.forgeEdges.filter(c => COLOR_WHEEL.includes(c)))]
            : [];
        state.formulaFed = Array.isArray(data.formulaFed)
            ? [...new Set(data.formulaFed.filter(c => BOT_FORMULA_COLORS.includes(c)))]
            : [];
        state.shapeBank = {};
        const rawBank = data.shapeBank ?? data.hexBank;
        if (rawBank && typeof rawBank === 'object') {
            COLOR_WHEEL.forEach(c => {
                const d = rawBank[c];
                if (d && d.color === c && Number.isInteger(d.sides) &&
                    d.sides >= 2 && d.sides <= 11 &&
                    Array.isArray(d.attributes)) {
                    state.shapeBank[c] = {
                        color: c, sides: d.sides,
                        attributes: [...d.attributes]
                    };
                }
            });
        }
        state.bots = Array.isArray(data.bots) ? data.bots.slice(0, BOT_LIMIT) : [];
        state.botInForge = state.bots.some(b => b.id === data.botInForge)
            ? data.botInForge : null;
        state.botsCrafted = Number.isInteger(data.botsCrafted) && data.botsCrafted >= 0
            ? data.botsCrafted : state.bots.length;
        state.bursts = Number.isInteger(data.bursts) && data.bursts >= 0
            ? data.bursts : 0;
        state.hungry = (data.hungry && typeof data.hungry === 'object' &&
            Number.isFinite(data.hungry.x) && Number.isFinite(data.hungry.y) &&
            Array.isArray(data.hungry.menu))
            ? data.hungry : null;
        if (state.hungry) {
            // A menu generated before the wrap moved to 10 can crave
            // a 10/11-sided shape, which merging can no longer
            // produce — the hungry shape would wait forever for a
            // shape the player cannot make. Cap the cravings still
            // to come at the largest shape that exists; ones
            // already eaten keep their sides, so the burst reward
            // still pays for what was actually fed.
            const eaten = Number.isInteger(state.hungry.index)
                ? state.hungry.index : 0;
            state.hungry = {
                ...state.hungry,
                menu: state.hungry.menu.map((item, i) =>
                    i >= eaten && item && item.sides > MAX_SIDES
                        ? { ...item, sides: MAX_SIDES }
                        : item)
            };
        }
        if (data.seen && typeof data.seen === 'object') {
            const seen = data.seen;
            state.seen = {
                colors: Array.isArray(seen.colors)
                    ? seen.colors.filter(c => COLOR_WHEEL.includes(c)) : [...PRIMARY_COLORS],
                sides: Array.isArray(seen.sides)
                    ? seen.sides.filter(n => Number.isInteger(n) && n >= 2 && n <= 12) : [2],
                attributes: Array.isArray(seen.attributes)
                    ? seen.attributes.filter(a => typeof a === 'string') : ['spawner'],
                attrKeys: Array.isArray(seen.attrKeys)
                    ? seen.attrKeys.filter(k => typeof k === 'string')
                    : ['', 'spawner']
            };
        }
        // Anything already in the save has been experienced, even if
        // it predates the seen record.
        state.shapes.forEach(d => state.recordSeen(d));
        state.rngSlots.forEach(d => { if (d) state.recordSeen(d); });
        if (state.hexSlot) state.recordSeen(state.hexSlot);
        Object.values(state.shapeBank).forEach(d => state.recordSeen(d));
        state.forgeEdges.forEach(c => state.recordSeen({ color: c, sides: 6, attributes: ['spawner'] }));
        return state;
    }
}

// --- Save import validation ---
// Imported text is untrusted (it may be truncated or not a Shapes save
// at all), so it is checked and normalised into a fresh state before
// anything on the board is touched.
const SAVE_COLORS = COLOR_WHEEL;

function validateShapeData(data, requirePosition) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    if (!SAVE_COLORS.includes(data.color)) return null;
    if (!Number.isInteger(data.sides) || data.sides < 2 || data.sides > 99) return null;
    const attributes = data.attributes ?? [];
    if (!Array.isArray(attributes) ||
        !attributes.every(a => typeof a === 'string' && a.length <= 32)) return null;
    const shape = { color: data.color, sides: data.sides, attributes: [...attributes] };
    if (requirePosition) {
        if (!Number.isFinite(data.x) || !Number.isFinite(data.y)) return null;
        shape.id = (typeof data.id === 'string' && data.id) ? data.id
            : Math.random().toString(36).substr(2, 9);
        shape.x = data.x;
        shape.y = data.y;
    }
    return shape;
}

// Exported saves are gzip-compressed and base64-encoded behind this
// prefix, which keeps them much shorter than the raw JSON (the save is
// mostly repeated keys, so it compresses well). Anything without the
// prefix is treated as raw JSON.
const COMPRESSED_SAVE_PREFIX = 'SHAPES1:';

async function encodeSaveText(json) {
    if (typeof CompressionStream === 'undefined') return json;
    try {
        const stream = new Blob([json]).stream()
            .pipeThrough(new CompressionStream('gzip'));
        const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        return COMPRESSED_SAVE_PREFIX + btoa(binary);
    } catch (e) {
        return json;
    }
}

async function decodeSaveText(text) {
    const trimmed = typeof text === 'string' ? text.trim() : text;
    if (typeof trimmed !== 'string' || !trimmed.startsWith(COMPRESSED_SAVE_PREFIX)) {
        return text;
    }
    if (typeof DecompressionStream === 'undefined') {
        throw new Error('This browser cannot read compressed Shapes saves — try a newer browser.');
    }
    try {
        const binary = atob(trimmed.slice(COMPRESSED_SAVE_PREFIX.length).replace(/\s+/g, ''));
        const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
        const stream = new Blob([bytes]).stream()
            .pipeThrough(new DecompressionStream('gzip'));
        return await new Response(stream).text();
    } catch (e) {
        throw new Error('That compressed save is damaged — check the whole text was copied.');
    }
}

function parseImportedState(text) {
    if (typeof text !== 'string' || !text.trim()) {
        throw new Error('Nothing to import — paste a Shapes save first.');
    }
    if (text.length > 200000) throw new Error('That text is too long to be a Shapes save.');
    let data;
    try {
        data = JSON.parse(text.trim());
    } catch (e) {
        throw new Error('That does not look like a Shapes save (it is not valid save text).');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        !Array.isArray(data.shapes) || data.shapes.length > 500) {
        throw new Error('That does not look like a Shapes save (no shape list found).');
    }
    const shapes = data.shapes.map(d => validateShapeData(d, true));
    if (shapes.some(d => !d)) throw new Error('That save contains a shape this version does not understand.');
    // Duplicate ids would collide in the runtime map; re-key any repeats.
    const seen = new Set();
    shapes.forEach(d => {
        while (seen.has(d.id)) d.id = Math.random().toString(36).substr(2, 9);
        seen.add(d.id);
    });
    const stats = data.stats ?? {};
    if (!stats || typeof stats !== 'object' || Array.isArray(stats) ||
        !Object.values(stats).every(n =>
            Number.isFinite(n) && n >= 0)) {
        throw new Error('That save has damaged stats.');
    }
    const rngSlots = data.rngSlots ?? [];
    if (!Array.isArray(rngSlots) || rngSlots.length > 3) {
        throw new Error('That save has damaged spawner slots.');
    }
    const slots = rngSlots.map(d => d === null ? null : validateShapeData(d, false));
    if (slots.some((d, i) => rngSlots[i] !== null && !d)) {
        throw new Error('That save has a spawner slot this version does not understand.');
    }
    const hexSlot = data.hexSlot == null ? null : validateShapeData(data.hexSlot, false);
    const trashSlot = data.trashSlot == null ? null : validateShapeData(data.trashSlot, false);
    if ((data.hexSlot != null && !hexSlot) || (data.trashSlot != null && !trashSlot)) {
        throw new Error('That save has a forge/trash shape this version does not understand.');
    }
    const forgeEdges = data.forgeEdges ?? [];
    if (!Array.isArray(forgeEdges) ||
        !forgeEdges.every(c => COLOR_WHEEL.includes(c))) {
        throw new Error('That save has damaged forge upgrades.');
    }
    const formulaFed = data.formulaFed ?? [];
    if (!Array.isArray(formulaFed) ||
        !formulaFed.every(c => BOT_FORMULA_COLORS.includes(c))) {
        throw new Error('That save has a damaged formula slot.');
    }
    const shapeBank = data.shapeBank ?? data.hexBank ?? {};
    if (!shapeBank || typeof shapeBank !== 'object' ||
        Array.isArray(shapeBank) ||
        !Object.entries(shapeBank).every(([c, d]) => {
            const v = validateShapeData(d, false);
            return COLOR_WHEEL.includes(c) && v && v.color === c;
        })) {
        throw new Error('That save has a damaged shape bank.');
    }
    const rawBots = data.bots ?? [];
    if (!Array.isArray(rawBots) || rawBots.length > BOT_LIMIT) {
        throw new Error('That save has damaged bots.');
    }
    const bots = rawBots.map(d => {
        if (!d || typeof d !== 'object' || !Number.isFinite(d.x) || !Number.isFinite(d.y)) return null;
        let program = null;
        if (d.program != null) {
            const shape = validateShapeData(d.program, false);
            if (!shape || !Number.isFinite(d.program.destX) || !Number.isFinite(d.program.destY)) return null;
            program = { ...shape, destX: d.program.destX, destY: d.program.destY };
            if (d.program.destType === 'forge' || d.program.destType === 'hungry' ||
                d.program.destType === 'spawner' ||
                d.program.destType === 'trash') {
                program.destType = d.program.destType;
            }
        }
        return {
            id: (typeof d.id === 'string' && d.id) ? d.id : Math.random().toString(36).substr(2, 9),
            x: d.x, y: d.y, program
        };
    });
    if (bots.some(d => !d)) throw new Error('That save has a bot this version does not understand.');
    let trashBot = null;
    if (data.trashBot != null) {
        if (typeof data.trashBot !== 'object' || Array.isArray(data.trashBot) ||
            bots.length >= BOT_LIMIT) {
            throw new Error('That save has a damaged trash bot.');
        }
        let program = null;
        if (data.trashBot.program != null) {
            const shape = validateShapeData(data.trashBot.program, false);
            if (!shape || !Number.isFinite(data.trashBot.program.destX) ||
                !Number.isFinite(data.trashBot.program.destY)) {
                throw new Error('That save has a damaged trash bot.');
            }
            program = { ...shape, destX: data.trashBot.program.destX,
                destY: data.trashBot.program.destY };
            if (data.trashBot.program.destType === 'forge' ||
                data.trashBot.program.destType === 'hungry' ||
                data.trashBot.program.destType === 'spawner' ||
                data.trashBot.program.destType === 'trash') {
                program.destType = data.trashBot.program.destType;
            }
        }
        trashBot = { program };
    }
    let hungry = null;
    if (data.hungry != null) {
        const h = data.hungry;
        const menu = Array.isArray(h.menu)
            ? h.menu.map(d => validateShapeData(d, false)) : [];
        const pending = Array.isArray(h.pendingBurst)
            ? h.pendingBurst.map(d => validateShapeData(d, false)) : null;
        if (!Number.isFinite(h.x) || !Number.isFinite(h.y) ||
            menu.length > 12 || menu.some(d => !d) ||
            (pending && (pending.length > 300 || pending.some(d => !d)))) {
            throw new Error('That save has a hungry shape this version does not understand.');
        }
        hungry = {
            x: h.x, y: h.y,
            angle: Number.isFinite(h.angle) ? h.angle : 0,
            menu,
            index: Math.min(Math.max(0, h.index | 0), menu.length),
            pendingBurst: pending && pending.length ? pending : null,
            cooldown: Number.isInteger(h.cooldown)
                ? Math.min(Math.max(0, h.cooldown), HUNGRY_BURST_COOLDOWN) : 0
        };
    }
    const state = GameState.fromJSON({
        shapes,
        stats: normalizeStats(stats),
        // Importing is not time away from the game: no offline spawns
        // for however long the save sat in a note somewhere.
        lastActiveTime: Date.now(),
        rngSlots: slots,
        hexSlot,
        trashSlot,
        trashBot,
        forgeEdges,
        formulaFed,
        shapeBank,
        bots,
        botInForge: data.botInForge,
        botsCrafted: data.botsCrafted,
        hungry,
        bursts: data.bursts,
        seen: data.seen
    });
    return state;
}


class StorageService {
    static save(state) {
        localStorage.setItem('game_state', JSON.stringify(state));
    }

    static load() {
        const raw = localStorage.getItem('game_state');
        if (!raw) return null;
        try {
            return JSON.parse(raw);
        } catch (e) {
            console.error('Failed to parse game state', e);
            return null;
        }
    }

    static clear() {
        localStorage.removeItem('game_state');
    }
}

function polygonPoints(sides) {
    // Regular polygon vertices, starting from the top; squares are
    // rotated 45 degrees so their sides are axis-aligned. Odd-sided
    // polygons have no bottom vertex, so their bounding box sits
    // high in the element (a triangle's base is at 75% height);
    // shift the vertices so the bounding box is centred, or the
    // shape looks like it floats in its slot.
    const offset = sides === 4 ? Math.PI / 4 : 0;
    const points = [];
    for (let i = 0; i < sides; i++) {
        const angle = (i * 2 * Math.PI / sides) - (Math.PI / 2) + offset;
        points.push([50 + 50 * Math.cos(angle), 50 + 50 * Math.sin(angle)]);
    }
    const xs = points.map(pt => pt[0]);
    const ys = points.map(pt => pt[1]);
    const dx = 50 - (Math.min(...xs) + Math.max(...xs)) / 2;
    const dy = 50 - (Math.min(...ys) + Math.max(...ys)) / 2;
    return points.map(([x, y]) => [x + dx, y + dy]);
}

function polygonClipPath(sides) {
    const vertices = polygonPoints(sides).map(([x, y]) =>
        `${x.toFixed(1)}% ${y.toFixed(1)}%`);
    return `polygon(${vertices.join(', ')})`;
}

// Board-shape shadows, baked once per (sides, spawner) into a
// sprite the GPU can texture-sample. A CSS drop-shadow filter
// re-renders an offscreen blur for every shape whenever the board
// repaints — at burst counts that alone halves the frame rate on
// a phone, however idle the CPU looks. The sprite is the same
// shadow/outline, pre-rendered: plain shapes get the soft
// drop-shadow, spawner shapes the black outline plus its slight
// shadow. At most 16 sprites exist (8 side counts x 2 kinds),
// shared by every shape on the board.
const shadowSprites = new Map();
function shadowSprite(sides, spawner) {
    const key = `${sides}:${spawner ? 'spawner' : 'plain'}`;
    if (shadowSprites.has(key)) return shadowSprites.get(key);
    let url = null;
    try {
        const scale = 2; // crisp on high-density phone screens
        const pad = 24; // room for the blur, in CSS px
        const size = SHAPE_SIZE + pad * 2;
        const canvas = document.createElement('canvas');
        canvas.width = size * scale;
        canvas.height = size * scale;
        const ctx = canvas.getContext('2d');
        if (ctx) {
            ctx.scale(scale, scale);
            const path = () => {
                ctx.beginPath();
                if (sides === 2) {
                    ctx.arc(pad + SHAPE_HALF, pad + SHAPE_HALF,
                        SHAPE_HALF, 0, Math.PI * 2);
                } else {
                    polygonPoints(sides).forEach(([x, y], i) => {
                        const px = pad + x * SHAPE_SIZE / 100;
                        const py = pad + y * SHAPE_SIZE / 100;
                        if (i === 0) ctx.moveTo(px, py);
                        else ctx.lineTo(px, py);
                    });
                    ctx.closePath();
                }
            };
            if (spawner) {
                // Black outline: a stroke centred on the edge, the
                // inner half covered by the shape itself.
                path();
                ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
                // Shadow blur/offset are in device pixels, not
                // transformed by ctx.scale — multiply by hand.
                ctx.shadowBlur = 2 * scale;
                ctx.strokeStyle = 'black';
                // 1px thicker than the original outline: the
                // stroke is centred on the edge, so ~3px shows
                // outside the shape.
                ctx.lineWidth = 6;
                ctx.lineJoin = 'round';
                ctx.stroke();
            } else {
                // Soft shadow only: draw the silhouette off-canvas
                // and let its shadow land in place, so no solid
                // fill darkens the translucent shape.
                ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
                ctx.shadowBlur = 10 * scale;
                ctx.shadowOffsetX = size * scale;
                ctx.fillStyle = 'black';
                ctx.save();
                ctx.translate(-size, 0);
                path();
                ctx.fill();
                ctx.restore();
            }
            url = canvas.toDataURL();
        }
    } catch (e) {
        url = null; // fall back to the CSS filter
    }
    shadowSprites.set(key, url);
    return url;
}

// The one way a shape gets drawn: board shapes, panel previews and
// stats mini-shapes all come from here, so they can't drift apart.
// Colour rides along as a CSS variable from COLOR_HEX; the
// stylesheet derives plain/spawner alphas from it.
function createShapeElement(data, className) {
    const el = document.createElement('div');
    el.classList.add(className);
    if (hasAttr(data, 'spawner')) el.classList.add('spawner');
    if (hasAttr(data, 'mixable')) el.classList.add('mixable');
    el.style.setProperty('--shape-color', COLOR_HEX[data.color] || '#ffffff');
    if (className === 'shape') {
        const sprite = shadowSprite(data.sides, hasAttr(data, 'spawner'));
        if (sprite) el.style.setProperty('--shadow-sprite', `url("${sprite}")`);
        else el.classList.add('shadow-filter-fallback');
    }

    const inner = document.createElement('div');
    inner.classList.add('shape-inner');
    if (data.sides === 2) { // Circle
        inner.style.borderRadius = '50%';
    } else {
        inner.style.clipPath = polygonClipPath(data.sides);
    }
    el.appendChild(inner);
    return el;
}

class Shape {
    constructor(x, y, color, sides, id = null, attributes = [], data = null) {
        this.id = id || Math.random().toString(36).substr(2, 9);
        this.x = x;
        this.y = y;
        this.color = color;
        this.sides = sides; // 2 for circle, 3 for triangle, 4 square, etc.
        this.attributes = attributes;
        this.attrKey = attrKey(attributes);
        // The saved record for this shape, kept in sync by
        // setPosition so per-frame code never searches state.shapes.
        this.data = data || { id: this.id, x, y, color, sides, attributes };
        this.width = SHAPE_SIZE;
        this.height = SHAPE_SIZE;
        this.element = null;

        this.init();
    }

    init() {
        this.element = createShapeElement(this, 'shape');
        this.element.classList.add('spawn-anim');
        // A filled-forwards pop-in would otherwise override the
        // transform forever (active scale, flight rotation).
        this.element.addEventListener('animationend', () => {
            this.element.classList.remove('spawn-anim', 'merge-anim');
        });
        this.element.style.setProperty('--x', `${this.x}px`);
        this.element.style.setProperty('--y', `${this.y}px`);
        this.element.dataset.id = this.id;
        CONTAINER.appendChild(this.element);
    }

    setPosition(x, y) {
        this.x = x;
        this.y = y;
        this.data.x = x;
        this.data.y = y;
        this.element.style.setProperty('--x', `${x}px`);
        this.element.style.setProperty('--y', `${y}px`);
    }

    destroy() {
        this.element.remove();
    }
}

class ShapeCounter {
    constructor(gameState) {
        this.state = gameState;
        this.element = document.getElementById('shape-counter');
        this.overlay = document.getElementById('stats-overlay');
        this.btn = this.element; // refused-drop settling anchor
        this.bankSlotEls = {};
        this.statsView = 'now'; // 'now' | 'total'
        this.statsAttr = ''; // attrKey page

        this.element.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleStats();
        });

        // A live refresh rebuilds the panel, so it must not land
        // while a finger is on it: replacing the tab (or bank
        // shape) under the finger eats the tap. Defer until the
        // finger lifts; the click fires first, then the refresh.
        this.statsPointerId = null;
        this.statsRefreshPending = false;
        if (this.overlay) {
            this.overlay.addEventListener('pointerdown', (e) => {
                if (this.statsPointerId === null) {
                    this.statsPointerId = e.pointerId;
                }
            });
            const lift = (e) => {
                if (e.pointerId !== this.statsPointerId) return;
                this.statsPointerId = null;
                if (this.statsRefreshPending) {
                    this.statsRefreshPending = false;
                    this.scheduleStatsRefresh();
                }
            };
            this.overlay.addEventListener('pointerup', lift);
            this.overlay.addEventListener('pointercancel', lift);
        }
    }

    // Live stats: while the overlay is open, board changes
    // re-render it. Coalesced to one render per frame so a burst
    // spawning a hundred shapes doesn't rebuild the panel a
    // hundred times.
    scheduleStatsRefresh() {
        if (!this.overlay || this.overlay.classList.contains('hidden') ||
            this.statsRefreshQueued) return;
        this.statsRefreshQueued = true;
        const run = () => {
            this.statsRefreshQueued = false;
            if (this.overlay.classList.contains('hidden')) return;
            if (this.statsPointerId !== null) {
                this.statsRefreshPending = true;
                return;
            }
            this.renderStats();
        };
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(run);
        } else if (typeof queueMicrotask === 'function') {
            queueMicrotask(run);
        } else run();
    }

    updateDisplay(count) {
        this.scheduleStatsRefresh();
        if (this.element) {
            this.element.textContent = count;
            if (count >= MAX_SHAPES) {
                this.element.classList.add('limit-reached');
            } else {
                this.element.classList.remove('limit-reached');
            }
        }
    }

    toggleStats() {
        if (this.overlay.classList.contains('hidden')) {
            this.renderStats();
            this.overlay.classList.remove('hidden');
        } else {
            this.overlay.classList.add('hidden');
            if (this.onRender) this.onRender();
        }
    }

    // The shape bank: a row at the bottom of the stats panel,
    // one slot per seen colour lined up with its stats column.
    // A slot stores a
    // single shape of that colour, out of reach of bots and
    // merging — a safe place for the last hexagon source.
    // Manual only: bots neither deposit nor fetch here.
    bankEligible(shape, color) {
        return shape && shape.color === color &&
            !this.state.shapeBank[color];
    }

    bankDropAt(x, y) {
        if (!this.overlay ||
            this.overlay.classList.contains('hidden')) return null;
        for (const color of COLOR_WHEEL) {
            const el = this.bankSlotEls[color];
            if (el && isPointInElement(el, x, y)) return color;
        }
        return null;
    }

    depositBank(shape, color) {
        if (!this.bankEligible(shape, color)) return false;
        this.state.shapeBank[color] = slotDataOf(shape);
        saveState(this.state);
        this.renderStats();
        return true;
    }

    seenColors() {
        return COLOR_WHEEL.filter(c => this.state.seen.colors.includes(c));
    }

    renderBank(row = 3) {
        this.bankSlotEls = {};
        this.seenColors().forEach((color, i) => {
            const slot = document.createElement('div');
            slot.classList.add('bank-slot');
            slot.dataset.color = color;
            slot.style.gridColumn = String(i + 1);
            slot.style.gridRow = String(row);
            const stored = this.state.shapeBank[color];
            if (stored) {
                const mini = createShapeElement(stored, 'bank-shape');
                mini.addEventListener('pointerdown', (e) => {
                    e.stopPropagation();
                    if (this.onBankShapeDown) {
                        this.onBankShapeDown(color, e);
                    }
                });
                slot.appendChild(mini);
            } else {
                slot.classList.add('empty');
                slot.style.setProperty('--slot-color', COLOR_HEX[color]);
            }
            this.overlay.appendChild(slot);
            this.bankSlotEls[color] = slot;
        });
    }

    // Attribute pages the player has encountered, plain first.
    attrPages() {
        const order = ['', 'spawner', 'mixable', 'mixable+spawner'];
        return order.filter(k => k === '' ||
            this.state.seen.attrKeys.includes(k));
    }

    // Counts for the selected view + attribute page:
    // Map colour -> Map sides -> count.
    statsCounts() {
        const out = new Map();
        const add = (color, sides, n) => {
            if (!out.has(color)) out.set(color, new Map());
            const bySides = out.get(color);
            bySides.set(sides, (bySides.get(sides) || 0) + n);
        };
        if (this.statsView === 'now') {
            const shapes = [...this.state.shapes];
            if (this.state.hexSlot) shapes.push(this.state.hexSlot);
            shapes.forEach(d => {
                if (attrKey(d.attributes) === this.statsAttr) {
                    add(d.color, d.sides, 1);
                }
            });
        } else {
            Object.entries(this.state.stats).forEach(([key, count]) => {
                const [color, sides, attrs] = key.split('|');
                if (attrs === this.statsAttr && count > 0) {
                    add(color, Number(sides), count);
                }
            });
        }
        return out;
    }

    renderStatsTabs() {
        const header = document.createElement('div');
        header.classList.add('stats-tabs');
        const viewRow = document.createElement('div');
        viewRow.classList.add('stats-tab-row');
        header.appendChild(viewRow);
        const viewIcons = {
            // Clock: what is on the board right now.
            now: '<svg viewBox="0 0 24 24" width="18" height="18" ' +
                'fill="none" stroke="currentColor" stroke-width="2" ' +
                'stroke-linecap="round"><circle cx="12" cy="12" r="9"/>' +
                '<path d="M12 7v5l3 2"/></svg>',
            // Ledger: cumulative totals.
            total: '<svg viewBox="0 0 24 24" width="18" height="18" ' +
                'fill="none" stroke="currentColor" stroke-width="2" ' +
                'stroke-linecap="round"><path d="M5 4h13a1 1 0 0 1 1 1v15H6a1 1 0 0 1-1-1z"/>' +
                '<path d="M5 16a1 1 0 0 1 1-1h13"/><path d="M9 8h6"/></svg>',
        };
        [['now', 'Now'], ['total', 'Total']].forEach(([view, label]) => {
            const btn = document.createElement('button');
            btn.classList.add('stats-tab');
            if (this.statsView === view) btn.classList.add('selected');
            btn.innerHTML = viewIcons[view];
            btn.title = label;
            btn.setAttribute('aria-label', label);
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.statsView = view;
                this.renderStats();
            });
            viewRow.appendChild(btn);
        });
        const attrRow = document.createElement('div');
        attrRow.classList.add('stats-tab-row');
        header.appendChild(attrRow);
        this.attrPages().forEach(key => {
            const btn = document.createElement('button');
            btn.classList.add('stats-tab');
            if (this.statsAttr === key) btn.classList.add('selected');
            btn.appendChild(createShapeElement(
                { color: 'red', sides: 6,
                  attributes: key ? key.split('+') : [] },
                'mini-shape'));
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.statsAttr = key;
                this.renderStats();
            });
            attrRow.appendChild(btn);
        });
        return header;
    }

    renderStats() {
        if (!this.attrPages().includes(this.statsAttr)) {
            this.statsAttr = '';
        }
        // Clearing the panel clamps its scroll position to the
        // top; a live refresh every tick would yank a scrolled
        // panel back up while it is being read.
        const scrollTop = this.overlay.scrollTop;
        this.overlay.innerHTML = '';
        // Explicit columns so the tab header's 1 / -1 span covers
        // the whole panel width (implicit columns would leave it
        // squished into the first one).
        this.overlay.style.gridTemplateColumns =
            `repeat(${this.seenColors().length}, ` +
            'minmax(38px, max-content))';
        this.overlay.appendChild(this.renderStatsTabs());

        // Hungry-shape burst count sits between the tabs and the
        // shape columns, once the player has met it.
        const showBursts = this.state.hungry || this.state.bursts > 0;
        if (showBursts) {
            const row = document.createElement('div');
            row.classList.add('stat-burst-row');
            row.style.gridRow = '2';
            const star = document.createElement('div');
            star.classList.add('stat-burst-star');
            star.innerHTML = hungryOutlineSVG(1);
            const val = document.createElement('span');
            val.textContent = this.state.bursts;
            row.appendChild(star);
            row.appendChild(val);
            this.overlay.appendChild(row);
        }
        const statsRow = showBursts ? 3 : 2;
        const counts = this.statsCounts();
        const attrs = this.statsAttr ? this.statsAttr.split('+') : [];

        this.seenColors().forEach((color, i) => {
            const colDiv = document.createElement('div');
            colDiv.classList.add('stat-column');
            colDiv.style.gridColumn = String(i + 1);
            colDiv.style.gridRow = String(statsRow);
            const bySides = counts.get(color) || new Map();
            [...bySides.keys()].sort((a, b) => a - b).forEach(nSides => {
                const item = document.createElement('div');
                item.classList.add('stat-item');
                const val = document.createElement('span');
                val.textContent = bySides.get(nSides);
                item.appendChild(createShapeElement(
                    { color, sides: nSides, attributes: attrs },
                    'mini-shape'));
                item.appendChild(val);
                colDiv.appendChild(item);
            });
            this.overlay.appendChild(colDiv);
        });

        this.renderBank(statsRow + 1);
        this.overlay.scrollTop = scrollTop;
    }
}

class SpawnerSlots {
    constructor(state, onShapeDown) {
        this.state = state;
        this.onShapeDown = onShapeDown;
        this.btn = document.getElementById('dice-btn');
        this.overlay = document.getElementById('rng-overlay');

        if (this.btn) {
            this.btn.addEventListener('click', (e) => {
                e.stopPropagation();
                // While picking a bot destination, tapping the
                // spawner selects it instead of toggling the panel.
                if (this.onPickDestination && this.onPickDestination()) return;
                this.toggle();
            });
        }
        if (this.overlay) {
            this.overlay.addEventListener('pointerdown', (e) => {
                if (this.onPickDestination && this.onPickDestination()) {
                    e.stopPropagation();
                }
            });
        }
        this.renderButton();
    }

    // The button is a live miniature of the slots themselves: one
    // small shape per slot, a dash for an empty one.
    renderButton() {
        if (!this.btn) return;
        this.btn.innerHTML = '';
        this.state.rngSlots.forEach(slot => {
            if (!slot) {
                const dash = document.createElement('span');
                dash.classList.add('slot-icon-empty');
                dash.textContent = '–';
                this.btn.appendChild(dash);
            } else {
                this.btn.appendChild(createShapeElement(slot, 'slot-icon'));
            }
        });
    }

    roll() {
        const slots = this.state.rngSlots;
        const index = Math.floor(Math.random() * slots.length);

        // Visual Feedback: the rolled slot pulses in the button
        // miniature, and in the panel too when it is open.
        if (this.btn && this.btn.children[index]) {
            const icon = this.btn.children[index];
            icon.classList.remove('pulse-active');
            void icon.offsetWidth;
            icon.classList.add('pulse-active');
        }
        if (this.overlay && !this.overlay.classList.contains('hidden')) {
            const slotElements = this.overlay.querySelectorAll('.rng-slot');
            if (slotElements[index]) {
                const el = slotElements[index];
                el.classList.remove('pulse-active');
                // Force reflow
                void el.offsetWidth;
                el.classList.add('pulse-active');
            }
        }

        const slot = slots[index];
        if (!slot) return null;

        return { ...slot, index };
    }

    checkDrop(x, y) {
        const panelOpen = this.overlay && !this.overlay.classList.contains('hidden');
        const onPanel = panelOpen && isPointInElement(this.overlay, x, y);
        const onButton = isPointInElement(this.btn, x, y);
        if (!onPanel && !onButton) return -1;

        if (onPanel) {
            // Prefer the specific empty slot under the pointer
            const slotElements = this.overlay.querySelectorAll('.rng-slot');
            for (let i = 0; i < slotElements.length; i++) {
                if (this.state.rngSlots[i] !== null) continue;
                if (isPointInElement(slotElements[i], x, y)) return i;
            }
        }
        // Anywhere else on the panel or button: first empty slot
        const firstEmpty = this.state.rngSlots.indexOf(null);
        return firstEmpty === -1 ? -2 : firstEmpty;
    }

    clearSlot(index) {
        this.state.rngSlots[index] = null;
        this.render();
        saveState(this.state);
    }

    toggle() {
        if (this.overlay && this.overlay.classList.contains('hidden')) {
            this.render();
            this.overlay.classList.remove('hidden');
        } else if (this.overlay) {
            this.overlay.classList.add('hidden');
        }
    }

    render() {
        this.renderButton();
        if (!this.overlay) return;
        this.overlay.innerHTML = '';
        const slots = this.state.rngSlots;

        slots.forEach((slot, index) => {
            const slotEl = document.createElement('div');
            slotEl.classList.add('rng-slot');

            if (!slot) {
                slotEl.classList.add('empty');
            } else {
                const shapeDiv = createShapeElement(slot, 'preview-shape');
                shapeDiv.addEventListener('pointerdown', (e) => {
                    e.stopPropagation();
                    if (this.onShapeDown) this.onShapeDown(index, e);
                });
                slotEl.appendChild(shapeDiv);
            }

            this.overlay.appendChild(slotEl);
        });
    }
}



// Hexagon vertices (pointy top) at the same radius as a shape's
// clip-path, so a seated hexagon's edges coincide with the outline.
const FORGE_HEX_POINTS = [[50, 0], [93.3, 25], [93.3, 75], [50, 100], [6.7, 75], [6.7, 25]];

function forgeEdgesSVG(filledColors, opts) {
    const lines = COLOR_WHEEL.map((color, i) => {
        const [x1, y1] = FORGE_HEX_POINTS[i];
        const [x2, y2] = FORGE_HEX_POINTS[(i + 1) % 6];
        const filled = filledColors.includes(color);
        const stroke = filled ? COLOR_HEX[color] : opts.emptyStroke;
        const width = filled ? opts.filledWidth : opts.emptyWidth;
        const glow = filled ? ` style="filter: drop-shadow(0 0 4px ${COLOR_HEX[color]})"` : '';
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"${glow}/>`;
    }).join('');
    const points = FORGE_HEX_POINTS.map(pt => pt.join(',')).join(' ');
    return `<svg viewBox="0 0 100 100" aria-hidden="true">` +
        `<polygon points="${points}" fill="${opts.fill}" stroke="none"/>${lines}</svg>`;
}

// A ring of diagonal grip marks around the wheel's rim — the drag
// handle convention, bent around a circle. Each mark leans like a
// slash, so the ring reads as something that turns.
function forgeWheelGripSVG() {
    const marks = [];
    const count = 36;
    for (let i = 0; i < count; i++) {
        const a = (i / count) * 2 * Math.PI;
        const ux = Math.cos(a), uy = Math.sin(a);   // radial
        const vx = -Math.sin(a), vy = Math.cos(a);  // tangential
        const x1 = 84 + ux * 68 - vx * 4.5;
        const y1 = 84 + uy * 68 - vy * 4.5;
        const x2 = 84 + ux * 78 + vx * 4.5;
        const y2 = 84 + uy * 78 + vy * 4.5;
        marks.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" ` +
            `x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`);
    }
    return `<svg viewBox="0 0 168 168" aria-hidden="true">` +
        `<g stroke="rgba(255, 255, 255, 0.38)" stroke-width="3.5" ` +
        `stroke-linecap="round">${marks.join('')}</g></svg>`;
}

class ForgeUI {
    constructor(state, onShapeDown, onEject, onCountChange, onForgeBot) {
        this.state = state;
        this.onShapeDown = onShapeDown;
        this.onEject = onEject;
        this.onCountChange = onCountChange;
        this.onForgeBot = onForgeBot;
        this.btn = document.getElementById('hexagon-btn');
        this.overlay = document.getElementById('spawner-overlay');
        this.converting = false;
        this.closeAfterAutoSpin = false; // bot delivery opened the panel itself
        // The forge overlay is a wheel: dragging its rim spins it, and
        // a full 360-degree turn converts the shape inside. Flinging
        // the wheel ejects the converted shape onto the board.
        this.wheelAngle = 0;   // visual rotation, degrees
        this.spinAccum = 0;    // signed degrees turned toward conversion
        this.spinSlot = null;  // shape the accumulated spin belongs to
        this.omega = 0;        // angular velocity, rad/s
        this.contactAngle = 0; // where the player's hand is on the rim
        this.wheelDrag = null;
        this.freeSpinning = false;
        if (this.overlay) {
            this.overlay.addEventListener('pointerdown', (e) => this.onWheelDown(e));
            this.overlay.addEventListener('pointermove', (e) => this.onWheelMove(e));
            this.overlay.addEventListener('pointerup', (e) => this.onWheelUp(e));
            this.overlay.addEventListener('pointercancel', (e) => this.onWheelUp(e));
        }

        if (this.btn && this.overlay) {
            this.btn.addEventListener('click', (e) => {
                e.stopPropagation();
                // While picking a bot destination, tapping the forge
                // selects it instead of toggling/converting.
                if (this.onPickDestination && this.onPickDestination()) return;
                this.onButtonPress();
            });
        }
        this.render();
    }

    // A hexagon sitting in the forge hasn't converted yet. The corner
    // button pulses to say so, and pressing it is the second step that
    // actually converts it. Otherwise the button just toggles the panel.
    // A spawner hexagon whose colour edge is already filled comes
    // back out as a spawner hexagon: the wheel outputs the same
    // shape that went in.
    get repeatSpawnerHex() {
        const slot = this.state.hexSlot;
        return !!slot && slot.sides === 6 && hasAttr(slot, 'spawner') &&
            this.state.forgeEdges.includes(slot.color);
    }

    get awaitingConversion() {
        if (this.converting || !this.state.hexSlot ||
            this.state.hexSlot.sides !== 6) return false;
        // A repeat spawner hexagon that has already been through
        // the wheel stays a hexagon, so it is done converting —
        // otherwise the button would pulse and spin forever.
        return !(this.repeatSpawnerHex &&
            this.spinSlot === this.state.hexSlot);
    }

    // The bot formula: with all three primary edges filled, each
    // highlighted edge projects two dotted lines straight out from
    // its corners to the wheel's edge, drawing half of a temporary
    // slot hanging over the edge — one slot per primary colour.
    // Feed each slot a plain hexagon of its colour, then spin to
    // forge a bot (edges consumed). At the bot cap no slots appear.
    get formulaActive() {
        return this.state.bots.length + (this.state.trashBot ? 1 : 0) < BOT_LIMIT &&
            BOT_FORMULA_COLORS.every(c => this.state.forgeEdges.includes(c));
    }

    get formulaReady() {
        return this.formulaActive &&
            BOT_FORMULA_COLORS.every(c => this.state.formulaFed.includes(c));
    }

    // The colour of the formula slot at a point, or null. The slots
    // spin with the wheel, so the point is un-rotated into the
    // wheel's frame before checking the slot rectangles.
    formulaDropAt(x, y) {
        if (!this.formulaActive || !this.formulaSlotRects) return null;
        if (!this.overlay || this.overlay.classList.contains('hidden')) return null;
        const rect = this.overlay.getBoundingClientRect();
        const scale = 216 / rect.width;
        let lx = (x - rect.left) * scale - 108;
        let ly = (y - rect.top) * scale - 108;
        const a = -this.wheelAngle * Math.PI / 180;
        const rx = lx * Math.cos(a) - ly * Math.sin(a) + 108;
        const ry = lx * Math.sin(a) + ly * Math.cos(a) + 108;
        for (const color of BOT_FORMULA_COLORS) {
            const s = this.formulaSlotRects[color];
            if (rx >= s.x && rx <= s.x + 80 && ry >= s.y && ry <= s.y + 80) return color;
        }
        return null;
    }

    // Returns true if the shape was accepted into that colour's slot.
    feedFormula(shape, slotColor) {
        if (!this.formulaActive) return false;
        if (shape.sides !== 6 || (shape.attributes && shape.attributes.length)) return false;
        if (!BOT_FORMULA_COLORS.includes(shape.color)) return false;
        if (slotColor && shape.color !== slotColor) return false;
        if (this.state.formulaFed.includes(shape.color)) return false;
        this.state.formulaFed.push(shape.color);
        saveState(this.state);
        this.render();
        return true;
    }

    updatePulse() {
        if (this.btn) this.btn.classList.toggle('pulsing',
            !!this.awaitingConversion || this.formulaReady);
    }

    onButtonPress() {
        // The player is taking over the panel; don't auto-close it
        // out from under them when a bot's spin finishes.
        this.closeAfterAutoSpin = false;
        if (this.awaitingConversion || this.formulaReady) {
            // Open the panel so the conversion animation is visible,
            // and leave it open afterwards.
            this.overlay.classList.remove('hidden');
            this.render();
            this.animateConversion();
        } else {
            this.toggle();
        }
    }

    toggle() {
        if (this.overlay.classList.contains('hidden')) {
            this.overlay.classList.remove('hidden');
            this.render();
        } else {
            this.overlay.classList.add('hidden');
            if (this.onRender) this.onRender();
        }
    }

    checkDrop(x, y) {
        const panelOpen = this.overlay && !this.overlay.classList.contains('hidden');
        if (panelOpen && isPointInElement(this.overlay, x, y)) return true;
        return isPointInElement(this.btn, x, y);
    }

    render() {
        this.updatePulse();
        // The corner button carries the same filled edges, so the
        // upgrade stays visible with the panel closed.
        if (this.btn) {
            this.btn.innerHTML = forgeEdgesSVG(this.state.forgeEdges, {
                fill: 'rgba(255, 255, 255, 0.1)',
                emptyStroke: 'rgba(255, 255, 255, 0.25)',
                emptyWidth: 4, filledWidth: 6
            });
        }
        if (!this.overlay) return;
        this.overlay.innerHTML = '';
        this.overlay.classList.toggle('wheel-armed',
            !!this.state.hexSlot || this.formulaReady);
        if (this.spinSlot !== this.state.hexSlot) {
            this.spinSlot = this.state.hexSlot;
            this.spinAccum = 0;
            this.omega = 0;
            if (this.state.hexSlot) {
                // Seat each new hexagon aligned with the slot outline,
                // whatever angle the wheel was left at.
                this.wheelAngle = Math.round(this.wheelAngle / 60) * 60;
            }
        }
        const wheel = document.createElement('div');
        wheel.classList.add('forge-wheel');
        wheel.innerHTML = forgeWheelGripSVG();
        this.overlay.appendChild(wheel);
        this.wheelEl = wheel;

        // The slot is just the hexagon's outline: grey edges, filled
        // in with colour as spawner hexagons are forged into it. The
        // shape sitting in the forge renders on top of the outline.
        const wrap = document.createElement('div');
        wrap.classList.add('forge-slot-wrap');
        // A freshly forged bot sits in the centre slot, hiding the
        // hex outline until the player moves it off.
        if (this.state.botInForge) wrap.style.display = 'none';
        const outline = document.createElement('div');
        outline.classList.add('forge-outline');
        outline.innerHTML = forgeEdgesSVG(this.state.forgeEdges, {
            fill: 'rgba(255, 255, 255, 0.03)',
            emptyStroke: 'rgba(255, 255, 255, 0.16)',
            emptyWidth: 3.5, filledWidth: 5
        });
        wrap.appendChild(outline);
        this.outlineEl = outline;
        this.wrapEl = wrap;
        this.overlay.appendChild(wrap);

        this.formulaSlotEls = null;
        this.formulaSlotRects = null;
        this.formulaLayer = null;
        if (this.formulaActive) {
            // The temporary slots live in a layer that spins with
            // the wheel, staying glued to the edges they project from.
            const layer = document.createElement('div');
            layer.classList.add('formula-layer');
            this.overlay.appendChild(layer);
            this.formulaLayer = layer;
            // Each primary edge projects two dotted lines from its
            // corners straight out to the wheel's edge; with the
            // highlighted edge they draw half of a temporary slot
            // hanging over the edge, one slot per hexagon.
            const C = 108; // overlay centre; wheel radius is 84
            const hexPt = ([hx, hy]) => [C + (hx - 50) * 0.8, C + (hy - 50) * 0.8];
            const out = ([x, y], radius) => {
                const d = Math.hypot(x - C, y - C);
                return [C + (x - C) / d * radius, C + (y - C) / d * radius];
            };
            const fmt = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`;
            let svg = '';
            this.formulaSlotEls = {};
            this.formulaSlotRects = {};
            BOT_FORMULA_COLORS.forEach(color => {
                const edge = COLOR_WHEEL.indexOf(color);
                const a = hexPt(FORGE_HEX_POINTS[edge]);
                const b = hexPt(FORGE_HEX_POINTS[(edge + 1) % 6]);
                const fed = this.state.formulaFed.includes(color);
                const hex = COLOR_HEX[color];
                // The slot hexagon sits right up against the
                // highlighted edge: its inner edge coincides with it,
                // so the hexagon is partly on the wheel and partly
                // hanging over the edge. Centre is two apothems out.
                const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
                const slotCentre = out(mid, 69.3);
                const slotPts = FORGE_HEX_POINTS.map(([hx, hy]) =>
                    [slotCentre[0] + (hx - 50) * 0.8, slotCentre[1] + (hy - 50) * 0.8]);
                svg += `<polygon points="${slotPts.map(fmt).join(' ')}" ` +
                    `fill="${hex}" fill-opacity="${fed ? 0.45 : 0.10}" ` +
                    `stroke="${hex}" stroke-width="${fed ? 4 : 2}" ` +
                    `stroke-opacity="${fed ? 1 : 0.55}" stroke-linejoin="round"` +
                    (fed ? ` style="filter: drop-shadow(0 0 4px ${hex})"` : '') + `/>`;
                // Dotted lines from the edge's corners straight out,
                // stopping right at the wheel's edge.
                [a, b].forEach(corner => {
                    const end = out(corner, 84);
                    svg += `<line x1="${corner[0].toFixed(1)}" y1="${corner[1].toFixed(1)}" ` +
                        `x2="${end[0].toFixed(1)}" y2="${end[1].toFixed(1)}" ` +
                        `stroke="${hex}" stroke-width="1.5" stroke-dasharray="3 4" opacity="0.8"/>`;
                });
                // Invisible drop target over the slot hexagon.
                const slot = document.createElement('div');
                slot.classList.add('formula-slot');
                if (fed) slot.classList.add('fed');
                slot.dataset.color = color;
                if (fed) {
                    slot.addEventListener('pointerdown', (e) => {
                        e.stopPropagation();
                        if (this.onFormulaShapeDown) this.onFormulaShapeDown(color, e);
                    });
                }
                slot.style.left = `${slotCentre[0] - 40}px`;
                slot.style.top = `${slotCentre[1] - 40}px`;
                layer.appendChild(slot);
                this.formulaSlotEls[color] = slot;
                this.formulaSlotRects[color] =
                    { x: slotCentre[0] - 40, y: slotCentre[1] - 40 };
            });
            const lines = document.createElement('div');
            lines.classList.add('formula-lines');
            lines.innerHTML = `<svg viewBox="0 0 216 216" aria-hidden="true">${svg}</svg>`;
            layer.appendChild(lines);
        }

        if (this.state.hexSlot) {
            const shapeDiv = createShapeElement(this.state.hexSlot, 'preview-shape');
            shapeDiv.addEventListener('pointerdown', (e) => {
                e.stopPropagation();
                if (this.onShapeDown) this.onShapeDown(e);
            });
            wrap.appendChild(shapeDiv);
            this.shapeDiv = shapeDiv;
            this.shapeInner = shapeDiv.children[0];
        } else {
            this.shapeDiv = null;
            this.shapeInner = null;
        }
        this.applyWheel();
        if (this.onRender) this.onRender();
    }

    wheelCentre() {
        const rect = this.overlay.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, rect };
    }

    angleAt(e) {
        const c = this.wheelCentre();
        return Math.atan2(e.clientY - c.y, e.clientX - c.x);
    }

    // The shape morphs in step with the spin: hexagon outline easing
    // into a circle as the accumulated turn approaches 360 degrees.
    morphClip(progress) {
        const pts = [];
        for (let i = 0; i < 24; i++) {
            const a = (i * 15 - 90) * Math.PI / 180;
            const rel = ((i * 15) % 60) - 30;
            const rHex = 43.3 / Math.cos(rel * Math.PI / 180);
            const r = rHex + (50 - rHex) * progress;
            pts.push(`${(50 + r * Math.cos(a)).toFixed(1)}% ${(50 + r * Math.sin(a)).toFixed(1)}%`);
        }
        return `polygon(${pts.join(', ')})`;
    }

    applyWheel() {
        if (this.wheelEl) {
            this.wheelEl.style.transform = `rotate(${this.wheelAngle}deg)`;
        }
        if (this.wrapEl) {
            // Outline and shape live in one rotating container, so
            // they can never drift out of alignment with each other.
            this.wrapEl.style.transform =
                `translate(-50%, -50%) rotate(${this.wheelAngle}deg)`;
        }
        if (this.formulaLayer) {
            this.formulaLayer.style.transform = `rotate(${this.wheelAngle}deg)`;
        }
        if (this.shapeDiv && this.state.hexSlot) {
            if (this.awaitingConversion && this.shapeInner) {
                // No morph when the output is the same hexagon.
                const progress = this.repeatSpawnerHex ? 0
                    : Math.min(1, Math.abs(this.spinAccum) / 360);
                this.shapeInner.style.clipPath = this.morphClip(progress);
                this.shapeInner.style.borderRadius = `${progress * 50}%`;
                const slot = this.state.hexSlot;
                const alreadySpawner = hasAttr(slot, 'spawner');
                if (!alreadySpawner) {
                    // Colour deepens and the spawner black border grows
                    // in step with the turn, instead of snapping on at
                    // conversion.
                    const hex = COLOR_HEX[slot.color] || '#ffffff';
                    const r = parseInt(hex.slice(1, 3), 16);
                    const g = parseInt(hex.slice(3, 5), 16);
                    const b = parseInt(hex.slice(5, 7), 16);
                    // Start exactly at the plain shape's colour and deepen
                    // to the spawner colour (see .spawner rules in style.css).
                    const alpha = 0.6 + 0.25 * progress;
                    this.shapeInner.style.background =
                        `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
                    this.shapeInner.style.borderColor =
                        `rgba(${r}, ${g}, ${b}, ${(0.5 + 0.3 * progress).toFixed(3)})`;
                    this.shapeInner.style.boxShadow =
                        `inset 0 0 20px rgba(${r}, ${g}, ${b}, ${(0.4 + 0.15 * progress).toFixed(3)})`;
                    const w = (2 * progress).toFixed(2);
                    this.shapeDiv.style.filter =
                        `drop-shadow(${w}px 0 0 black) drop-shadow(-${w}px 0 0 black) ` +
                        `drop-shadow(0 ${w}px 0 black) drop-shadow(0 -${w}px 0 black) ` +
                        `drop-shadow(0 0 ${(2 * progress).toFixed(2)}px rgba(0, 0, 0, ${0.5 * progress}))`;
                }
            }
        }
    }

    onWheelDown(e) {
        if (this.onPickDestination && this.onPickDestination()) {
            e.stopPropagation();
            return;
        }
        if ((!this.state.hexSlot && !this.formulaReady) || this.converting || this.wheelDrag) return;
        e.stopPropagation();
        if (this.overlay.setPointerCapture) {
            try { this.overlay.setPointerCapture(e.pointerId); } catch (err) { /* not critical */ }
        }
        this.freeSpinning = false;
        this.omega = 0;
        this.contactAngle = this.angleAt(e);
        this.wheelDrag = {
            pointerId: e.pointerId,
            lastAngle: this.contactAngle,
            lastTime: e.timeStamp ?? Date.now()
        };
    }

    onWheelMove(e) {
        const drag = this.wheelDrag;
        if (!drag || e.pointerId !== drag.pointerId) return;
        const now = e.timeStamp ?? Date.now();
        const angle = this.angleAt(e);
        let delta = angle - drag.lastAngle;
        while (delta > Math.PI) delta -= 2 * Math.PI;
        while (delta < -Math.PI) delta += 2 * Math.PI;
        const dt = Math.max(1, now - drag.lastTime) / 1000;
        const instantOmega = delta / dt;
        this.omega = this.omega * 0.35 + instantOmega * 0.65;
        drag.lastAngle = angle;
        drag.lastTime = now;
        this.contactAngle = angle;
        this.wheelAngle += delta * 180 / Math.PI;
        this.spinAccum += delta * 180 / Math.PI;
        this.applyWheel();
        this.checkSpin();
    }

    onWheelUp(e) {
        if (!this.wheelDrag || e.pointerId !== this.wheelDrag.pointerId) return;
        this.wheelDrag = null;
        // A fling keeps the wheel spinning under its own momentum;
        // a gentle release just leaves the partial turn where it is.
        if (Math.abs(this.omega) > 2) this.freeSpin();
    }

    freeSpin() {
        if (this.freeSpinning) return;
        this.freeSpinning = true;
        let last = Date.now();
        const step = () => {
            if (!this.freeSpinning) return;
            const now = Date.now();
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            const deltaDeg = this.omega * dt * 180 / Math.PI;
            this.wheelAngle += deltaDeg;
            this.spinAccum += deltaDeg;
            this.contactAngle += this.omega * dt;
            this.omega *= Math.exp(-0.55 * dt);
            this.applyWheel();
            if (this.checkSpin()) { this.freeSpinning = false; return; }
            if (Math.abs(this.omega) < 0.3 || (!this.state.hexSlot && !this.formulaReady)) {
                this.freeSpinning = false;
                return;
            }
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
            else this.freeSpinning = false;
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
        else this.freeSpinning = false;
    }

    // Returns true when the spin resolved (converted and/or ejected).
    checkSpin() {
        if (Math.abs(this.spinAccum) < 360) return false;
        if (!this.state.hexSlot && !this.formulaReady) return false;
        const flung = Math.abs(this.omega) > 3.5;
        this.spinAccum = 0;
        if (this.formulaReady && !this.awaitingConversion) {
            this.forgeBot();
        } else if (this.awaitingConversion) {
            this.convertNow(flung);
        } else if (flung) {
            // Already a spawner circle: a flung full turn just launches it.
            this.eject();
        }
        return true;
    }

    eject(instant = false) {
        const slot = this.state.hexSlot;
        if (!slot || !this.onEject) return;
        const centre = this.wheelCentre();
        // Tangential launch: direction from the contact point and spin
        // direction, speed from the wheel's momentum.
        const speed = Math.min(1500, Math.abs(this.omega) * 125);
        const sign = Math.sign(this.omega) || 1;
        const vx = -Math.sin(this.contactAngle) * speed * sign;
        const vy = Math.cos(this.contactAngle) * speed * sign;
        this.state.hexSlot = null;
        this.spinSlot = null;
        this.onEject(slot, vx, vy, centre.x, centre.y, instant);
        this.render();
    }

    forgeBot() {
        if (!this.formulaReady) return;
        // The three primary edges and the fed hexagons are the price.
        this.state.forgeEdges = this.state.forgeEdges
            .filter(c => !BOT_FORMULA_COLORS.includes(c));
        this.state.formulaFed = [];
        saveState(this.state);
        const centre = this.wheelCentre();
        if (this.onForgeBot) this.onForgeBot(centre.x, centre.y);
        this.render();
    }

    convertNow(flung, instant = false) {
        const slot = this.state.hexSlot;
        if (!slot) return;
        const isUpgrade = hasAttr(slot, 'spawner') &&
            COLOR_WHEEL.includes(slot.color) &&
            !this.state.forgeEdges.includes(slot.color);
        if (isUpgrade) {
            // Absorbed into the forge edge; nothing to eject.
            this.state.forgeEdges.push(slot.color);
            this.state.hexSlot = null;
            this.spinSlot = null;
            saveState(this.state);
            this.render();
            // The absorbed shape leaves the total; nothing else on
            // this path refreshes the counter.
            if (this.onCountChange) this.onCountChange();
            return;
        }
        // Plain (and mixable) hexagons convert down to a spawner
        // circle; a repeat spawner hexagon stays a hexagon.
        if (!this.repeatSpawnerHex) slot.sides = 2;
        if (!slot.attributes) slot.attributes = [];
        if (!hasAttr(slot, 'spawner')) slot.attributes.push('spawner');
        saveState(this.state);
        if (flung) {
            this.eject(instant);
        } else {
            this.spinSlot = slot;
            this.render();
        }
    }

    animateConversion(launch = false) {
        const slot = this.state.hexSlot;
        if ((!slot && !this.formulaReady) || this.converting) return;
        // The corner button is the desktop-friendly path: it spins the
        // wheel one quick turn and converts, leaving the shape seated.
        // A bot delivery spins the same way, then launches the circle.
        this.converting = true;
        this.updatePulse();
        const startAngle = this.wheelAngle;
        const startAccum = this.spinAccum;
        const sign = launch ? (Math.sign(this.omega) || 1) : 1;
        const duration = 450;
        const start = Date.now();
        const step = () => {
            const p = Math.min(1, (Date.now() - start) / duration);
            const eased = 1 - Math.pow(1 - p, 3);
            this.wheelAngle = startAngle + sign * 360 * eased;
            this.spinAccum = startAccum + (360 - Math.abs(startAccum)) * eased *
                (startAccum < 0 ? -1 : sign);
            this.applyWheel();
            if (p < 1) {
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
                else setTimeout(step, 16);
                return;
            }
            this.converting = false;
            this.spinAccum = 0;
            if (this.formulaReady && !slot) this.forgeBot();
            else if (this.state.hexSlot === slot) this.convertNow(launch);
            this.render();
            if (this.closeAfterAutoSpin) {
                // A bot delivery opened the panel just to show the
                // spin; put it back how the player left it.
                this.closeAfterAutoSpin = false;
                this.overlay.classList.add('hidden');
                if (this.onRender) this.onRender();
            }
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
        else setTimeout(step, 16);
    }

    // A bot delivered a hexagon: spin the wheel a full turn on its
    // own and fling the converted shape out in a random direction
    // at a random speed. (A spawner hexagon whose edge is unfilled
    // absorbs into it instead, as with a manual spin; a repeat
    // spawner hexagon launches back out as a hexagon.) Offline
    // ticks resolve instantly so the simulation stays in step.
    autoSpinLaunch(instant = false) {
        if (!this.awaitingConversion || this.converting) return false;
        const sign = Math.random() < 0.5 ? -1 : 1;
        const speed = 500 + Math.random() * 600;
        const launchAngle = Math.random() * 2 * Math.PI;
        if (!instant && this.overlay) {
            // Open to show the spin; if it wasn't open already, it
            // closes again once the forging is done.
            this.closeAfterAutoSpin = this.overlay.classList.contains('hidden');
            this.overlay.classList.remove('hidden');
            this.render();
        }
        this.omega = sign * speed / 125;
        // eject() launches tangentially from the contact point;
        // choose the contact point that gives the random direction.
        this.contactAngle = launchAngle - sign * Math.PI / 2;
        if (instant) {
            this.spinAccum = 0;
            this.convertNow(true, true);
        } else {
            this.animateConversion(true);
        }
        return true;
    }
}


class TrashUI {
    constructor(state, onShapeDown) {
        this.state = state;
        this.onShapeDown = onShapeDown;
        this.btn = document.getElementById('trash-btn');
        this.overlay = document.getElementById('trash-overlay');
        this.deleting = false;

        if (this.btn && this.overlay) {
            this.btn.addEventListener('click', (e) => {
                e.stopPropagation();
                // While picking a bot destination, tapping the
                // trash selects it instead of pressing it.
                if (this.onPickDestination && this.onPickDestination()) return;
                this.onButtonPress();
            });
            this.overlay.addEventListener('pointerdown', (e) => {
                if (this.onPickDestination && this.onPickDestination()) {
                    e.stopPropagation();
                }
            });
        }
        this.render();
    }

    // A shape sitting in the trash hasn't been deleted yet. The
    // trash icon pulses; pressing it opens the panel so the shape
    // can be dragged back out (an accidental drop on the closed
    // icon is rescuable), and pressing it again with the panel
    // open deletes the shape. Otherwise the button toggles.
    get awaitingDeletion() {
        return !this.deleting &&
            (this.state.trashSlot !== null || this.state.trashBot !== null);
    }

    updatePulse() {
        if (this.btn) this.btn.classList.toggle('pulsing', !!this.awaitingDeletion);
    }

    onButtonPress() {
        if (this.awaitingDeletion &&
            this.overlay.classList.contains('hidden')) {
            // First press just opens: rescue before destruction.
            this.render();
            this.overlay.classList.remove('hidden');
        } else if (this.awaitingDeletion) {
            this.animateDeletion();
        } else {
            this.toggle();
        }
    }

    toggle() {
        if (this.overlay.classList.contains('hidden')) {
            this.render();
            this.overlay.classList.remove('hidden');
        } else {
            this.overlay.classList.add('hidden');
        }
    }

    checkDrop(x, y) {
        const panelOpen = this.overlay && !this.overlay.classList.contains('hidden');
        if (panelOpen && isPointInElement(this.overlay, x, y)) return true;
        return isPointInElement(this.btn, x, y);
    }

    render() {
        this.updatePulse();
        if (!this.overlay) return;
        this.overlay.innerHTML = '';

        if (!this.state.trashSlot && !this.state.trashBot) {
            const slot = document.createElement('div');
            slot.classList.add('trash-shadow-slot');
            this.overlay.appendChild(slot);
        } else if (this.state.trashBot) {
            // A bot in the trash, same as a shape: drag it back out
            // to rescue it (program intact), or press again to delete.
            const botDiv = document.createElement('div');
            botDiv.classList.add('preview-shape');
            botDiv.classList.add('trash-bot-preview');
            botDiv.innerHTML = botOutlineSVG();
            if (this.state.trashBot.program) {
                botDiv.appendChild(createShapeElement(
                    this.state.trashBot.program, 'bot-target-icon'));
            }
            botDiv.addEventListener('pointerdown', (e) => {
                e.stopPropagation();
                if (this.onShapeDown) this.onShapeDown(e);
            });
            this.overlay.appendChild(botDiv);
        } else {
            const shapeDiv = createShapeElement(this.state.trashSlot, 'preview-shape');
            shapeDiv.addEventListener('pointerdown', (e) => {
                e.stopPropagation();
                if (this.onShapeDown) this.onShapeDown(e);
            });
            this.overlay.appendChild(shapeDiv);
        }
    }

    animateDeletion() {
        const shapeDiv = this.overlay.querySelector('.preview-shape');
        // Delete what the panel shows: the bot renders first, so a
        // save holding both loses the bot, not the hidden shape.
        const slot = this.state.trashBot || this.state.trashSlot;
        if (!slot || this.deleting) return;
        this.deleting = true;
        this.updatePulse();
        if (shapeDiv) shapeDiv.classList.add('deleting');

        setTimeout(() => {
            this.deleting = false;
            // Only delete if the same shape is still in the trash;
            // it may have been dragged back out mid-animation.
            if (this.state.trashSlot === slot) this.state.trashSlot = null;
            if (this.state.trashBot === slot) this.state.trashBot = null;
            saveState(this.state);
            this.render();
        }, 400);
    }
}

// --- Bot shapes ---
// A tri-coloured triangle outline (the three primary forge edges,
// collapsed together) that fetches shapes matching its program and
// carries them to a destination point. Movement is deterministic in
// spawner ticks regardless of distance: 1 tick to reach a shape,
// 2 ticks to carry it to the destination. That makes the offline
// simulation the same state machine stepped without rendering.
function botOutlineSVG() {
    // Triangle vertices, optically centred: bounding-box centring
    // (12.5/87.5) leaves the centroid low and the triangle reads as
    // sitting too low, so shift up halfway to centroid centring.
    const pts = [[50, 6.25], [93.3, 81.25], [6.7, 81.25]];
    const lines = BOT_FORMULA_COLORS.map((color, i) => {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % 3];
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ` +
            `stroke="${COLOR_HEX[color]}" stroke-width="5" stroke-linecap="round" ` +
            `style="filter: drop-shadow(0 0 4px ${COLOR_HEX[color]})"/>`;
    }).join('');
    return `<svg viewBox="0 0 100 100" aria-hidden="true">` +
        `<polygon points="50,6.25 93.3,81.25 6.7,81.25" ` +
        `fill="rgba(255,255,255,0.05)" stroke="none"/>${lines}</svg>`;
}

function createBotElement(botData) {
    const el = document.createElement('div');
    el.classList.add('bot-shape');
    el.addEventListener('animationend', () => {
        el.classList.remove('spawn-anim');
    });
    el.dataset.botId = botData.id;
    el.innerHTML = botOutlineSVG();
    if (botData.program) {
        const icon = createShapeElement(botData.program, 'bot-target-icon');
        el.appendChild(icon);
    }
    el.style.setProperty('--x', `${botData.x}px`);
    el.style.setProperty('--y', `${botData.y}px`);
    return el;
}

const programAttrKeys = new WeakMap();
function programMatches(program, shapeData) {
    if (program.color !== shapeData.color ||
        program.sides !== shapeData.sides) return false;
    let key = programAttrKeys.get(program);
    if (key === undefined) {
        key = attrKey(program.attributes);
        programAttrKeys.set(program, key);
    }
    return key === (shapeData.attrKey ?? attrKey(shapeData.attributes));
}

// The hungry shape: a tri-coloured 6-pointed star — two bot
// triangles combined, which is what it is. The gauge is a white
// highlight tracing the outline, one equal segment per menu shape.
function hungryStarPoints() {
    const pts = [];
    for (let i = 0; i < 12; i++) {
        const r = i % 2 ? 27 : 47;
        const a = i * Math.PI / 6; // points left/right, rotated 90°
        pts.push([50 + r * Math.cos(a), 50 + r * Math.sin(a)]);
    }
    return pts;
}

function hungryOutlineSVG(progress) {
    const pts = hungryStarPoints();
    const lines = pts.map(([x1, y1], i) => {
        const [x2, y2] = pts[(i + 1) % 12];
        const color = BOT_FORMULA_COLORS[i % 3];
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" ` +
            `x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" ` +
            `stroke="${COLOR_HEX[color]}" stroke-width="5" stroke-linecap="round" ` +
            `style="filter: drop-shadow(0 0 4px ${COLOR_HEX[color]})"/>`;
    }).join('');
    const outline = pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ');
    const gauge = progress > 0
        ? `<polygon points="${outline}" fill="none" stroke="rgba(255,255,255,0.95)" ` +
          `stroke-width="2.5" pathLength="100" ` +
          `stroke-dasharray="${(progress * 100).toFixed(1)} 100" ` +
          `style="filter: drop-shadow(0 0 6px rgba(255,255,255,0.9))"/>`
        : '';
    return `<svg viewBox="0 0 100 100" aria-hidden="true">` +
        `<polygon points="${outline}" fill="rgba(255,255,255,0.05)" stroke="none"/>` +
        `${lines}${gauge}</svg>`;
}

class Game {
    constructor() {
        // Load saved state
        const loaded = StorageService.load();
        this.state = loaded
            ? GameState.fromJSON(loaded)
            : new GameState();

        this.runtimeShapes = new Map(); // id -> Shape
        this.bots = new Map(); // id -> bot runtime {data, el, phase, ...}
        this.botAnimRunning = false;
        this.flyingShapes = new Map(); // shape -> flight state, one shared loop
        this.flightAnimRunning = false;
        this.programmingBot = null; // bot whose radial menu is open (paused)
        this.destinationPick = null;
        this.draggedBot = null; // {botId, program} awaiting a destination tap
        this.hungryEl = null;
        this.draggedShape = null;
        this.dragPointerId = null;
        this.dragOffset = { x: 0, y: 0 };
        this.dragStart = null;   // board position a drag began at, for refused drops
        this.dragSource = null;  // slot/forge a shape was pulled from, for refused drops
        this.pendingExtraction = null; // panel shape pressed but not yet dragged

        this.slots = new SpawnerSlots(this.state, (idx, e) => this.onRngShapeDown(idx, e));

        this.counter = new ShapeCounter(this.state);
        this.forge = new ForgeUI(this.state, (e) => this.onSpawnerShapeDown(e),
            (slot, vx, vy, cx, cy, instant) => this.ejectFromForge(slot, vx, vy, cx, cy, instant),
            () => this.refreshCounter(),
            (cx, cy) => this.forgeBotResult(cx, cy));
        this.forge.onFormulaShapeDown = (color, e) => this.onFormulaShapeDown(color, e);
        this.counter.onBankShapeDown = (color, e) => this.onBankShapeDown(color, e);
        this.forge.onPickDestination = () => this.pickForgeDestination();
        this.slots.onPickDestination = () => this.pickSpawnerDestination();
        this.forge.onRender = () => this.syncForgeBot();
        this.trashUI = new TrashUI(this.state, (e) => this.onTrashShapeDown(e));
        this.trashUI.onPickDestination = () => this.pickTrashDestination();


        // Rehydrate Shapes
        this.rehydrateShapes();
        this.rehydrateBots();
        this.resetHungryFeeders();
        this.renderHungry();
        this.syncForgeBot();
        this.clampIntoView();

        this.refreshCounter();

        // Start Loops
        this.startSpawnLoop();

        // Event Listeners
        CONTAINER.addEventListener('pointerdown', (e) => this.onPointerDown(e));
        window.addEventListener('pointermove', (e) => this.onPointerMove(e));
        window.addEventListener('pointerup', (e) => this.onPointerUp(e));
        window.addEventListener('pointercancel', (e) => this.onPointerCancel(e));
        window.addEventListener('resize', () => this.clampIntoView());

        window.addEventListener('pagehide', flushSaveState);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') flushSaveState();
            if (document.visibilityState === 'visible') {
                this.processOfflineSpawns();
                this.releasePendingBurst();
                this.startSpawnLoop();
            } else {
                clearInterval(this.spawnInterval);
            }
        });

        this.processOfflineSpawns();
        this.holdAllBots();
        this.releasePendingBurst();
    }

    // The shape in the forge counts toward the total (and the cap):
    // putting a hexagon in or taking the circle out shouldn't move
    // the counter. Spawner slots and the trash still don't count.
    totalShapes() {
        return this.state.shapes.length + (this.state.hexSlot ? 1 : 0);
    }

    refreshCounter() {
        this.counter.updateDisplay(this.totalShapes());
    }

    rehydrateShapes() {
        this.state.shapes.forEach(data => {
            const shape = new Shape(data.x, data.y, data.color, data.sides, data.id, data.attributes, data);
            this.runtimeShapes.set(data.id, shape);
        });
    }

    // Pull anything off-screen back into view: after a window
    // resize, and on load/import when a save came from a bigger
    // screen. Shapes, bots and bot destinations keep their
    // relative layout; only what is outside the visible area
    // moves, to the nearest edge.
    clampIntoView() {
        const maxX = Math.max(0, window.innerWidth - SHAPE_SIZE);
        const maxY = Math.max(0, window.innerHeight - SHAPE_SIZE);
        const clamp = (v, max) => Math.min(Math.max(v, 0), max);
        let moved = false;
        this.runtimeShapes.forEach(shape => {
            if (shape === this.draggedShape) return;
            const x = clamp(shape.x, maxX), y = clamp(shape.y, maxY);
            if (x === shape.x && y === shape.y) return;
            shape.setPosition(x, y);
            moved = true;
        });
        this.bots.forEach(bot => {
            // A board destination that fell off-screen (window shrank
            // or rotated) clamps to the nearest edge too, or the bot
            // would carry its next shape straight back out of view.
            // Forge destinations follow the wheel and need nothing.
            // On load/import this never bites: rehydrateBots has
            // already reset off-screen programs to idle, as designed.
            const program = bot.data.program;
            if (program && program.destType !== 'forge' &&
                program.destType !== 'hungry' &&
                program.destType !== 'spawner' &&
                program.destType !== 'trash') {
                const dx = clamp(program.destX - SHAPE_HALF, maxX) + SHAPE_HALF;
                const dy = clamp(program.destY - SHAPE_HALF, maxY) + SHAPE_HALF;
                if (dx !== program.destX || dy !== program.destY) {
                    program.destX = dx;
                    program.destY = dy;
                    // Re-plan next tick so a bot mid-carry heads for
                    // the clamped destination, not the old one.
                    if (bot.phase !== 'idle') bot.interrupted = true;
                    moved = true;
                }
            }
            if (bot.data.id === this.state.botInForge) return;
            const x = clamp(bot.data.x, maxX), y = clamp(bot.data.y, maxY);
            if (x === bot.data.x && y === bot.data.y) return;
            bot.data.x = x; bot.data.y = y;
            bot.fromX = x; bot.fromY = y; bot.toX = x; bot.toY = y;
            this.positionBot(bot);
            moved = true;
        });
        if (this.state.hungry) {
            const h = this.state.hungry;
            const x = clamp(h.x, maxX), y = clamp(h.y, maxY);
            if (x !== h.x || y !== h.y) {
                h.x = x; h.y = y;
                this.positionHungry(true);
                moved = true;
            }
        }
        if (moved) saveState(this.state);
    }

    // Main Loop: one spawner tick rolls a slot and advances every
    // bot one step. Offline progress steps this same tick.
    startSpawnLoop() {
        if (this.spawnInterval) clearInterval(this.spawnInterval);
        this.spawnInterval = setInterval(() => {
            this.tick(false);
            this.state.lastActiveTime = Date.now();
            saveState(this.state);
        }, SPAWN_INTERVAL);
    }

    tick(instant) {
        const h = this.state.hungry;
        if (h && h.cooldown > 0) {
            h.cooldown--;
            if (!h.cooldown) {
                // The next menu is generated only now, after the
                // burst cooldown, so slot changes made while
                // cooling down shape it. An empty menu means
                // "awaiting generation"; a pending offline burst
                // holds generation until it is released.
                if (!h.menu.length && !h.pendingBurst) {
                    h.menu = this.generateMenu();
                    h.index = 0;
                }
                this.renderHungry(); // craving shows again
            }
        } else if (h && !h.menu.length && !h.pendingBurst) {
            // A save with no menu and no cooldown (hand-made, or
            // from a version that cleared it differently) heals
            // itself instead of leaving the hungry shape stuck.
            h.menu = this.generateMenu();
            h.index = 0;
            this.renderHungry();
        }
        this.spawnRoll();
        this.botTick(instant);
        this.hungryTick(instant);
        this.counter.scheduleStatsRefresh();
    }

    spawnRoll() {
        if (this.totalShapes() >= MAX_SHAPES) return;
        const spawnSlot = this.slots.roll();
        if (spawnSlot) {
            // A spawner shape produces copies of itself without the
            // spawner attribute — so a spawner+mixable shape spawns
            // mixable shapes. A stocked non-spawner pops out as-is.
            const attrs = hasAttr(spawnSlot, 'spawner')
                ? spawnSlot.attributes.filter(a => a !== 'spawner')
                : [...spawnSlot.attributes];
            this.spawnShape(undefined, undefined, spawnSlot.color, spawnSlot.sides, attrs);
            // Consume spawn slot if not spawner
            if (!hasAttr(spawnSlot, 'spawner')) {
                this.slots.clearSlot(spawnSlot.index);
            }
        }
    }

    spawnShape(x, y, color, sides = 2, attributes = [], checkMerge = true) {
        if (x === undefined) {
            x = Math.random() * (window.innerWidth - 100);
        }

        if (y === undefined) {
            y = Math.random() * (window.innerHeight - 100);
        }

        if (color === undefined) {
            color = PRIMARY_COLORS[Math.floor(Math.random() * PRIMARY_COLORS.length)];
        }

        const id = Math.random().toString(36).substr(2, 9);
        const shapeData = { id, x, y, color, sides, attributes };

        // Update State
        this.state.shapes.push(shapeData);
        this.state.recordSpawn(shapeData);
        this.state.lastActiveTime = Date.now();

        // Create Runtime Shape
        const shape = new Shape(x, y, color, sides, id, attributes, shapeData);
        this.runtimeShapes.set(id, shape);

        this.refreshCounter();
        if (checkMerge) this.checkMerge(shape);
        return shape;
    }

    // --- Bots ---

    rehydrateBots() {
        this.bots.forEach(bot => bot.el.remove());
        this.bots.clear();
        this.state.bots.forEach(data => {
            // A destination off this screen resets the program; the
            // bot itself stays, idle.
            if (data.program && data.program.destType !== 'forge' &&
                data.program.destType !== 'hungry' &&
                data.program.destType !== 'spawner' &&
                data.program.destType !== 'trash' &&
                (data.program.destX < 0 || data.program.destX > window.innerWidth ||
                 data.program.destY < 0 || data.program.destY > window.innerHeight)) {
                data.program = null;
            }
            const el = createBotElement(data);
            CONTAINER.appendChild(el);
            this.bots.set(data.id, {
                data, el, phase: 'idle', ticksLeft: 0,
                targetId: null, carryingId: null, interrupted: false, holdTicks: 0,
                fromX: data.x, fromY: data.y, toX: data.x, toY: data.y,
                animStart: 0, animDuration: 0
            });
        });
    }

    addBot(x, y, program = null) {
        if (this.state.bots.length + (this.state.trashBot ? 1 : 0) >=
            BOT_LIMIT) return null;
        const data = {
            id: Math.random().toString(36).substr(2, 9),
            x, y, program
        };
        this.state.bots.push(data);
        const el = createBotElement(data);
        el.classList.add('spawn-anim');
        CONTAINER.appendChild(el);
        const bot = {
            data, el, phase: 'idle', ticksLeft: 0,
            targetId: null, carryingId: null, interrupted: false, holdTicks: 0,
            fromX: x, fromY: y, toX: x, toY: y, animStart: 0, animDuration: 0
        };
        this.bots.set(data.id, bot);
        saveState(this.state);
        return bot;
    }

    removeBot(bot) {
        // A carried shape drops where the bot died.
        if (bot.carryingId) {
            const shape = this.runtimeShapes.get(bot.carryingId);
            if (shape) {
                shape.setPosition(bot.data.x, bot.data.y);
                shape.element.style.zIndex = '';
                shape.element.classList.remove('carried-shape');
                shape.element.style.transition = '';
            }
        }
        if (this.state.botInForge === bot.data.id) this.state.botInForge = null;
        bot.el.remove();
        this.bots.delete(bot.data.id);
        this.state.bots = this.state.bots.filter(b => b.id !== bot.data.id);
        if (this.programmingBot === bot) this.closeRadialMenu();
        saveState(this.state);
    }


    // --- The hungry shape ---
    // Forging a bot sometimes goes wrong: between the 3rd and 6th
    // bot, the new bot and an existing one combine into the hungry
    // shape instead. A bot programmed to feed the forge is the one
    // consumed (it's right there); if none is by the 6th bot, one
    // is taken at random. Only ever one hungry shape.
    forgeBotResult(cx, cy) {
        this.state.botsCrafted++;
        if (!this.state.hungry && this.state.botsCrafted >= 3 &&
            this.state.bots.length) {
            let victim = [...this.bots.values()].find(bot =>
                bot.data.program && bot.data.program.destType === 'forge');
            if (!victim && this.state.botsCrafted >= 6) {
                const all = [...this.bots.values()];
                victim = all[Math.floor(Math.random() * all.length)];
            }
            if (victim) {
                this.removeBot(victim);
                this.addHungry(cx - SHAPE_HALF, cy - SHAPE_HALF);
                saveState(this.state);
                return;
            }
        }
        const bot = this.addBot(cx - SHAPE_HALF, cy - SHAPE_HALF);
        if (bot) {
            this.state.botInForge = bot.data.id;
            saveState(this.state);
            this.syncForgeBot();
        }
    }

    addHungry(x, y) {
        if (this.state.hungry) return null;
        this.state.hungry = {
            x, y, angle: Math.random() * Math.PI * 2,
            menu: this.generateMenu(), index: 0, pendingBurst: null, cooldown: 0
        };
        this.renderHungry();
        saveState(this.state);
        return this.state.hungry;
    }

    // Menu budget: ~25 minutes of slot production, in plain-circle
    // equivalents. Scales with the player's stage and can't be
    // abused — weaker slots just mean a cheaper menu.
    menuBudget() {
        let perTick = 0;
        this.state.rngSlots.forEach(slot => {
            if (!slot) return;
            const spawned = {
                color: slot.color, sides: slot.sides,
                attributes: (slot.attributes || []).filter(a => a !== 'spawner')
            };
            perTick += shapeCost(spawned) / 3;
        });
        const perMinute = perTick * (60000 / SPAWN_INTERVAL);
        return Math.max(240, perMinute * HUNGRY_MENU_MINUTES);
    }

    // Cravings the player could actually supply: colour, sides and
    // attributes each experienced, and no single craving over half
    // the budget (which keeps absurd shapes out until production
    // is genuinely there).
    cravingPool(budget) {
        const seen = this.state.seen;
        // Menu colours come from the spawner slots, like the
        // budget: slot only red and the menu is all red. (Empty
        // slots everywhere falls back to experienced colours.)
        // One entry per slot, so colours are weighted by how many
        // slots hold them (two red slots, one blue: ~2:1 red).
        const slotColors = this.state.rngSlots
            .filter(slot => slot).map(slot => slot.color);
        const colors = slotColors.length ? slotColors : seen.colors;
        const attrOptions = [[], ['spawner'], ['mixable'], ['spawner', 'mixable']]
            .filter(attrs => attrs.every(a => seen.attributes.includes(a)));
        const pool = [];
        colors.forEach(color => {
            seen.sides.filter(n => n >= 2 && n <= MAX_SIDES).forEach(sides => {
                attrOptions.forEach(attributes => {
                    const data = { color, sides, attributes: [...attributes] };
                    const cost = shapeCost(data);
                    if (cost <= budget / 2) pool.push({ ...data, cost });
                });
            });
        });
        return pool.length ? pool : [{ color: 'red', sides: 2, attributes: [], cost: 1 }];
    }

    generateMenu() {
        const budget = this.menuBudget();
        const pool = this.cravingPool(budget);
        const length = 4 + Math.floor(Math.random() * 9); // 4..12
        const menu = [];
        let remaining = budget;
        for (let i = 0; i < length; i++) {
            const slotsLeft = length - i;
            const ideal = remaining / slotsLeft;
            let candidates = pool.filter(p =>
                p.cost >= ideal / 3 && p.cost <= Math.min(budget / 2, remaining * 0.95));
            if (!candidates.length) {
                candidates = pool.filter(p => p.cost <= Math.max(remaining, 1));
            }
            if (!candidates.length) candidates = [pool[0]];
            const pick = candidates[Math.floor(Math.random() * candidates.length)];
            menu.push({ color: pick.color, sides: pick.sides, attributes: [...pick.attributes] });
            remaining = Math.max(0, remaining - pick.cost);
        }
        return menu;
    }

    // Reward: what it ate, downgraded one level but multiplied so
    // total value is HUNGRY_RATIO times the menu's.
    buildReward(menu) {
        const reward = [];
        menu.forEach(item => {
            const copies = item.sides <= 2
                ? HUNGRY_RATIO
                : Math.round(HUNGRY_RATIO * (item.sides - 1));
            for (let i = 0; i < copies; i++) {
                reward.push({
                    color: item.color,
                    sides: Math.max(2, item.sides - 1),
                    attributes: [...item.attributes]
                });
            }
        });
        return reward;
    }

    renderHungry() {
        if (this.hungryEl) { this.hungryEl.remove(); this.hungryEl = null; }
        const h = this.state.hungry;
        if (!h) return;
        const el = document.createElement('div');
        el.classList.add('hungry-shape');
        const progress = h.menu.length ? h.index / h.menu.length : 0;
        el.innerHTML = hungryOutlineSVG(progress);
        const craving = h.menu[h.index];
        if (craving && !h.pendingBurst && !h.cooldown) {
            el.appendChild(createShapeElement(craving, 'bot-target-icon'));
        }
        this.hungryEl = el;
        CONTAINER.appendChild(el);
        this.positionHungry(true);
    }

    positionHungry(instant = false) {
        if (!this.hungryEl || !this.state.hungry) return;
        if (instant) this.hungryEl.style.transition = 'none';
        this.hungryEl.style.setProperty('--x', `${this.state.hungry.x}px`);
        this.hungryEl.style.setProperty('--y', `${this.state.hungry.y}px`);
        if (instant) {
            // Restore the wander transition after the jump lands.
            const el = this.hungryEl;
            setTimeout(() => { el.style.transition = ''; }, 50);
        }
    }

    hungryCentre() {
        const h = this.state.hungry;
        return h ? { x: h.x + SHAPE_HALF, y: h.y + SHAPE_HALF } : null;
    }

    // Wanders very slowly; eats a craved shape it happens across.
    hungryTick(instant) {
        const h = this.state.hungry;
        if (!h) return;
        h.angle += (Math.random() - 0.5) * 0.6;
        const step = 6; // px per tick: slow enough to feed by bot
        h.x += Math.cos(h.angle) * step;
        h.y += Math.sin(h.angle) * step;
        const maxX = Math.max(0, window.innerWidth - SHAPE_SIZE);
        const maxY = Math.max(0, window.innerHeight - SHAPE_SIZE);
        if (h.x < 0 || h.x > maxX) {
            h.x = Math.min(Math.max(h.x, 0), maxX);
            h.angle = Math.PI - h.angle;
        }
        if (h.y < 0 || h.y > maxY) {
            h.y = Math.min(Math.max(h.y, 0), maxY);
            h.angle = -h.angle;
        }
        this.positionHungry(instant);
        if (h.pendingBurst || h.cooldown) return;
        const craving = h.menu[h.index];
        if (!craving) return;
        const centre = this.hungryCentre();
        const carriedIds = new Set();
        this.bots.forEach(bot => { if (bot.carryingId) carriedIds.add(bot.carryingId); });
        for (const shape of this.runtimeShapes.values()) {
            if (shape === this.draggedShape) continue;
            if (this.flyingShapes.has(shape)) continue;
            if (carriedIds.has(shape.id)) continue;
            if (!programMatches(craving, shape)) continue;
            const dx = shape.x + SHAPE_HALF - centre.x;
            const dy = shape.y + SHAPE_HALF - centre.y;
            if (dx * dx + dy * dy < SHAPE_SIZE * SHAPE_SIZE) {
                this.eatShape(shape, instant);
                break;
            }
        }
    }

    // A shape dropped within merging distance is eaten if it
    // matches the craving, like a merge.
    tryFeedHungry(shape, instant = false) {
        const h = this.state.hungry;
        if (!h || h.pendingBurst || h.cooldown) return false;
        const craving = h.menu[h.index];
        if (!craving || !programMatches(craving, shape)) return false;
        const centre = this.hungryCentre();
        if (Math.hypot(shape.x + SHAPE_HALF - centre.x,
            shape.y + SHAPE_HALF - centre.y) >= SHAPE_SIZE) return false;
        this.eatShape(shape, instant);
        return true;
    }

    eatShape(shape, instant) {
        const h = this.state.hungry;
        if (!instant) this.suckAnimation(shape);
        this.removeShape(shape);
        h.index++;
        if (this.hungryEl && !instant) {
            this.hungryEl.classList.remove('hungry-pulse');
            void this.hungryEl.offsetWidth;
            this.hungryEl.classList.add('hungry-pulse');
        }
        h.cooldown = HUNGRY_EAT_COOLDOWN;
        if (h.index >= h.menu.length) {
            h.cooldown = HUNGRY_BURST_COOLDOWN;
            this.state.bursts++;
            const reward = this.buildReward(h.menu);
            // No next menu yet: it is generated after the burst
            // cooldown (see tick), from the slots as they stand
            // then.
            h.menu = [];
            h.index = 0;
            if (instant) {
                // A burst earned offline waits for the player.
                h.pendingBurst = reward;
            } else {
                this.burstReward(reward);
            }
        }
        this.resetHungryFeeders();
        this.renderHungry();
        saveState(this.state);
    }

    suckAnimation(shape) {
        const centre = this.hungryCentre();
        if (!centre) return;
        const ghost = createShapeElement(
            slotDataOf(shape), 'hungry-suck');
        ghost.style.left = `${shape.x}px`;
        ghost.style.top = `${shape.y}px`;
        ghost.style.setProperty('--suck-x', `${centre.x - SHAPE_HALF - shape.x}px`);
        ghost.style.setProperty('--suck-y', `${centre.y - SHAPE_HALF - shape.y}px`);
        CONTAINER.appendChild(ghost);
        setTimeout(() => ghost.remove(), 450);
    }

    burstReward(reward) {
        const centre = this.hungryCentre();
        if (!centre) return;
        reward.forEach(item => {
            const shape = this.spawnShape(centre.x - SHAPE_HALF,
                centre.y - SHAPE_HALF, item.color, item.sides,
                [...item.attributes], false);
            const angle = Math.random() * Math.PI * 2;
            const speed = 600 + Math.random() * 1200;
            this.flyShape(shape, Math.cos(angle) * speed,
                Math.sin(angle) * speed, false);
        });
        saveState(this.state);
    }

    releasePendingBurst() {
        const h = this.state.hungry;
        if (!h || !h.pendingBurst) return;
        const reward = h.pendingBurst;
        h.pendingBurst = null;
        this.burstReward(reward);
        if (!h.cooldown && !h.menu.length) {
            h.menu = this.generateMenu();
            h.index = 0;
        }
        this.renderHungry();
        saveState(this.state);
    }

    // Tapping the hungry shape while picking a destination makes
    // it the destination, like the forge.
    pickHungryDestination() {
        if (!this.destinationPick || !this.state.hungry) return false;
        const { botId, program } = this.destinationPick;
        this.destinationPick = null;
        this.hideDestMarker();
        this.clearDropHighlights();
        const bot = this.bots.get(botId);
        if (bot) {
            const centre = this.hungryCentre();
            program.destType = 'hungry';
            program.destX = centre.x;
            program.destY = centre.y;
            this.setBotProgram(bot, program);
            this.planBot(bot, false);
        }
        return true;
    }

    // A hungry shape in cooldown shakes off its feeders: any bot
    // programmed to deliver to it resets.
    resetHungryFeeders() {
        if (!this.state.hungry || !this.state.hungry.cooldown) return;
        this.bots.forEach(bot => {
            if (bot.data.program && bot.data.program.destType === 'hungry') {
                this.clearBotProgram(bot);
            }
        });
    }

    setBotProgram(bot, program) {
        if (program && program.destType === 'hungry' &&
            this.state.hungry && this.state.hungry.cooldown) {
            program = null; // can't program a feeder mid-cooldown
        }
        bot.data.program = program;
        bot.phase = 'idle';
        if (program) this.holdBot(bot);
        bot.targetId = null;
        bot.el.innerHTML = botOutlineSVG();
        if (program) bot.el.appendChild(createShapeElement(program, 'bot-target-icon'));
        saveState(this.state);
    }

    // Pause a bot's action for one tick, proceeding at the next.
    // Used after the bot is moved or programmed, and on page load:
    // without it, a stale animation clock makes the
    // bot jump or fly to its destination instantly. Delaying the
    // engine by one tick in those moments is the cheaper fix.
    holdBot(bot) {
        bot.holdTicks = 1;
        bot.el.style.setProperty('--bot-rotate', '0deg');
    }

    holdAllBots() {
        this.bots.forEach(bot => this.holdBot(bot));
    }

    // Drop whatever a bot is carrying, right where it stands,
    // feeding/merging like any other drop.
    dropCarriedShape(bot) {
        if (!bot.carryingId) return;
        const shape = this.runtimeShapes.get(bot.carryingId);
        bot.carryingId = null;
        if (shape) {
            shape.setPosition(bot.data.x, bot.data.y);
            shape.element.style.zIndex = '';
            shape.element.classList.remove('carried-shape');
            shape.element.style.transition = '';
            if (!this.tryFeedHungry(shape, false)) {
                this.checkMerge(shape);
            }
        }
        saveState(this.state);
    }

    // Stop a bot: clear its program and drop anything it is carrying
    // where it stands, merging like any other drop.
    clearBotProgram(bot) {
        this.dropCarriedShape(bot);
        bot.interrupted = false;
        // A bot stopped mid-move keeps its travel tilt otherwise:
        // nothing clears it until its next arrival, which a stopped
        // bot never makes.
        bot.el.style.setProperty('--bot-rotate', '0deg');
        this.setBotProgram(bot, null);
    }

    botCentre(bot) {
        return { x: bot.data.x + SHAPE_HALF, y: bot.data.y + SHAPE_HALF };
    }

    // A program's destination point. The forge is a place, not a
    // point: its centre is wherever the wheel sits on this screen,
    // so it survives resizes and device changes.
    botDestination(program) {
        if (program.destType === 'hungry' && this.state.hungry) {
            return {
                x: this.state.hungry.x + SHAPE_HALF,
                y: this.state.hungry.y + SHAPE_HALF
            };
        }
        if (program.destType === 'forge' && this.forge.overlay) {
            const centre = this.forge.wheelCentre();
            return { x: centre.x, y: centre.y };
        }
        if (program.destType === 'spawner' && this.slots.btn) {
            // The bot sits under the spawner (below the panel when
            // it is open) and waits there for a free slot.
            const btn = this.slots.btn.getBoundingClientRect();
            const panelOpen = this.slots.overlay &&
                !this.slots.overlay.classList.contains('hidden');
            const under = panelOpen
                ? this.slots.overlay.getBoundingClientRect().bottom
                : btn.bottom;
            return { x: btn.left + btn.width / 2, y: under + 50 };
        }
        if (program.destType === 'trash' && this.trashUI.btn) {
            // The bot waits right above the trash (above the panel
            // when it is open) until the trash is empty.
            const btn = this.trashUI.btn.getBoundingClientRect();
            const panelOpen = this.trashUI.overlay &&
                !this.trashUI.overlay.classList.contains('hidden');
            const above = panelOpen
                ? this.trashUI.overlay.getBoundingClientRect().top
                : btn.top;
            return { x: btn.left + btn.width / 2, y: above - 50 };
        }
        return { x: program.destX, y: program.destY };
    }

    // Shapes a bot may take: matching board shapes not being dragged
    // or handled by another bot, plus the forge shape. Not trash or
    // spawner slots, and never another bot.
    botCandidates(bot) {
        const program = bot.data.program;
        const busy = new Set();
        this.bots.forEach(other => {
            if (other === bot) return;
            if (other.targetId) busy.add(other.targetId);
            if (other.carryingId) busy.add(other.carryingId);
        });
        const dest = this.botDestination(program);
        // A hexagon near the forge still needs delivering into it;
        // anything else already at the destination is left alone.
        const atDest = (x, y) => {
            if (program.destType === 'forge' && program.sides === 6) return false;
            if (program.destType === 'spawner') return false;
            if (program.destType === 'trash') return false;
            const dx = x + SHAPE_HALF - dest.x;
            const dy = y + SHAPE_HALF - dest.y;
            return dx * dx + dy * dy < SHAPE_SIZE * SHAPE_SIZE;
        };
        // Only the nearest candidate is ever used, so track it
        // directly instead of collecting and sorting every match —
        // at burst counts most of the board can match.
        const c = this.botCentre(bot);
        let best = null;
        let bestDist = Infinity;
        const consider = (id, x, y) => {
            const dx = x - c.x;
            const dy = y - c.y;
            const dist = dx * dx + dy * dy;
            if (dist < bestDist) {
                bestDist = dist;
                best = { id, x, y };
            }
        };
        // Runtime positions, not saved ones: a shape launched from
        // the forge keeps its launch point in the save until it
        // settles, so saved positions can point at the wheel while
        // the shape itself is across the board. Flying shapes are
        // skipped entirely; they become candidates once they land.
        this.runtimeShapes.forEach(shape => {
            if (!programMatches(program, shape)) return;
            if (busy.has(shape.id)) return;
            if (this.draggedShape === shape) return;
            if (this.flyingShapes.has(shape)) return;
            if (atDest(shape.x, shape.y)) return;
            consider(shape.id, shape.x, shape.y);
        });
        if (program.destType !== 'forge' && this.state.hexSlot &&
            programMatches(program, this.state.hexSlot) && !busy.has('forge')) {
            const centre = this.forge.wheelCentre();
            const fx = centre.x - SHAPE_HALF;
            const fy = centre.y - SHAPE_HALF;
            if (!atDest(fx, fy)) consider('forge', fx, fy);
        }
        return best ? [best] : [];
    }

    startBotMove(bot, toX, toY, ticks, phase, instant) {
        bot.phase = phase;
        bot.ticksLeft = ticks;
        bot.fromX = bot.data.x;
        bot.fromY = bot.data.y;
        bot.toX = toX;
        bot.toY = toY;
        bot.animStart = Date.now();
        bot.animDuration = ticks * SPAWN_INTERVAL;
        if (instant) {
            bot.data.x = toX;
            bot.data.y = toY;
            this.positionBot(bot);
        } else {
            this.animateBots();
        }
    }

    positionBot(bot) {
        bot.el.style.setProperty('--x', `${bot.data.x}px`);
        bot.el.style.setProperty('--y', `${bot.data.y}px`);
        if (bot.carryingId) {
            const shape = this.runtimeShapes.get(bot.carryingId);
            if (shape) shape.setPosition(bot.data.x, bot.data.y);
        }
    }

    animateBots() {
        if (this.botAnimRunning || typeof requestAnimationFrame !== 'function') return;
        this.botAnimRunning = true;
        const step = () => {
            let moving = false;
            const now = Date.now();
            this.bots.forEach(bot => {
                if (bot.phase === 'idle' || bot.holdTicks > 0 ||
                    this.programmingBot === bot ||
                    this.draggedBot === bot ||
                    (this.botPress && this.botPress.bot === bot)) return;
                moving = true;
                const p = Math.min(1, (now - bot.animStart) / bot.animDuration);
                // Ease in/out so tick-boundary starts and stops are soft.
                const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
                bot.data.x = bot.fromX + (bot.toX - bot.fromX) * eased;
                bot.data.y = bot.fromY + (bot.toY - bot.fromY) * eased;
                const dx = bot.toX - bot.fromX;
                const dy = bot.toY - bot.fromY;
                if (Math.hypot(dx, dy) > 1) {
                    const tilt = Math.max(-18, Math.min(18, dx * 0.05));
                    bot.el.style.setProperty('--bot-rotate', `${tilt}deg`);
                }
                this.positionBot(bot);
            });
            if (moving) requestAnimationFrame(step);
            else this.botAnimRunning = false;
        };
        requestAnimationFrame(step);
    }

    // Plan the bot's next action from scratch. Called whenever it has
    // no task, so deliveries, interruptions and reprogramming all
    // funnel through here.
    planBot(bot, instant) {
        if (bot.holdTicks > 0 && !instant) return;
        if (bot.data.program) this.leaveForge(bot);
        bot.phase = 'idle';
        bot.targetId = null;
        const program = bot.data.program;
        if (!program || this.programmingBot === bot) return;
        if (bot.carryingId) {
            // Already holding a shape (dragged mid-carry, or
            // reprogrammed): finish the delivery first.
            const dest = this.botDestination(program);
            this.startBotMove(bot, dest.x - SHAPE_HALF, dest.y - SHAPE_HALF,
                2, 'carry', instant);
            return;
        }
        const candidates = this.botCandidates(bot);
        if (candidates.length) {
            const target = candidates[0];
            bot.targetId = target.id;
            this.startBotMove(bot, target.x, target.y, 1, 'fetch', instant);
        } else {
            // Nothing to fetch: head home to the destination and wait.
            // A forge bot waits beside the wheel, not in its centre;
            // a hungry feeder waits close beside the hungry shape,
            // following its wander (centres 90px apart, edges ~10px).
            const dest = this.botDestination(program);
            const homeX = program.destType === 'forge' ? dest.x + 150
                : program.destType === 'hungry' ? dest.x + 90
                : dest.x;
            const dx = Math.min(Math.max(homeX - SHAPE_HALF, 0),
                window.innerWidth - SHAPE_SIZE);
            const dy = Math.min(Math.max(dest.y - SHAPE_HALF, 0),
                window.innerHeight - SHAPE_SIZE);
            if (Math.hypot(bot.data.x - dx, bot.data.y - dy) > 1) {
                this.startBotMove(bot, dx, dy, 1, 'return', instant);
            }
        }
    }

    botTick(instant) {
        this.bots.forEach(bot => {
            if (this.programmingBot === bot || this.draggedBot === bot ||
                (this.botPress && this.botPress.bot === bot)) return;
            if (this.state.botInForge === bot.data.id && !bot.data.program) return;
            if (bot.holdTicks > 0 && !instant) {
                bot.holdTicks--;
                if (bot.holdTicks > 0) return;
                // Proceed at this tick with a fresh animation clock:
                // re-plan if idle, otherwise restart the current
                // move from where the bot actually is.
                if (bot.phase === 'idle') this.planBot(bot, instant);
                else this.startBotMove(bot, bot.toX, bot.toY,
                    Math.max(1, bot.ticksLeft), bot.phase, instant);
                return;
            }
            if (bot.interrupted) {
                // Player grabbed its target or the bot itself: stop
                // where it is and re-plan.
                bot.interrupted = false;
                if (bot.carryingId) {
                    // Keep carrying; just re-plan the delivery.
                    const program = bot.data.program;
                    if (program) {
                        const dest = this.botDestination(program);
                        this.startBotMove(bot, dest.x - SHAPE_HALF,
                            dest.y - SHAPE_HALF, 2, 'carry', instant);
                        return;
                    }
                }
                this.planBot(bot, instant);
                return;
            }
            if (bot.phase === 'idle') {
                this.planBot(bot, instant);
                return;
            }
            bot.ticksLeft--;
            if (bot.ticksLeft > 0) return;
            // Arrived.
            bot.data.x = bot.toX;
            bot.data.y = bot.toY;
            this.positionBot(bot);
            bot.el.style.setProperty('--bot-rotate', '0deg');
            if (bot.phase === 'fetch') this.botPickup(bot, instant);
            else if (bot.phase === 'carry' || bot.phase === 'wait') this.botDrop(bot, instant);
            else this.planBot(bot, instant); // return: wait/plan at home
        });
    }

    botPickup(bot, instant) {
        const program = bot.data.program;
        let shape = null;
        if (bot.targetId === 'forge') {
            const slot = this.state.hexSlot;
            if (slot && programMatches(program, slot)) {
                this.state.hexSlot = null;
                this.forge.render();
                shape = this.spawnShape(bot.data.x, bot.data.y, slot.color,
                    slot.sides, [...(slot.attributes || [])], false);
                this.refreshCounter();
            }
        } else {
            shape = this.runtimeShapes.get(bot.targetId);
            if (shape && this.draggedShape === shape) shape = null;
            if (shape && !programMatches(program, shape)) shape = null;
            // The shape moved while the bot was fetching it (launched,
            // merged, nudged): don't teleport it into the bot's grip
            // from across the board — re-plan instead.
            if (shape && Math.hypot(shape.x - bot.data.x, shape.y - bot.data.y) > SHAPE_SIZE) {
                shape = null;
            }
        }
        bot.targetId = null;
        if (!shape) {
            this.planBot(bot, instant);
            return;
        }
        bot.carryingId = shape.id;
        shape.element.style.zIndex = '2500';
        // A carried shape sits on top of its bot; it must not block
        // taps meant for the bot underneath.
        shape.element.classList.add('carried-shape');
        shape.element.style.transition = 'none';
        this.positionBot(bot);
        const dest = this.botDestination(program);
        this.startBotMove(bot, dest.x - SHAPE_HALF,
            dest.y - SHAPE_HALF, 2, 'carry', instant);
    }

    botDrop(bot, instant) {
        const shape = this.runtimeShapes.get(bot.carryingId);
        const program = bot.data.program;
        if (shape && program && program.destType === 'forge' && shape.sides === 6) {
            if (this.state.hexSlot || this.state.botInForge || this.forge.converting) {
                // Forge busy: hold the hexagon and retry next tick
                // rather than dropping it where it would be stranded.
                this.startBotMove(bot, bot.data.x, bot.data.y, 1, 'wait', instant);
                return;
            }
            bot.carryingId = null;
            shape.element.style.zIndex = '';
                shape.element.classList.remove('carried-shape');
            shape.element.style.transition = '';
            this.state.hexSlot = slotDataOf(shape);
            this.removeShape(shape);
            this.forge.render();
            this.refreshCounter();
            saveState(this.state);
            this.forge.autoSpinLaunch(instant);
            this.planBot(bot, instant);
            return;
        }
        if (shape && program && program.destType === 'trash') {
            if (this.state.trashSlot || this.state.trashBot) {
                // Trash full: wait right above it holding the shape,
                // retrying each tick until it is empty.
                this.startBotMove(bot, bot.data.x, bot.data.y, 1,
                    'wait', instant);
                return;
            }
            // Into the trash, not deleted: the player still opens
            // the trash and presses the pulsing icon to delete it.
            bot.carryingId = null;
            this.state.trashSlot = slotDataOf(shape);
            this.removeShape(shape);
            this.trashUI.render();
            this.refreshCounter();
            saveState(this.state);
            this.planBot(bot, instant);
            return;
        }
        if (shape && program && program.destType === 'spawner') {
            const empty = this.state.rngSlots.indexOf(null);
            if (empty === -1) {
                // Spawner full: sit under it holding the shape and
                // retry each tick until a slot frees up.
                this.startBotMove(bot, bot.data.x, bot.data.y, 1,
                    'wait', instant);
                return;
            }
            bot.carryingId = null;
            this.state.rngSlots[empty] = slotDataOf(shape);
            this.removeShape(shape);
            this.slots.render();
            this.refreshCounter();
            saveState(this.state);
            this.planBot(bot, instant);
            return;
        }
        bot.carryingId = null;
        if (shape) {
            shape.element.style.zIndex = '';
                shape.element.classList.remove('carried-shape');
            shape.element.style.transition = '';
            shape.setPosition(bot.data.x, bot.data.y);
            // Dropped within merging distance of the hungry shape:
            // eaten if it matches the craving. A wrong shape just
            // piles up where the hungry shape was — an improperly
            // programmed bot makes a moving mess.
            if (!this.tryFeedHungry(shape, instant)) {
                // Merging happens on drop, like a player's drop.
                this.checkMerge(shape);
            }
        }
        saveState(this.state);
        this.planBot(bot, instant);
    }

    // Keep a freshly forged bot centred in the wheel (hidden while
    // the panel is closed, like the hex slot it replaces).
    syncForgeBot() {
        if (!this.state.botInForge) return;
        const bot = this.bots.get(this.state.botInForge);
        if (!bot) { this.state.botInForge = null; return; }
        const open = this.forge.overlay &&
            !this.forge.overlay.classList.contains('hidden');
        bot.el.style.display = open ? '' : 'none';
        if (open) {
            const centre = this.forge.wheelCentre();
            bot.data.x = centre.x - SHAPE_HALF;
            bot.data.y = centre.y - SHAPE_HALF;
            this.positionBot(bot);
            bot.el.style.zIndex = '2600';
        }
    }

    leaveForge(bot) {
        if (this.state.botInForge !== bot.data.id) return;
        this.state.botInForge = null;
        bot.el.style.display = '';
        bot.el.style.zIndex = '';
        saveState(this.state);
        this.forge.render();
    }

    // The centre slot rejects bots: a bot dropped on the forge
    // settles just outside the wheel instead of going in.
    settleBotOutsideForge(bot) {
        this.settleBotOutside(bot, this.forge, 140);
    }

    settleBotOutside(bot, ui, clear = 110) {
        const panelOpen = ui.overlay &&
            !ui.overlay.classList.contains('hidden');
        const rect = (panelOpen ? ui.overlay : ui.btn)
            .getBoundingClientRect();
        const centre = { x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2 };
        let dx = (bot.data.x + SHAPE_HALF) - centre.x;
        let dy = (bot.data.y + SHAPE_HALF) - centre.y;
        if (Math.hypot(dx, dy) < 1) { dx = 0; dy = -1; }
        const d = Math.hypot(dx, dy);
        bot.data.x = Math.min(Math.max(centre.x + dx / d * clear - SHAPE_HALF, 0),
            window.innerWidth - SHAPE_SIZE);
        bot.data.y = Math.min(Math.max(centre.y + dy / d * clear - SHAPE_HALF, 0),
            window.innerHeight - SHAPE_SIZE);
        this.positionBot(bot);
        saveState(this.state);
    }

    // --- Bot programming (radial menu) ---

    openRadialMenu(bot) {
        this.closeRadialMenu();
        this.holdBot(bot);
        this.programmingBot = bot;
        // Paused in place while programming; dismissing the menu
        // without reprogramming resumes the current action.
        if (!bot.pausedAt) bot.pausedAt = Date.now();
        // Paused for programming: sit upright, not frozen mid-tilt.
        bot.el.style.setProperty('--bot-rotate', '0deg');
        const current = bot.data.program;
        this.radialSelection = current
            ? { color: current.color, sides: current.sides, attributes: [...current.attributes] }
            : { color: 'red', sides: 2, attributes: [] };
        const menu = document.createElement('div');
        menu.classList.add('radial-menu');
        menu.addEventListener('pointerdown', (e) => e.stopPropagation());
        menu.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.radialMenuEl = menu;
        CONTAINER.appendChild(menu);
        this.renderRadialMenu();
    }

    closeRadialMenu() {
        if (this.radialMenuEl) this.radialMenuEl.remove();
        this.radialMenuEl = null;
        const bot = this.programmingBot;
        this.programmingBot = null;
        this.radialSelection = null;
        if (bot && bot.pausedAt) {
            // Resume where it left off: shift the animation clock
            // by the paused duration so it doesn't jump, and let
            // the next tick continue its action.
            bot.animStart += Date.now() - bot.pausedAt;
            bot.pausedAt = null;
            this.animateBots();
        }
    }

    renderRadialMenu() {
        const bot = this.programmingBot;
        const menu = this.radialMenuEl;
        if (!bot || !menu) return;
        const sel = this.radialSelection;
        const seen = this.state.seen;
        menu.innerHTML = '';
        // Keep every segment reachable: the menu is 368px across, so
        // on a narrow phone it scales down to fit, and its centre
        // clamps away from the edges when the bot sits near one
        // (a forge bot waiting beside the wheel, say). The bot itself
        // doesn't move; only the menu shifts toward screen centre.
        const MENU_R = 184, MENU_MARGIN = 8;
        const scale = Math.min(1,
            (window.innerWidth - 2 * MENU_MARGIN) / (2 * MENU_R),
            (window.innerHeight - 2 * MENU_MARGIN) / (2 * MENU_R));
        const clampCentre = (v, size) => Math.min(
            Math.max(v, MENU_R * scale + MENU_MARGIN),
            size - MENU_R * scale - MENU_MARGIN);
        const cx = clampCentre(bot.data.x + SHAPE_HALF, window.innerWidth);
        const cy = clampCentre(bot.data.y + SHAPE_HALF, window.innerHeight);
        menu.style.left = `${cx}px`;
        menu.style.top = `${cy}px`;
        menu.style.transform = scale < 1 ? `scale(${scale.toFixed(3)})` : '';

        // The rings themselves: trapezoidal (annular-sector) segments,
        // one per option, drawn as SVG behind the icons. The option
        // buttons stay as invisible click targets over their segment.
        const segLayer = document.createElement('div');
        segLayer.classList.add('radial-segments');
        const svgEl = (tag) => document.createElementNS
            ? document.createElementNS('http://www.w3.org/2000/svg', tag)
            : document.createElement(tag);
        const segSvg = svgEl('svg');
        segSvg.setAttribute('viewBox', '-184 -184 368 368');
        segLayer.appendChild(segSvg);
        menu.appendChild(segLayer);
        const polar = (r, a) => `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`;
        const segmentPath = (ring, index, count) => {
            // Contiguous bands, no gaps: segments share edges and the
            // stroke delineates them.
            const [rIn, rOut] = [[40, 88], [88, 136], [136, 184]][ring];
            const mid = (index / count) * 2 * Math.PI - Math.PI / 2;
            const half = Math.PI / count;
            const a0 = mid - half, a1 = mid + half;
            return `M${polar(rIn, a0)} L${polar(rOut, a0)} ` +
                `A${rOut},${rOut} 0 0 1 ${polar(rOut, a1)} ` +
                `L${polar(rIn, a1)} A${rIn},${rIn} 0 0 0 ${polar(rIn, a0)} Z`;
        };

        const addOption = (ring, index, count, build, selected, enabled, onPick) => {
            const angle = (index / count) * 2 * Math.PI - Math.PI / 2;
            const radius = [64, 112, 160][ring];
            // The whole segment is the click target.
            const seg = svgEl('path');
            seg.setAttribute('class', 'radial-segment' +
                (selected ? ' selected' : '') + (enabled ? '' : ' undiscovered'));
            seg.setAttribute('d', segmentPath(ring, index, count));
            if (enabled) {
                seg.addEventListener('click', (e) => {
                    e.stopPropagation();
                    onPick();
                    this.renderRadialMenu();
                });
            }
            segSvg.appendChild(seg);
            const btn = document.createElement('button');
            btn.classList.add('radial-option');
            if (selected) btn.classList.add('selected');
            if (!enabled) btn.classList.add('undiscovered');
            btn.style.left = `${Math.cos(angle) * radius}px`;
            btn.style.top = `${Math.sin(angle) * radius}px`;
            if (enabled) build(btn); // undiscovered: empty segment, no icon
            if (enabled) {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    onPick();
                    this.renderRadialMenu();
                });
            }
            menu.appendChild(btn);
        };

        // Outer ring: number of sides (2..9) — most options, most room.
        // No 10: merging past 9 wraps to a mixable circle, so a
        // 10-sided shape never exists to fetch. Gaps for unseen.
        for (let sides = 2; sides <= MAX_SIDES; sides++) {
            addOption(2, sides - 2, MAX_SIDES - 1, (btn) => {
                btn.appendChild(createShapeElement(
                    { color: sel.color, sides, attributes: [] }, 'radial-icon'));
            }, sel.sides === sides, seen.sides.includes(sides),
            () => { sel.sides = sides; });
        }
        // Middle ring: colour, in wheel order.
        COLOR_WHEEL.forEach((color, i) => {
            addOption(1, i, COLOR_WHEEL.length, (btn) => {
                btn.appendChild(createShapeElement(
                    { color, sides: sel.sides, attributes: [] }, 'radial-icon'));
            }, sel.color === color, seen.colors.includes(color),
            () => { sel.color = color; });
        });
        // Inner ring: attributes — plain, spawner, mixable (fewest
        // options). An undiscovered attribute leaves a gap that
        // hints it exists.
        const attrOptions = [[], ['spawner'], ['mixable']];
        attrOptions.forEach((attrs, i) => {
            const enabled = attrs.every(a => seen.attributes.includes(a));
            addOption(0, i, attrOptions.length, (btn) => {
                btn.appendChild(createShapeElement(
                    { color: sel.color, sides: sel.sides, attributes: attrs },
                    'radial-icon'));
            }, JSON.stringify(sel.attributes) === JSON.stringify(attrs), enabled,
            () => { sel.attributes = [...attrs]; });
        });

        // Centre: the selected shape. Tapping it moves on to picking
        // the destination point.
        const centre = document.createElement('button');
        centre.classList.add('radial-centre');
        centre.appendChild(createShapeElement(sel, 'radial-centre-icon'));
        centre.addEventListener('click', (e) => {
            e.stopPropagation();
            const program = { ...sel, attributes: [...sel.attributes] };
            const botId = bot.data.id;
            this.closeRadialMenu();
            this.destinationPick = { botId, program };
            this.showDestMarker(bot.data.x + SHAPE_HALF, bot.data.y + SHAPE_HALF);
        });
        menu.appendChild(centre);

        // Pause button just outside the top-right of the menu: stops
        // the bot by clearing its program. Only shown when there is
        // a program to clear. The menu stays open so a fresh program
        // can be set straight away.
        if (bot.data.program) {
            const pause = document.createElement('button');
            pause.classList.add('radial-pause');
            pause.setAttribute('aria-label', 'Stop bot');
            pause.title = 'Stop bot';
            pause.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20">' +
                '<rect x="6" y="5" width="4" height="14" rx="1" fill="rgba(255,255,255,0.9)"/>' +
                '<rect x="14" y="5" width="4" height="14" rx="1" fill="rgba(255,255,255,0.9)"/>' +
                '</svg>';
            pause.addEventListener('click', (e) => {
                e.stopPropagation();
                this.clearBotProgram(bot);
                this.renderRadialMenu();
            });
            menu.appendChild(pause);
        }
    }

    // Tapping the forge (wheel or corner button) while picking a
    // destination makes the forge itself the destination.
    pickForgeDestination() {
        if (!this.destinationPick) return false;
        const { botId, program } = this.destinationPick;
        this.destinationPick = null;
        this.hideDestMarker();
        this.clearDropHighlights();
        const bot = this.bots.get(botId);
        if (bot) {
            const centre = this.forge.wheelCentre();
            program.destType = 'forge';
            program.destX = centre.x;
            program.destY = centre.y;
            this.setBotProgram(bot, program);
            this.planBot(bot, false);
        }
        return true;
    }

    // Tapping the spawner (button or panel) while picking a
    // destination makes the spawner itself the destination: the
    // bot deposits into the first empty slot, or sits under the
    // spawner holding its shape until a slot frees up.
    pickSpawnerDestination() {
        if (!this.destinationPick) return false;
        const { botId, program } = this.destinationPick;
        this.destinationPick = null;
        this.hideDestMarker();
        this.clearDropHighlights();
        const bot = this.bots.get(botId);
        if (bot) {
            const dest = this.botDestination(
                { ...program, destType: 'spawner' });
            program.destType = 'spawner';
            program.destX = dest.x;
            program.destY = dest.y;
            this.setBotProgram(bot, program);
            this.planBot(bot, false);
        }
        return true;
    }

    // Tapping the trash (icon or panel) while picking a
    // destination makes the trash itself the destination: the bot
    // puts shapes in the trash (not deleted — the player still
    // opens it and presses the pulsing icon), or waits right
    // above it holding its shape until the trash is empty.
    pickTrashDestination() {
        if (!this.destinationPick) return false;
        const { botId, program } = this.destinationPick;
        this.destinationPick = null;
        this.hideDestMarker();
        this.clearDropHighlights();
        const bot = this.bots.get(botId);
        if (bot) {
            const dest = this.botDestination(
                { ...program, destType: 'trash' });
            program.destType = 'trash';
            program.destX = dest.x;
            program.destY = dest.y;
            this.setBotProgram(bot, program);
            this.planBot(bot, false);
        }
        return true;
    }

    showDestMarker(x, y) {
        this.hideDestMarker();
        const marker = document.createElement('div');
        marker.classList.add('bot-dest-marker');
        marker.style.left = `${x}px`;
        marker.style.top = `${y}px`;
        CONTAINER.appendChild(marker);
        this.destMarkerEl = marker;
    }

    hideDestMarker() {
        if (this.destMarkerEl) this.destMarkerEl.remove();
        this.destMarkerEl = null;
    }

    highlightDestination(bot) {
        if (!bot.data.program) return;
        const dest = this.botDestination(bot.data.program);
        this.showDestMarker(dest.x, dest.y);
        clearTimeout(this.destMarkerTimer);
        this.destMarkerTimer = setTimeout(() => {
            if (!this.destinationPick) this.hideDestMarker();
        }, 2000);
    }

    // Offline progress steps the same tick the live game runs —
    // spawn roll plus bot state machines — capped at 1 hour.
    // Bots keep working through the cap even at the shape limit,
    // since their merges are what frees space.
    processOfflineSpawns() {
        const lastActive = this.state.lastActiveTime;
        if (!lastActive) return;
        const now = Date.now();
        const ticks = Math.min(
            Math.floor((now - lastActive) / SPAWN_INTERVAL), OFFLINE_TICK_LIMIT);
        if (ticks <= 2) return; // Skip if too little time passed
        for (let i = 0; i < ticks; i++) this.tick(true);
        this.state.lastActiveTime = now;
        saveState(this.state);
    }

    // Pressing a shape in a panel only starts an extraction once the pointer
    // actually drags, so a tap doesn't pull the shape out by accident.
    onRngShapeDown(slotIndex, e) {
        this.recoverStaleDrag(e);
        if (this.draggedShape || this.pendingExtraction) return;
        if (!this.state.rngSlots[slotIndex]) return;
        this.pendingExtraction = {
            type: 'rng', index: slotIndex,
            startX: e.clientX, startY: e.clientY, pointerId: e.pointerId
        };
    }

    // A flung forge wheel launches the converted shape onto the board.
    ejectFromForge(slot, vx, vy, cx, cy, instant = false) {
        const shape = this.spawnShape(cx - SHAPE_HALF, cy - SHAPE_HALF, slot.color, slot.sides,
            [...(slot.attributes || [])], false);
        saveState(this.state);
        this.flyShape(shape, vx, vy, instant);
    }

    // One physics step for a flying shape; returns true once it
    // has settled. Top-down pool table: no gravity, just cloth
    // friction strong enough to stop within a wall bounce or two.
    stepFlight(shape, flight, dt) {
        const friction = Math.exp(-1.5 * dt);
        flight.vx *= friction;
        flight.vy *= friction;
        shape.x += flight.vx * dt;
        shape.y += flight.vy * dt;
        const maxX = window.innerWidth - SHAPE_SIZE;
        const maxY = window.innerHeight - SHAPE_SIZE;
        if (shape.x < 0) { shape.x = 0; flight.vx = -flight.vx * 0.78; }
        if (shape.x > maxX) { shape.x = maxX; flight.vx = -flight.vx * 0.78; }
        if (shape.y < 0) { shape.y = 0; flight.vy = -flight.vy * 0.78; }
        if (shape.y > maxY) { shape.y = maxY; flight.vy = -flight.vy * 0.78; }
        flight.rotation += flight.vx * dt * 0.25;
        return flight.vx * flight.vx + flight.vy * flight.vy < 55 * 55;
    }

    settleFlight(shape) {
        shape.element.classList.remove('flying');
        shape.element.style.setProperty('--shape-rotate', '0deg');
        shape.setPosition(shape.x, shape.y);
        this.checkMerge(shape);
    }

    flyShape(shape, vx, vy, instant = false) {
        const flight = { vx, vy, rotation: 0, start: Date.now() };
        if (instant) {
            // Offline catch-up steps whole ticks synchronously, so
            // the flight has to resolve synchronously too. Leaving
            // it to animation frames would stack every launched
            // circle at the wheel centre for the whole simulation,
            // then fling them all out at once on return — merging
            // wherever they happen to land, unsorted.
            for (let t = 0; t < 5; t += 1 / 60) {
                if (this.stepFlight(shape, flight, 1 / 60)) break;
            }
            this.settleFlight(shape);
            saveState(this.state);
            return;
        }
        if (typeof requestAnimationFrame !== 'function') {
            this.settleFlight(shape);
            saveState(this.state);
            return;
        }
        // Every flying shape shares one animation loop. A burst can
        // put 150+ shapes in the air at once; one rAF callback per
        // shape meant 150 style writes and 150 save/merge settles
        // scattered across the frame.
        shape.element.classList.add('flying');
        this.flyingShapes.set(shape, flight);
        this.animateFlights();
    }

    animateFlights() {
        if (this.flightAnimRunning ||
            typeof requestAnimationFrame !== 'function') return;
        this.flightAnimRunning = true;
        let last = Date.now();
        const step = () => {
            const now = Date.now();
            const dt = Math.min(0.033, (now - last) / 1000);
            last = now;
            const settled = [];
            this.flyingShapes.forEach((flight, shape) => {
                if (this.runtimeShapes.get(shape.id) !== shape) {
                    settled.push(shape); // board was reset/imported mid-flight
                    return;
                }
                const done = this.stepFlight(shape, flight, dt);
                shape.setPosition(shape.x, shape.y);
                shape.element.style.setProperty(
                    '--shape-rotate', `${flight.rotation}deg`);
                if (done || now - flight.start > 5000) settled.push(shape);
            });
            settled.forEach(shape => {
                this.flyingShapes.delete(shape);
                if (this.runtimeShapes.get(shape.id) === shape) {
                    this.settleFlight(shape);
                }
            });
            if (settled.length) saveState(this.state);
            if (this.flyingShapes.size) requestAnimationFrame(step);
            else this.flightAnimRunning = false;
        };
        requestAnimationFrame(step);
    }

    onSpawnerShapeDown(e) {
        if (this.pickForgeDestination()) return;
        this.recoverStaleDrag(e);
        if (this.draggedShape || this.pendingExtraction) return;
        if (!this.state.hexSlot) return;
        this.pendingExtraction = {
            type: 'forge',
            startX: e.clientX, startY: e.clientY, pointerId: e.pointerId
        };
    }

    onFormulaShapeDown(color, e) {
        if (this.pickForgeDestination()) return;
        this.recoverStaleDrag(e);
        if (this.draggedShape || this.pendingExtraction) return;
        if (!this.state.formulaFed.includes(color)) return;
        this.pendingExtraction = {
            type: 'formula', color,
            startX: e.clientX, startY: e.clientY, pointerId: e.pointerId
        };
    }

    onBankShapeDown(color, e) {
        if (this.pickForgeDestination()) return;
        this.recoverStaleDrag(e);
        if (this.draggedShape || this.pendingExtraction) return;
        if (!this.state.shapeBank[color]) return;
        this.pendingExtraction = {
            type: 'bank', color,
            startX: e.clientX, startY: e.clientY, pointerId: e.pointerId
        };
    }

    onTrashShapeDown(e) {
        this.recoverStaleDrag(e);
        if (this.draggedShape || this.pendingExtraction) return;
        if (!this.state.trashSlot && !this.state.trashBot) return;
        this.pendingExtraction = {
            type: 'trash',
            startX: e.clientX, startY: e.clientY, pointerId: e.pointerId
        };
    }

    beginExtraction(e) {
        const pending = this.pendingExtraction;
        this.pendingExtraction = null;

        if (pending.type === 'trash' && this.state.trashBot) {
            // Rescuing a bot: it comes back out as a dragged bot,
            // program intact, and drops like any bot drag.
            const program = this.state.trashBot.program;
            this.state.trashBot = null;
            this.trashUI.deleting = false;
            this.trashUI.render();
            const bot = this.addBot(e.clientX - SHAPE_HALF,
                e.clientY - SHAPE_HALF, program);
            if (!bot) return;
            this.botPress = {
                bot, pointerId: e.pointerId, moved: true,
                startX: e.clientX, startY: e.clientY,
                offsetX: SHAPE_HALF, offsetY: SHAPE_HALF
            };
            this.draggedBot = bot;
            bot.el.style.zIndex = '3000';
            saveState(this.state);
            return;
        }

        let slot;
        if (pending.type === 'rng') {
            slot = this.state.rngSlots[pending.index];
            if (!slot) return;
            this.slots.clearSlot(pending.index);
            this.dragSource = { type: 'rng', index: pending.index };
        } else if (pending.type === 'formula') {
            if (!this.state.formulaFed.includes(pending.color)) return;
            slot = { color: pending.color, sides: 6, attributes: [] };
            this.state.formulaFed = this.state.formulaFed
                .filter(c => c !== pending.color);
            this.forge.render();
            saveState(this.state);
            this.dragSource = { type: 'formula', color: pending.color };
        } else if (pending.type === 'bank') {
            slot = this.state.shapeBank[pending.color];
            if (!slot) return;
            delete this.state.shapeBank[pending.color];
            this.counter.renderStats();
            saveState(this.state);
            this.dragSource = { type: 'bank', color: pending.color };
        } else if (pending.type === 'forge') {
            slot = this.state.hexSlot;
            if (!slot) return;
            this.state.hexSlot = null;
            this.forge.converting = false;
            this.forge.render();
            saveState(this.state);
            this.dragSource = { type: 'forge' };
        } else {
            slot = this.state.trashSlot;
            if (!slot) return;
            this.state.trashSlot = null;
            this.trashUI.deleting = false;
            this.trashUI.render();
            saveState(this.state);
            this.dragSource = { type: 'trash' };
        }

        // Spawn at the cursor without a merge check, so picking a shape up
        // can't merge it before the player has even moved it.
        const shape = this.spawnShape(
            e.clientX - SHAPE_HALF, e.clientY - SHAPE_HALF,
            slot.color, slot.sides, [...(slot.attributes || [])], false
        );

        this.draggedShape = shape;
        this.dragPointerId = e.pointerId;
        this.dragOffset = { x: SHAPE_HALF, y: SHAPE_HALF };
        this.dragStart = null;
        shape.element.style.transition = 'none';
        shape.element.style.zIndex = '3000';
        try {
            shape.element.setPointerCapture(e.pointerId);
        } catch (err) {
            console.warn('Failed to capture pointer', err);
        }
    }

    // A refused drop (occupied forge, no empty slot, wrong shape for the
    // forge) puts the shape back where the drag started instead of
    // destroying anything or leaving it hidden under a panel.
    returnDraggedShape() {
        const shape = this.draggedShape;
        if (this.dragSource) {
            const slotData = slotDataOf(shape);
            if (this.dragSource.type === 'rng' && this.state.rngSlots[this.dragSource.index] === null) {
                this.state.rngSlots[this.dragSource.index] = slotData;
                this.slots.render();
                this.removeShape(shape);
                return;
            }
            if (this.dragSource.type === 'formula' &&
                !this.state.formulaFed.includes(this.dragSource.color)) {
                this.state.formulaFed.push(this.dragSource.color);
                this.forge.render();
                this.removeShape(shape);
                return;
            }
            if (this.dragSource.type === 'bank' &&
                !this.state.shapeBank[this.dragSource.color]) {
                this.state.shapeBank[this.dragSource.color] = slotData;
                this.counter.renderStats();
                this.removeShape(shape);
                return;
            }
            if (this.dragSource.type === 'forge' && this.state.hexSlot === null) {
                this.state.hexSlot = slotData;
                this.forge.render();
                this.removeShape(shape);
                return;
            }
            if (this.dragSource.type === 'trash' && this.state.trashSlot === null &&
                !this.state.trashBot) {
                this.state.trashSlot = slotData;
                this.trashUI.render();
                this.removeShape(shape);
                return;
            }
        }
        if (this.dragStart) {
            shape.setPosition(this.dragStart.x, this.dragStart.y);
        }
        saveState(this.state);
    }

    // A refused drop used to teleport the shape back to where the
    // drag started, which breaks the flow when the forge wheel is
    // occupied. Instead the shape settles where it was dropped,
    // pushed just outside the panel/wheel it was dropped on so it
    // stays visible and grabbable, on the side it was dropped.
    settleRefusedDrop(e, ui, inset = 0) {
        const shape = this.draggedShape;
        const btn = ui.btn;
        const panelOpen = ui.overlay && !ui.overlay.classList.contains('hidden');
        const el = panelOpen ? ui.overlay : btn;
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        // inset: the forge overlay rect includes its 24px hitbox
        // spill, so clear the visible rim, not the hitbox.
        const clear = Math.max(rect.width, rect.height) / 2 + 42 -
            (panelOpen ? inset : 0);

        // Where the shape's centre is now, and the direction from the
        // panel centre out to it (falling back to where the drag
        // started, then up, if it was dropped dead centre).
        let dx = (shape.x + SHAPE_HALF) - cx;
        let dy = (shape.y + SHAPE_HALF) - cy;
        if (Math.hypot(dx, dy) < 1 && this.dragStart) {
            dx = (this.dragStart.x + SHAPE_HALF) - cx;
            dy = (this.dragStart.y + SHAPE_HALF) - cy;
        }
        const baseAngle = Math.hypot(dx, dy) < 1
            ? -Math.PI / 2 : Math.atan2(dy, dx);
        const dropDist = Math.hypot((shape.x + SHAPE_HALF) - cx, (shape.y + SHAPE_HALF) - cy);
        const dist = Math.max(dropDist, clear);

        // Try the drop direction first, then swing around either way
        // until the spot is on the board and clear of the panel (the
        // wheel sits in a corner, so some directions run off-screen).
        let best = null;
        for (let i = 0; i <= 24; i++) {
            const swing = Math.ceil(i / 2) * (Math.PI / 12) * (i % 2 ? 1 : -1);
            const a = baseAngle + swing;
            const x = Math.min(Math.max(cx + Math.cos(a) * dist - SHAPE_HALF, 0),
                window.innerWidth - SHAPE_SIZE);
            const y = Math.min(Math.max(cy + Math.sin(a) * dist - SHAPE_HALF, 0),
                window.innerHeight - SHAPE_SIZE);
            const clearance = Math.hypot((x + SHAPE_HALF) - cx, (y + SHAPE_HALF) - cy);
            if (!best || clearance > best.clearance) {
                best = { x, y, clearance };
            }
            if (clearance >= clear - 2) { best = { x, y, clearance }; break; }
        }

        shape.setPosition(best.x, best.y);
        // It landed on the board like any other drop, so it can merge.
        this.checkMerge(shape);
        saveState(this.state);
    }

    removeShape(shape) {
        shape.destroy();
        this.runtimeShapes.delete(shape.id);
        const idx = this.state.shapes.findIndex(d => d.id === shape.id);
        if (idx > -1) this.state.shapes.splice(idx, 1);
        saveState(this.state);
        this.refreshCounter();
    }

    updateDropHighlights(x, y) {
        if (this.counter.bankSlotEls) {
            Object.values(this.counter.bankSlotEls).forEach(el =>
                el.classList.remove('drop-hover'));
            const dragged = this.draggedShape;
            const color = dragged && this.counter.bankDropAt(x, y);
            if (color && this.counter.bankEligible(dragged, color)) {
                this.counter.bankSlotEls[color].classList.add('drop-hover');
            }
        }
        const rngTarget = this.slots.checkDrop(x, y) !== -1;
        const forgeTarget = this.forge.checkDrop(x, y);
        const trashTarget = this.trashUI.checkDrop(x, y);
        this.slots.btn.classList.toggle('drop-hover', rngTarget);
        this.slots.overlay.classList.toggle('drop-hover', rngTarget);
        this.forge.btn.classList.toggle('drop-hover', forgeTarget);
        this.forge.overlay.classList.toggle('drop-hover', forgeTarget);
        this.trashUI.btn.classList.toggle('drop-hover', trashTarget);
        this.trashUI.overlay.classList.toggle('drop-hover', trashTarget);
    }

    clearDropHighlights() {
        [this.slots.btn, this.slots.overlay, this.forge.btn, this.forge.overlay, this.trashUI.btn, this.trashUI.overlay]
            .forEach(el => el && el.classList.remove('drop-hover'));
        if (this.counter.bankSlotEls) {
            Object.values(this.counter.bankSlotEls).forEach(el =>
                el.classList.remove('drop-hover'));
        }
    }

    // Abandon the current drag, putting the shape back where it came
    // from, and clear all drag state so the game can't get stuck
    // thinking a drag is still in progress.
    cancelDrag() {
        this.pendingExtraction = null;
        if (!this.draggedShape) return;
        this.clearDropHighlights();
        this.draggedShape.element.style.transition = '';
        this.draggedShape.element.style.zIndex = '';
        this.returnDraggedShape();
        this.draggedShape = null;
        this.dragPointerId = null;
        this.dragStart = null;
        this.dragSource = null;
    }

    onPointerCancel(e) {
        if (this.botPress && e.pointerId === this.botPress.pointerId) {
            clearTimeout(this.botPressTimer);
            if (this.draggedBot) {
                this.draggedBot.el.style.zIndex = '';
                this.draggedBot.pausedAt = null;
                this.clearDropHighlights();
                this.holdBot(this.draggedBot);
                this.draggedBot = null;
            } else if (this.botPress) {
                this.botPress.bot.pausedAt = null;
            }
            this.botPress = null;
            return;
        }
        if (this.pendingExtraction && e.pointerId === this.pendingExtraction.pointerId) {
            this.pendingExtraction = null;
            return;
        }
        if (this.draggedShape && e.pointerId === this.dragPointerId) {
            this.cancelDrag();
        }
    }

    // A fresh primary pointerdown while a drag is supposedly in
    // progress means that drag's pointerup/cancel never arrived
    // (e.g. the browser took the gesture over). Recover instead
    // of ignoring every touch from then on.
    recoverStaleDrag(e) {
        if (this.draggedShape && e.isPrimary && e.pointerId !== this.dragPointerId) {
            this.cancelDrag();
        }
        if (this.pendingExtraction && e.isPrimary && e.pointerId !== this.pendingExtraction.pointerId) {
            this.pendingExtraction = null;
        }
    }

    onPointerDown(e) {
        this.recoverStaleDrag(e);
        // Picking a bot destination: this tap is the point.
        if (this.destinationPick) {
            if (this.forge.checkDrop(e.clientX, e.clientY)) {
                this.pickForgeDestination();
                return;
            }
            if (this.slots.checkDrop(e.clientX, e.clientY) !== -1) {
                this.pickSpawnerDestination();
                return;
            }
            if (this.trashUI.checkDrop(e.clientX, e.clientY)) {
                this.pickTrashDestination();
                return;
            }
            if (this.state.hungry) {
                const centre = this.hungryCentre();
                if (Math.hypot(e.clientX - centre.x, e.clientY - centre.y) < 60) {
                    this.pickHungryDestination();
                    return;
                }
            }
            const { botId, program } = this.destinationPick;
            this.destinationPick = null;
            this.hideDestMarker();
            this.clearDropHighlights();
            const bot = this.bots.get(botId);
            if (bot) {
                delete program.destType;
                program.destX = e.clientX;
                program.destY = e.clientY;
                this.setBotProgram(bot, program);
                this.planBot(bot, false);
            }
            return;
        }
        // A tap outside an open radial menu closes it unchanged.
        if (this.programmingBot) {
            this.closeRadialMenu();
            return;
        }
        // Ignore if already dragging
        if (this.draggedShape || this.draggedBot) return;

        const botTarget = e.target.closest && e.target.closest('.bot-shape');
        if (botTarget) {
            const bot = this.bots.get(botTarget.dataset.botId);
            if (bot) {
                // Any press pauses the bot in place straight away,
                // so a moving bot can actually be caught. A carrying
                // bot drops its shape right away, where it stands —
                // clicking or moving a bot never carries along.
                this.dropCarriedShape(bot);
                bot.phase = 'idle';
                bot.targetId = null;
                if (!bot.pausedAt) bot.pausedAt = Date.now();
                bot.el.style.setProperty('--bot-rotate', '0deg');
                this.botPress = {
                    bot, pointerId: e.pointerId,
                    startX: e.clientX, startY: e.clientY,
                    offsetX: e.clientX - bot.data.x,
                    offsetY: e.clientY - bot.data.y,
                    moved: false
                };
                clearTimeout(this.botPressTimer);
                this.botPressTimer = setTimeout(() => {
                    if (this.botPress && !this.botPress.moved) {
                        const pressed = this.botPress.bot;
                        this.botPress = null;
                        this.openRadialMenu(pressed);
                    }
                }, 650);
            }
            return;
        }

        const target = e.target.closest('.shape');
        if (!target) return;
        // A shape being carried by a bot can't be grabbed; grabbing a
        // shape a bot is heading for makes it stop and re-plan.
        let grabbedByBot = false;
        this.bots.forEach(bot => {
            if (bot.carryingId === target.dataset.id) grabbedByBot = true;
            if (bot.targetId === target.dataset.id) bot.interrupted = true;
        });
        if (grabbedByBot) return;

        const id = target.dataset.id;
        this.draggedShape = this.runtimeShapes.get(id);

        if (this.draggedShape) {
            this.dragPointerId = e.pointerId;
            // Calculate offset to prevent snapping to center
            const rect = target.getBoundingClientRect();
            this.dragOffset.x = e.clientX - rect.left;
            this.dragOffset.y = e.clientY - rect.top;


            this.dragStart = { x: this.draggedShape.x, y: this.draggedShape.y };
            this.dragSource = null;

            // Remove transitions during drag for responsiveness
            this.draggedShape.element.style.transition = 'none';
            this.draggedShape.element.style.zIndex = '3000';

            // Capture the pointer to ensure we receive all events even if cursor moves off element
            target.setPointerCapture(e.pointerId);
        }
    }

    onPointerMove(e) {
        if (this.destinationPick) {
            if (this.forge.checkDrop(e.clientX, e.clientY)) {
                const centre = this.forge.wheelCentre();
                this.showDestMarker(centre.x, centre.y);
                this.updateDropHighlights(e.clientX, e.clientY);
            } else if (this.slots.checkDrop(e.clientX, e.clientY) !== -1) {
                const dest = this.botDestination({ destType: 'spawner' });
                this.showDestMarker(dest.x, dest.y);
                this.updateDropHighlights(e.clientX, e.clientY);
            } else if (this.trashUI.checkDrop(e.clientX, e.clientY)) {
                const dest = this.botDestination({ destType: 'trash' });
                this.showDestMarker(dest.x, dest.y);
                this.updateDropHighlights(e.clientX, e.clientY);
            } else if (this.state.hungry &&
                Math.hypot(e.clientX - this.hungryCentre().x,
                    e.clientY - this.hungryCentre().y) < 60) {
                const centre = this.hungryCentre();
                this.showDestMarker(centre.x, centre.y);
                this.clearDropHighlights();
            } else {
                this.showDestMarker(e.clientX, e.clientY);
                this.clearDropHighlights();
            }
            return;
        }
        if (this.botPress && e.pointerId === this.botPress.pointerId) {
            const dx = e.clientX - this.botPress.startX;
            const dy = e.clientY - this.botPress.startY;
            if (!this.botPress.moved && Math.hypot(dx, dy) >= 10) {
                // Dragging a bot pauses its current action; the
                // menu opens when it's dropped, and dismissing it
                // resumes the action from the new position.
                this.botPress.moved = true;
                clearTimeout(this.botPressTimer);
                this.draggedBot = this.botPress.bot;
                this.leaveForge(this.draggedBot);
                this.draggedBot.el.style.zIndex = '3000';
            }
            if (this.draggedBot) {
                const bot = this.draggedBot;
                bot.data.x = e.clientX - this.botPress.offsetX;
                bot.data.y = e.clientY - this.botPress.offsetY;
                this.positionBot(bot);
                this.updateDropHighlights(e.clientX, e.clientY);
            }
            return;
        }
        if (this.pendingExtraction && e.pointerId === this.pendingExtraction.pointerId) {
            const dx = e.clientX - this.pendingExtraction.startX;
            const dy = e.clientY - this.pendingExtraction.startY;
            if (Math.hypot(dx, dy) < 10) return;
            this.beginExtraction(e);
        }
        if (!this.draggedShape) return;
        if (e.pointerId !== this.dragPointerId) return;
        this.updateDropHighlights(e.clientX, e.clientY);

        const x = e.clientX - this.dragOffset.x;
        const y = e.clientY - this.dragOffset.y;

        this.draggedShape.setPosition(x, y);
    }

    onPointerUp(e) {
        if (this.botPress && e.pointerId === this.botPress.pointerId) {
            clearTimeout(this.botPressTimer);
            const bot = this.botPress.bot;
            const wasDrag = this.botPress.moved;
            this.botPress = null;
            if (wasDrag && this.draggedBot === bot) {
                this.draggedBot = null;
                bot.el.style.zIndex = '';
                this.clearDropHighlights();
                if (this.trashUI.checkDrop(e.clientX, e.clientY) &&
                    !this.state.trashSlot && !this.state.trashBot) {
                    // Same as a regular shape: the bot sits in the
                    // trash (program kept), icon pulsing, until the
                    // player drags it back out or presses to delete.
                    this.state.trashBot = { program: bot.data.program };
                    this.removeBot(bot);
                    this.trashUI.render();
                } else {
                    if (this.forge.checkDrop(e.clientX, e.clientY)) {
                        this.settleBotOutsideForge(bot);
                    } else if (this.trashUI.checkDrop(e.clientX, e.clientY)) {
                        // Trash occupied: settle beside it, like a
                        // refused shape drop.
                        this.settleBotOutside(bot, this.trashUI);
                    }
                    saveState(this.state);
                    // Resume from where it was dropped if the menu
                    // is dismissed without reprogramming.
                    bot.fromX = bot.data.x;
                    bot.fromY = bot.data.y;
                    bot.animStart = Date.now();
                    bot.pausedAt = Date.now();
                    this.openRadialMenu(bot);
                }
            } else if (!wasDrag) {
                // Any tap pauses the bot and opens its menu, idle
                // or working — consistent, and catchable.
                this.openRadialMenu(bot);
            }
            return;
        }
        // A tap on a panel shape that never became a drag: nothing happens.
        if (this.pendingExtraction && e.pointerId === this.pendingExtraction.pointerId) {
            this.pendingExtraction = null;
            return;
        }
        if (!this.draggedShape) return;
        if (e.pointerId !== this.dragPointerId) return;

        this.clearDropHighlights();

        // Restore transition
        this.draggedShape.element.style.transition = '';
        this.draggedShape.element.style.zIndex = '';

        const finishDrag = () => {
            this.draggedShape = null;
            this.dragPointerId = null;
            this.dragStart = null;
            this.dragSource = null;
        };

        // Drop on a shape-bank slot under the stats: store it if
        // the colour matches and the slot is empty; otherwise it
        // settles beside the popup rather than being lost.
        const bankColor = this.counter.bankDropAt(e.clientX, e.clientY);
        if (bankColor) {
            if (this.counter.depositBank(this.draggedShape, bankColor)) {
                this.removeShape(this.draggedShape);
            } else {
                this.settleRefusedDrop(e, this.counter, 0);
            }
            finishDrag();
            return;
        }

        // Drop on the formula slot spilling over the forge wheel
        const formulaColor = this.forge.formulaDropAt(e.clientX, e.clientY);
        if (formulaColor) {
            if (this.forge.feedFormula(this.draggedShape, formulaColor)) {
                this.removeShape(this.draggedShape);
            } else {
                this.settleRefusedDrop(e, this.forge, 24);
            }
            finishDrag();
            return;
        }

        // Drop on the spawner panel or dice button: stock the shape in a slot
        const dropSlotIndex = this.slots.checkDrop(e.clientX, e.clientY);
        if (dropSlotIndex >= 0) {
            this.state.rngSlots[dropSlotIndex] = slotDataOf(this.draggedShape);
            this.slots.render();
            this.removeShape(this.draggedShape);
            finishDrag();
            return;
        }
        if (dropSlotIndex === -2) {
            // On the panel/button but every slot is full
            this.settleRefusedDrop(e, this.slots);
            finishDrag();
            return;
        }

        // Drop on the trash panel or trash button: any shape fits,
        // unless a bot is already sitting in there — one occupant
        // at a time, so nothing hides behind the bot preview.
        if (this.trashUI.checkDrop(e.clientX, e.clientY)) {
            if (this.state.trashSlot === null && !this.state.trashBot) {
                this.state.trashSlot = slotDataOf(this.draggedShape);
                this.trashUI.render();
                this.removeShape(this.draggedShape);
            } else {
                this.settleRefusedDrop(e, this.trashUI);
            }
            finishDrag();
            return;
        }

        // Drop on the forge panel or hexagon button
        if (this.forge.checkDrop(e.clientX, e.clientY)) {
            if (this.draggedShape.sides === 6 && this.state.hexSlot === null) {
                this.state.hexSlot = slotDataOf(this.draggedShape);
                // The hexagon waits in the forge, button pulsing, until
                // the player presses the corner hex to convert it.
                this.forge.render();
                this.removeShape(this.draggedShape);
            } else {
                // Not a hexagon, or the forge is already occupied:
                // refuse the drop rather than overwriting what's in
                // there, but leave the shape beside the wheel.
                this.settleRefusedDrop(e, this.forge, 24);
            }
            finishDrag();
            return;
        }

        // Dropped within merging distance of the hungry shape and
        // matching its craving: eaten, like a merge.
        if (this.tryFeedHungry(this.draggedShape, false)) {
            finishDrag();
            return;
        }

        // Check Merges
        this.checkMerge(this.draggedShape);
        saveState(this.state);
        finishDrag();
    }

    checkMerge(shape) {
        // Logic:
        // Level 2 (Circle) -> Needs 2 -> Makes Level 3
        // Level 3 (Tri) -> Needs 3 -> Makes Level 4
        // Level N -> Needs N -> Makes Level N+1

        const needed = shape.sides;
        const busyIds = new Set();
        this.bots.forEach(bot => { if (bot.carryingId) busyIds.add(bot.carryingId); });
        const touching = (s) => {
            const dx = s.x - shape.x;
            const dy = s.y - shape.y;
            return dx * dx + dy * dy < SHAPE_SIZE * SHAPE_SIZE;
        };
        // Stop scanning once enough merge partners are found: at
        // burst counts a settled shape can have 100+ identical
        // neighbours, and only `needed - 1` of them are used.
        const candidates = [];
        for (const s of this.runtimeShapes.values()) {
            if (candidates.length >= needed - 1) break;
            if (s === shape || busyIds.has(s.id)) continue;
            if (this.draggedShape && s === this.draggedShape) continue;
            if (s.sides !== shape.sides || s.color !== shape.color) continue;
            if (s.attrKey !== shape.attrKey) continue;
            if (touching(s)) candidates.push(s);
        }

        // We need (needed - 1) more shapes, because we have 'shape' itself.
        if (candidates.length >= needed - 1) {
            const shapesToMerge = [shape, ...candidates];

            // Calculate center
            let sumX = 0, sumY = 0;
            shapesToMerge.forEach(s => {
                sumX += s.x;
                sumY += s.y;
            });
            const centerX = sumX / shapesToMerge.length;
            const centerY = sumY / shapesToMerge.length;

            // Remove old shapes
            shapesToMerge.forEach(s => {
                s.destroy();
                this.runtimeShapes.delete(s.id);
                const idx = this.state.shapes.findIndex(d => d.id === s.id);
                if (idx > -1) this.state.shapes.splice(idx, 1);
            });

            // Spawn new shape. A merge that would reach 10 sides wraps
            // around instead: past 9 the shapes are hard to tell apart,
            // so it becomes a mixable circle of the same colour.
            let newSides = shape.sides + 1;
            let newAttributes = [...shape.attributes];
            if (newSides >= WRAP_SIDES) {
                newSides = 2;
                if (!newAttributes.includes('mixable')) newAttributes.push('mixable');
            }
            const newShape = this.spawnShape(centerX, centerY, shape.color, newSides, newAttributes);
            newShape.element.classList.add('merge-anim');
            return;
        }

        // Colour mixing: two mixable circles (exactly that attribute —
        // a spawner+mixable shape never colour-mixes) whose colours
        // are two steps apart on the wheel are both consumed and spawn
        // a plain circle of the colour between them. Same-colour
        // mixable circles merge up normally, above, so that takes
        // priority when both are touching.
        const isMixable = s => s.sides === 2 && s.attrKey === 'mixable';
        if (!isMixable(shape)) return;
        let partner = null;
        let partnerDist = Infinity;
        for (const s of this.runtimeShapes.values()) {
            if (s === shape || !isMixable(s)) continue;
            if (!mixedColor(shape.color, s.color)) continue;
            const dx = s.x - shape.x;
            const dy = s.y - shape.y;
            const dist = dx * dx + dy * dy;
            if (dist < SHAPE_SIZE * SHAPE_SIZE && dist < partnerDist) {
                partner = s;
                partnerDist = dist;
            }
        }
        if (!partner) return;
        const resultColor = mixedColor(shape.color, partner.color);
        const centerX = (shape.x + partner.x) / 2;
        const centerY = (shape.y + partner.y) / 2;
        [shape, partner].forEach(s => {
            s.destroy();
            this.runtimeShapes.delete(s.id);
            const idx = this.state.shapes.findIndex(d => d.id === s.id);
            if (idx > -1) this.state.shapes.splice(idx, 1);
        });
        const newShape = this.spawnShape(centerX, centerY, resultColor, 2, []);
        newShape.element.classList.add('merge-anim');
    }

    isTouching(s1, s2) {
        // Simple bounding box overlap or distance check
        // Using distance < width (assuming 80px) is good for circles, roughly okay for others.
        // Let's use distance between centers.
        // width matches CSS 80px.
        const d = Math.hypot(
            (s1.x + SHAPE_HALF) - (s2.x + SHAPE_HALF),
            (s1.y + SHAPE_HALF) - (s2.y + SHAPE_HALF)
        );
        return d < SHAPE_SIZE; // Touching if distance < diameter (or width)
    }

    async exportSaveText() {
        return encodeSaveText(JSON.stringify(this.state.toJSON()));
    }

    // Decode/parse/validate only; the caller confirms before
    // applyImportedState.
    async prepareImport(text) {
        return parseImportedState(await decodeSaveText(text));
    }

    applyImportedState(imported) {
        this.runtimeShapes.forEach(shape => shape.destroy());
        this.runtimeShapes.clear();
        this.flyingShapes.clear();
        this.draggedShape = null;
        this.dragPointerId = null;
        this.pendingExtraction = null;
        // Copy fields in place: the UI components hold a reference to
        // this.state, so replacing the object would leave them stale.
        this.state.shapes = imported.shapes;
        this.state.stats = imported.stats;
        this.state.lastActiveTime = imported.lastActiveTime;
        this.state.rngSlots = imported.rngSlots;
        this.state.hexSlot = imported.hexSlot;
        this.state.trashSlot = imported.trashSlot;
        this.state.trashBot = imported.trashBot;
        this.state.forgeEdges = imported.forgeEdges;
        this.state.formulaFed = imported.formulaFed;
        this.state.shapeBank = imported.shapeBank;
        this.state.bots = imported.bots;
        this.state.botInForge = imported.botInForge;
        this.state.botsCrafted = imported.botsCrafted;
        this.state.hungry = imported.hungry;
        this.state.bursts = imported.bursts;
        this.state.seen = imported.seen;
        this.closeRadialMenu();
        this.destinationPick = null;
        this.hideDestMarker();
        saveState(this.state);
        this.rehydrateShapes();
        this.rehydrateBots();
        this.resetHungryFeeders();
        this.renderHungry();
        this.clampIntoView();
        this.slots.render();
        this.forge.render();
        this.trashUI.render();
        this.refreshCounter();
        if (this.counter.overlay && !this.counter.overlay.classList.contains('hidden')) {
            this.counter.renderStats();
        }
    }


    reset() {
        // Destroy all runtime shapes
        this.runtimeShapes.forEach(shape => shape.destroy());
        this.runtimeShapes.clear();
        this.flyingShapes.clear();
        this.bots.forEach(bot => bot.el.remove());
        this.bots.clear();
        if (this.hungryEl) { this.hungryEl.remove(); this.hungryEl = null; }
        this.closeRadialMenu();
        this.destinationPick = null;
        this.hideDestMarker();

        // Reset state
        this.state.reset();

        // Save once
        saveState(this.state);

        this.slots.render();
        this.forge.render();
        this.trashUI.render();
        this.refreshCounter();
        // Refresh UI if needed
        if (this.counter.overlay && !this.counter.overlay.classList.contains('hidden')) {
            this.counter.renderStats();
        }
    }
}

// Start Game
const game = new Game();

// UI Logic
const menuBtn = document.getElementById('menu-btn');
const menuIcons = document.getElementById('menu-icons');
const resetBtn = document.getElementById('reset-btn');

menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    menuIcons.classList.toggle('hidden');
});

resetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    menuIcons.classList.add('hidden');
    const ok = confirm(
        `Reset the game? This clears your board (${game.state.shapes.length} shapes), ` +
        'spawner slots, forge, trash and stats.');
    if (ok) game.reset();
});

const exportBtn = document.getElementById('export-btn');
const importBtn = document.getElementById('import-btn');

exportBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    menuIcons.classList.add('hidden');
    const text = await game.exportSaveText();
    try {
        await navigator.clipboard.writeText(text);
        alert('Save copied — paste it somewhere safe to back it up or move it to another device.');
    } catch (err) {
        // Clipboard access can be refused (permissions, non-secure
        // context); fall back to showing the text for manual copying.
        prompt('Copy your Shapes save:', text);
    }
});

importBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    menuIcons.classList.add('hidden');
    const text = prompt('Paste a Shapes save to import it:');
    if (text === null) return;
    let imported;
    try {
        imported = await game.prepareImport(text);
    } catch (err) {
        alert(err.message);
        return;
    }
    const ok = confirm(
        `Replace your current game (${game.state.shapes.length} shapes) ` +
        `with the imported save (${imported.shapes.length} shapes)?`);
    if (ok) game.applyImportedState(imported);
});

document.addEventListener('click', (e) => {
    if (!menuIcons.contains(e.target) && e.target !== menuBtn) {
        menuIcons.classList.add('hidden');
    }
});

// Progressive Web App: lets the game be added to the home screen and
// played offline. The service worker caches the app shell; game state
// already lives in localStorage.
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(() => {
            // Offline support is a bonus; the game works without it.
        });
    });
}
