const COLORS = ['red', 'blue', 'yellow'];

// The hex forge has one edge per colour, in colour-wheel order
// clockwise from the top-right edge: the three primaries, with each
// secondary sitting between the two primaries that mix to make it.
// Forging a spawner hexagon fills in its colour's edge.
const FORGE_EDGE_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
const FORGE_EDGE_HEX = {
    red: '#FF4757', orange: '#FF8C42', yellow: '#FFD32A',
    green: '#2ED573', blue: '#1E90FF', purple: '#A55EEA'
};
// Two mixable circles mix only if their colours are two steps apart
// on the wheel; the result is the colour between them (red + yellow =
// orange, orange + green = yellow, ...). Adjacent colours (red +
// orange) and opposites (red + green) do nothing. With six colours
// this never produces a tertiary.
function mixedColor(a, b) {
    const i = FORGE_EDGE_COLORS.indexOf(a);
    const j = FORGE_EDGE_COLORS.indexOf(b);
    if (i < 0 || j < 0) return null;
    const diff = (j - i + 6) % 6;
    if (diff === 2) return FORGE_EDGE_COLORS[(i + 1) % 6];
    if (diff === 4) return FORGE_EDGE_COLORS[(i + 5) % 6];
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

class GameState {
    constructor() {
        this.shapes = []; // array of plain objects
        this.stats = {};  // existing stats structure
        this.lastActiveTime = null;
        this.rngSlots = this.getDefaultSlots();
        this.hexSlot = null;
        this.trashSlot = null;
        this.forgeEdges = []; // colours whose forge edge is filled in
    }

    getDefaultSlots() {
        return [
            { color: COLORS[0], sides: 2, attributes: ["spawner"] },
            { color: COLORS[1], sides: 2, attributes: ["spawner"] },
            { color: COLORS[2], sides: 2, attributes: ["spawner"] }
        ];
    }

    recordSpawn(shapeData) {
        const { color, sides } = shapeData;
        if (!this.stats[color]) this.stats[color] = {};
        this.stats[color][sides] = (this.stats[color][sides] || 0) + 1;
    }

    reset() {
        this.shapes = [];
        this.stats = {};
        this.lastActiveTime = null;
        this.rngSlots = this.getDefaultSlots();
        this.hexSlot = null;
        this.trashSlot = null;
        this.forgeEdges = [];
    }

    toJSON() {
        return {
            shapes: this.shapes,
            stats: this.stats,
            lastActiveTime: this.lastActiveTime,
            rngSlots: this.rngSlots,
            hexSlot: this.hexSlot,
            trashSlot: this.trashSlot,
            forgeEdges: this.forgeEdges
        };
    }

    static fromJSON(data) {
        const state = new GameState();
        state.shapes = data.shapes ?? [];
        state.stats = data.stats ?? {};
        state.lastActiveTime = data.lastActiveTime ?? null;
        state.rngSlots = data.rngSlots ?? state.getDefaultSlots();
        state.hexSlot = data.hexSlot ?? null;
        state.trashSlot = data.trashSlot ?? null;
        state.forgeEdges = Array.isArray(data.forgeEdges)
            ? [...new Set(data.forgeEdges.filter(c => FORGE_EDGE_COLORS.includes(c)))]
            : [];
        return state;
    }
}

// --- Save import validation ---
// Imported text is untrusted (it may be truncated or not a Shapes save
// at all), so it is checked and normalised into a fresh state before
// anything on the board is touched.
const SAVE_COLORS = FORGE_EDGE_COLORS;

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
        !Object.values(stats).every(bySides => bySides && typeof bySides === 'object' &&
            !Array.isArray(bySides) &&
            Object.values(bySides).every(n => Number.isFinite(n) && n >= 0))) {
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
        !forgeEdges.every(c => FORGE_EDGE_COLORS.includes(c))) {
        throw new Error('That save has damaged forge upgrades.');
    }
    const state = GameState.fromJSON({
        shapes,
        stats: JSON.parse(JSON.stringify(stats)),
        // Importing is not time away from the game: no offline spawns
        // for however long the save sat in a note somewhere.
        lastActiveTime: Date.now(),
        rngSlots: slots,
        hexSlot,
        trashSlot,
        forgeEdges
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

class Shape {
    constructor(x, y, color, sides, id = null, attributes = []) {
        this.id = id || Math.random().toString(36).substr(2, 9);
        this.x = x;
        this.y = y;
        this.color = color;
        this.sides = sides; // 2 for circle, 3 for triangle, 4 square, etc.
        this.attributes = attributes;
        this.width = 80;
        this.height = 80;
        this.element = null;

        this.init();
    }

    init() {
        this.element = document.createElement('div');
        this.element.classList.add('shape', this.color, 'spawn-anim');
        if (this.attributes.includes('spawner')) {
            this.element.classList.add('spawner');
        }
        if (this.attributes.includes('mixable')) {
            this.element.classList.add('mixable');
        }
        this.element.style.left = `${this.x}px`;
        this.element.style.top = `${this.y}px`;
        this.element.dataset.id = this.id;

        const inner = document.createElement('div');
        inner.classList.add('shape-inner');

        // Apply Shape Geometry
        if (this.sides === 2) { // Circle
            inner.style.borderRadius = '50%';
        } else {
            inner.style.clipPath = Shape.getPolygonClipPath(this.sides);
        }

        this.element.appendChild(inner);
        CONTAINER.appendChild(this.element);
    }

    static getPolygonClipPath(sides) {
        // Generate regular polygon vertices
        let vertices = [];
        // Rotate squares by 45 degrees to make them axis-aligned (flat sides)
        const offset = sides === 4 ? Math.PI / 4 : 0;

        for (let i = 0; i < sides; i++) {
            // Angle starting from -90deg (top)
            const angle = (i * 2 * Math.PI / sides) - (Math.PI / 2) + offset;
            // Map -1..1 to 0..100%
            const x = 50 + 50 * Math.cos(angle);
            const y = 50 + 50 * Math.sin(angle);
            vertices.push(`${x.toFixed(1)}% ${y.toFixed(1)}%`);
        }
        return `polygon(${vertices.join(', ')})`;
    }

    setPosition(x, y) {
        this.x = x;
        this.y = y;
        this.element.style.left = `${x}px`;
        this.element.style.top = `${y}px`;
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

        this.element.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleStats();
        });
    }

    updateDisplay(count) {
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
        }
    }

    renderStats() {
        this.overlay.innerHTML = '';

        FORGE_EDGE_COLORS.forEach(color => {
            const colDiv = document.createElement('div');
            colDiv.classList.add('stat-column');

            const colorStats = this.state.stats[color] || {};
            const sides = Object.keys(colorStats).map(Number).sort((a, b) => a - b);

            sides.forEach(nSides => {
                const count = colorStats[nSides];
                const item = document.createElement('div');
                item.classList.add('stat-item');

                const val = document.createElement('span');
                val.textContent = count;

                const shapeDiv = document.createElement('div');
                shapeDiv.classList.add('mini-shape', color);
                const inner = document.createElement('div');
                inner.classList.add('shape-inner');

                if (nSides === 2) {
                    inner.style.borderRadius = '50%';
                } else {
                    inner.style.clipPath = Shape.getPolygonClipPath(nSides);
                }

                shapeDiv.appendChild(inner);
                item.appendChild(shapeDiv);
                item.appendChild(val);

                colDiv.appendChild(item);
            });

            this.overlay.appendChild(colDiv);
        });
    }
}

class RNG {
    constructor(state, onShapeDown) {
        this.state = state;
        this.onShapeDown = onShapeDown;
        this.diceBtn = document.getElementById('dice-btn');
        this.overlay = document.getElementById('rng-overlay');

        if (this.diceBtn) {
            this.diceBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggle();
            });
        }
    }

    roll() {
        const slots = this.state.rngSlots;
        const index = Math.floor(Math.random() * slots.length);

        // Visual Feedback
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
        const onButton = isPointInElement(this.diceBtn, x, y);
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
        StorageService.save(this.state.toJSON());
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
        if (!this.overlay) return;
        this.overlay.innerHTML = '';
        const slots = this.state.rngSlots;

        slots.forEach((slot, index) => {
            const slotEl = document.createElement('div');
            slotEl.classList.add('rng-slot');

            if (!slot) {
                slotEl.classList.add('empty');
            } else {
                const shapeDiv = document.createElement('div');
                shapeDiv.classList.add('preview-shape', slot.color);
                if (slot.attributes && slot.attributes.includes('spawner')) {
                    shapeDiv.classList.add('spawner');
                }
                if (slot.attributes && slot.attributes.includes('mixable')) {
                    shapeDiv.classList.add('mixable');
                }

                shapeDiv.addEventListener('pointerdown', (e) => {
                    // Prevent propagation so we don't trigger other things (though overlay covers game)
                    e.stopPropagation();
                    if (this.onShapeDown) this.onShapeDown(index, e);
                });

                const inner = document.createElement('div');
                inner.classList.add('shape-inner');

                if (slot.sides === 2) {
                    inner.style.borderRadius = '50%';
                } else {
                    inner.style.clipPath = Shape.getPolygonClipPath(slot.sides);
                }

                shapeDiv.appendChild(inner);
                slotEl.appendChild(shapeDiv);
            }

            this.overlay.appendChild(slotEl);
        });
    }
}



// Hexagon vertices (pointy top) at the same radius as a shape's
// clip-path, so a seated hexagon's edges coincide with the outline.
const FORGE_HEX_POINTS = [[50, 0], [93.3, 25], [93.3, 75], [50, 100], [6.7, 75], [6.7, 25]];

function forgeEdgesSVG(filledColors, pendingColor, opts) {
    const lines = FORGE_EDGE_COLORS.map((color, i) => {
        const [x1, y1] = FORGE_HEX_POINTS[i];
        const [x2, y2] = FORGE_HEX_POINTS[(i + 1) % 6];
        const filled = filledColors.includes(color);
        const pending = color === pendingColor;
        const stroke = (filled || pending) ? FORGE_EDGE_HEX[color] : opts.emptyStroke;
        const width = filled ? opts.filledWidth : (pending ? opts.filledWidth : opts.emptyWidth);
        const opacity = pending && !filled ? ' opacity="0.55"' : '';
        const glow = filled ? ` style="filter: drop-shadow(0 0 4px ${FORGE_EDGE_HEX[color]})"` : '';
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"${opacity}${glow}/>`;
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

class SpawnerUI {
    constructor(state, onShapeDown, onEject, onCountChange) {
        this.state = state;
        this.onShapeDown = onShapeDown;
        this.onEject = onEject;
        this.onCountChange = onCountChange;
        this.btn = document.getElementById('hexagon-btn');
        this.overlay = document.getElementById('spawner-overlay');
        this.converting = false;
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
                this.onButtonPress();
            });
        }
        this.render();
    }

    // A hexagon sitting in the forge hasn't converted yet. The corner
    // button pulses to say so, and pressing it is the second step that
    // actually converts it. Otherwise the button just toggles the panel.
    get awaitingConversion() {
        return !this.converting && this.state.hexSlot && this.state.hexSlot.sides === 6;
    }

    updatePulse() {
        if (this.btn) this.btn.classList.toggle('pulsing', !!this.awaitingConversion);
    }

    onButtonPress() {
        if (this.awaitingConversion) {
            // Open the panel so the conversion animation is visible,
            // and leave it open afterwards.
            this.render();
            this.overlay.classList.remove('hidden');
            this.animateConversion();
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
        // The corner button carries the same filled edges, so the
        // upgrade stays visible with the panel closed.
        if (this.btn) {
            this.btn.innerHTML = forgeEdgesSVG(this.state.forgeEdges, this.pendingEdge, {
                fill: 'rgba(255, 255, 255, 0.1)',
                emptyStroke: 'rgba(255, 255, 255, 0.25)',
                emptyWidth: 4, filledWidth: 6
            });
        }
        if (!this.overlay) return;
        this.overlay.innerHTML = '';
        this.overlay.classList.toggle('wheel-armed', !!this.state.hexSlot);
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
        const outline = document.createElement('div');
        outline.classList.add('forge-outline');
        outline.innerHTML = forgeEdgesSVG(this.state.forgeEdges, this.pendingEdge, {
            fill: 'rgba(255, 255, 255, 0.03)',
            emptyStroke: 'rgba(255, 255, 255, 0.16)',
            emptyWidth: 3.5, filledWidth: 5
        });
        wrap.appendChild(outline);
        this.outlineEl = outline;
        this.wrapEl = wrap;
        this.overlay.appendChild(wrap);

        if (this.state.hexSlot) {
            const slotData = this.state.hexSlot;
            const shapeDiv = document.createElement('div');
            shapeDiv.classList.add('preview-shape', slotData.color);

            if (slotData.attributes && slotData.attributes.includes('spawner')) {
                shapeDiv.classList.add('spawner');
            }
            if (slotData.attributes && slotData.attributes.includes('mixable')) {
                shapeDiv.classList.add('mixable');
            }

            shapeDiv.addEventListener('pointerdown', (e) => {
                e.stopPropagation();
                if (this.onShapeDown) this.onShapeDown(e);
            });

            const inner = document.createElement('div');
            inner.classList.add('shape-inner');
            if (slotData.sides === 2) {
                inner.style.borderRadius = '50%';
            } else {
                inner.style.clipPath = Shape.getPolygonClipPath(slotData.sides);
            }

            shapeDiv.appendChild(inner);
            wrap.appendChild(shapeDiv);
            this.shapeDiv = shapeDiv;
            this.shapeInner = inner;
        } else {
            this.shapeDiv = null;
            this.shapeInner = null;
        }
        this.applyWheel();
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
        if (this.shapeDiv && this.state.hexSlot) {
            if (this.awaitingConversion && this.shapeInner) {
                const progress = Math.min(1, Math.abs(this.spinAccum) / 360);
                this.shapeInner.style.clipPath = this.morphClip(progress);
                this.shapeInner.style.borderRadius = `${progress * 50}%`;
                const slot = this.state.hexSlot;
                const alreadySpawner = slot.attributes &&
                    slot.attributes.includes('spawner');
                if (!alreadySpawner) {
                    // Colour deepens and the spawner black border grows
                    // in step with the turn, instead of snapping on at
                    // conversion.
                    const hex = FORGE_EDGE_HEX[slot.color] || '#ffffff';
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
        if (!this.state.hexSlot || this.converting || this.wheelDrag) return;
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
            if (Math.abs(this.omega) < 0.3 || !this.state.hexSlot) {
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
        if (!this.state.hexSlot || Math.abs(this.spinAccum) < 360) return false;
        const flung = Math.abs(this.omega) > 3.5;
        this.spinAccum = 0;
        if (this.awaitingConversion) {
            this.convertNow(flung);
        } else if (flung) {
            // Already a spawner circle: a flung full turn just launches it.
            this.eject();
        }
        return true;
    }

    eject() {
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
        this.onEject(slot, vx, vy, centre.x, centre.y);
        this.render();
    }

    convertNow(flung) {
        const slot = this.state.hexSlot;
        if (!slot) return;
        const isUpgrade = slot.attributes && slot.attributes.includes('spawner') &&
            FORGE_EDGE_COLORS.includes(slot.color) &&
            !this.state.forgeEdges.includes(slot.color);
        if (isUpgrade) {
            // Absorbed into the forge edge; nothing to eject.
            this.state.forgeEdges.push(slot.color);
            this.state.hexSlot = null;
            this.spinSlot = null;
            StorageService.save(this.state.toJSON());
            this.render();
            // The absorbed shape leaves the total; nothing else on
            // this path refreshes the counter.
            if (this.onCountChange) this.onCountChange();
            return;
        }
        slot.sides = 2;
        if (!slot.attributes) slot.attributes = [];
        if (!slot.attributes.includes('spawner')) slot.attributes.push('spawner');
        StorageService.save(this.state.toJSON());
        if (flung) {
            this.eject();
        } else {
            this.spinSlot = slot;
            this.render();
        }
    }

    animateConversion() {
        const slot = this.state.hexSlot;
        if (!slot || this.converting) return;
        // The corner button is the desktop-friendly path: it spins the
        // wheel one quick turn and converts, leaving the shape seated.
        this.converting = true;
        this.updatePulse();
        const startAngle = this.wheelAngle;
        const startAccum = this.spinAccum;
        const duration = 450;
        const start = Date.now();
        const step = () => {
            const p = Math.min(1, (Date.now() - start) / duration);
            const eased = 1 - Math.pow(1 - p, 3);
            this.wheelAngle = startAngle + 360 * eased;
            this.spinAccum = startAccum + (360 - Math.abs(startAccum)) * eased *
                (startAccum < 0 ? -1 : 1);
            this.applyWheel();
            if (p < 1) {
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
                else setTimeout(step, 16);
                return;
            }
            this.converting = false;
            this.spinAccum = 0;
            if (this.state.hexSlot === slot) this.convertNow(false);
            this.render();
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
        else setTimeout(step, 16);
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
                this.onButtonPress();
            });
        }
        this.render();
    }

    // Same two-step pattern as the forge: a shape sitting in the trash
    // hasn't been deleted yet. The trash icon pulses, and pressing it
    // deletes the shape. Otherwise the button toggles the panel.
    get awaitingDeletion() {
        return !this.deleting && this.state.trashSlot !== null;
    }

    updatePulse() {
        if (this.btn) this.btn.classList.toggle('pulsing', !!this.awaitingDeletion);
    }

    onButtonPress() {
        if (this.awaitingDeletion) {
            // Open the panel so the deletion is visible, leave it open.
            this.render();
            this.overlay.classList.remove('hidden');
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

        if (!this.state.trashSlot) {
            const slot = document.createElement('div');
            slot.classList.add('trash-shadow-slot');
            this.overlay.appendChild(slot);
        } else {
            const slotData = this.state.trashSlot;
            const shapeDiv = document.createElement('div');
            shapeDiv.classList.add('preview-shape', slotData.color);
            if (slotData.attributes && slotData.attributes.includes('spawner')) {
                shapeDiv.classList.add('spawner');
            }
            if (slotData.attributes && slotData.attributes.includes('mixable')) {
                shapeDiv.classList.add('mixable');
            }
            shapeDiv.addEventListener('pointerdown', (e) => {
                e.stopPropagation();
                if (this.onShapeDown) this.onShapeDown(e);
            });
            const inner = document.createElement('div');
            inner.classList.add('shape-inner');
            if (slotData.sides === 2) {
                inner.style.borderRadius = '50%';
            } else {
                inner.style.clipPath = Shape.getPolygonClipPath(slotData.sides);
            }
            shapeDiv.appendChild(inner);
            this.overlay.appendChild(shapeDiv);
        }
    }

    animateDeletion() {
        const shapeDiv = this.overlay.querySelector('.preview-shape');
        const slot = this.state.trashSlot;
        if (!slot || this.deleting) return;
        this.deleting = true;
        this.updatePulse();
        if (shapeDiv) shapeDiv.classList.add('deleting');

        setTimeout(() => {
            this.deleting = false;
            // Only delete if the same shape is still in the trash;
            // it may have been dragged back out mid-animation.
            if (this.state.trashSlot === slot) {
                this.state.trashSlot = null;
                StorageService.save(this.state.toJSON());
            }
            this.render();
        }, 400);
    }
}

class Game {
    constructor() {
        // Load saved state
        const loaded = StorageService.load();
        this.state = loaded
            ? GameState.fromJSON(loaded)
            : new GameState();

        this.runtimeShapes = new Map(); // id -> Shape
        this.draggedShape = null;
        this.dragPointerId = null;
        this.dragOffset = { x: 0, y: 0 };
        this.dragStart = null;   // board position a drag began at, for refused drops
        this.dragSource = null;  // slot/forge a shape was pulled from, for refused drops
        this.pendingExtraction = null; // panel shape pressed but not yet dragged

        this.rng = new RNG(this.state, (idx, e) => this.onRngShapeDown(idx, e));

        this.counter = new ShapeCounter(this.state);
        this.spawnerUI = new SpawnerUI(this.state, (e) => this.onSpawnerShapeDown(e),
            (slot, vx, vy, cx, cy) => this.ejectFromForge(slot, vx, vy, cx, cy),
            () => this.refreshCounter());
        this.trashUI = new TrashUI(this.state, (e) => this.onTrashShapeDown(e));


        // Rehydrate Shapes
        this.rehydrateShapes();

        this.refreshCounter();

        // Start Loops
        this.startSpawnLoop();

        // Event Listeners
        CONTAINER.addEventListener('pointerdown', (e) => this.onPointerDown(e));
        window.addEventListener('pointermove', (e) => this.onPointerMove(e));
        window.addEventListener('pointerup', (e) => this.onPointerUp(e));
        window.addEventListener('pointercancel', (e) => this.onPointerCancel(e));

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                this.processOfflineSpawns();
                this.startSpawnLoop();
            } else {
                clearInterval(this.spawnInterval);
            }
        });

        this.processOfflineSpawns();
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
            const shape = new Shape(data.x, data.y, data.color, data.sides, data.id, data.attributes);
            this.runtimeShapes.set(data.id, shape);
        });
    }

    // Main Loop
    startSpawnLoop() {
        if (this.spawnInterval) clearInterval(this.spawnInterval);
        this.spawnInterval = setInterval(() => {
            this.processOfflineSpawns();
            // Update last active time to state
            this.state.lastActiveTime = Date.now();

            // Only spawn if we haven't reached limit
            if (this.totalShapes() >= MAX_SHAPES) {
                StorageService.save(this.state.toJSON());
                return;
            }

            const spawnSlot = this.rng.roll();
            if (spawnSlot) {
                this.spawnShape(undefined, undefined, spawnSlot.color, spawnSlot.sides,
                    spawnSlot.attributes.includes('spawner') ? [] : [...spawnSlot.attributes]);
                // Consume spawn slot if not spawner
                if (!spawnSlot.attributes.includes('spawner')) {
                    this.rng.clearSlot(spawnSlot.index);
                }
            }
            StorageService.save(this.state.toJSON());
        }, SPAWN_INTERVAL);
    }

    spawnShape(x, y, color, sides = 2, attributes = [], checkMerge = true) {
        if (x === undefined) {
            x = Math.random() * (window.innerWidth - 100);
        }

        if (y === undefined) {
            y = Math.random() * (window.innerHeight - 100);
        }

        if (color === undefined) {
            color = COLORS[Math.floor(Math.random() * COLORS.length)];
        }

        const id = Math.random().toString(36).substr(2, 9);
        const shapeData = { id, x, y, color, sides, attributes };

        // Update State
        this.state.shapes.push(shapeData);
        this.state.recordSpawn(shapeData);
        this.state.lastActiveTime = Date.now();

        // Create Runtime Shape
        const shape = new Shape(x, y, color, sides, id, attributes);
        this.runtimeShapes.set(id, shape);

        this.refreshCounter();
        if (checkMerge) this.checkMerge(shape);
        return shape;
    }

    processOfflineSpawns() {
        const lastActive = this.state.lastActiveTime;
        if (!lastActive) return;

        const now = Date.now();
        const diff = now - lastActive;
        const spawnsNeeded = Math.floor(diff / SPAWN_INTERVAL);
        if (spawnsNeeded <= 2) return; // Skip if too few spawns needed
        // Simulate ticks, but cap by shapes spawned rather than rolls made,
        // so an empty slot doesn't eat into the offline allowance.
        let spawned = 0;
        const maxIterations = Math.min(spawnsNeeded, OFFLINE_SPAWN_LIMIT * 10);
        for (let i = 0; i < maxIterations && spawned < OFFLINE_SPAWN_LIMIT; i++) {
            if (this.totalShapes() >= MAX_SHAPES) break;
            const spawnSlot = this.rng.roll();
            if (spawnSlot) {
                this.spawnShape(undefined, undefined, spawnSlot.color, spawnSlot.sides,
                    spawnSlot.attributes.includes('spawner') ? [] : [...spawnSlot.attributes]);
                spawned++;
                // Consume spawn slot if not spawner
                if (!spawnSlot.attributes.includes('spawner')) {
                    this.rng.clearSlot(spawnSlot.index);
                }
            }
        }

        this.state.lastActiveTime = now;
        StorageService.save(this.state.toJSON());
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
    ejectFromForge(slot, vx, vy, cx, cy) {
        const shape = this.spawnShape(cx - 40, cy - 40, slot.color, slot.sides,
            [...(slot.attributes || [])], false);
        StorageService.save(this.state.toJSON());
        this.flyShape(shape, vx, vy);
    }

    flyShape(shape, vx, vy) {
        const settle = () => {
            shape.element.classList.remove('flying');
            shape.element.style.transform = '';
            const data = this.state.shapes.find(d => d.id === shape.id);
            if (data) { data.x = shape.x; data.y = shape.y; }
            StorageService.save(this.state.toJSON());
            this.checkMerge(shape);
        };
        if (typeof requestAnimationFrame !== 'function') { settle(); return; }
        shape.element.classList.add('flying');
        let rotation = 0;
        let last = Date.now();
        const start = last;
        const step = () => {
            const now = Date.now();
            const dt = Math.min(0.033, (now - last) / 1000);
            last = now;
            // Top-down pool table: no gravity, just cloth friction
            // strong enough to stop within a wall bounce or two.
            const friction = Math.exp(-1.5 * dt);
            vx *= friction;
            vy *= friction;
            shape.x += vx * dt;
            shape.y += vy * dt;
            const maxX = window.innerWidth - 80;
            const maxY = window.innerHeight - 80;
            if (shape.x < 0) { shape.x = 0; vx = -vx * 0.78; }
            if (shape.x > maxX) { shape.x = maxX; vx = -vx * 0.78; }
            if (shape.y < 0) { shape.y = 0; vy = -vy * 0.78; }
            if (shape.y > maxY) { shape.y = maxY; vy = -vy * 0.78; }
            rotation += vx * dt * 0.25;
            shape.setPosition(shape.x, shape.y);
            shape.element.style.transform = `rotate(${rotation}deg)`;
            const speed = Math.hypot(vx, vy);
            if (speed < 55 || now - start > 5000) {
                settle();
                return;
            }
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }

    onSpawnerShapeDown(e) {
        this.recoverStaleDrag(e);
        if (this.draggedShape || this.pendingExtraction) return;
        if (!this.state.hexSlot) return;
        this.pendingExtraction = {
            type: 'forge',
            startX: e.clientX, startY: e.clientY, pointerId: e.pointerId
        };
    }

    onTrashShapeDown(e) {
        this.recoverStaleDrag(e);
        if (this.draggedShape || this.pendingExtraction) return;
        if (!this.state.trashSlot) return;
        this.pendingExtraction = {
            type: 'trash',
            startX: e.clientX, startY: e.clientY, pointerId: e.pointerId
        };
    }

    beginExtraction(e) {
        const pending = this.pendingExtraction;
        this.pendingExtraction = null;

        let slot;
        if (pending.type === 'rng') {
            slot = this.state.rngSlots[pending.index];
            if (!slot) return;
            this.rng.clearSlot(pending.index);
            this.dragSource = { type: 'rng', index: pending.index };
        } else if (pending.type === 'forge') {
            slot = this.state.hexSlot;
            if (!slot) return;
            this.state.hexSlot = null;
            this.spawnerUI.converting = false;
            this.spawnerUI.render();
            StorageService.save(this.state.toJSON());
            this.dragSource = { type: 'forge' };
        } else {
            slot = this.state.trashSlot;
            if (!slot) return;
            this.state.trashSlot = null;
            this.trashUI.deleting = false;
            this.trashUI.render();
            StorageService.save(this.state.toJSON());
            this.dragSource = { type: 'trash' };
        }

        // Spawn at the cursor without a merge check, so picking a shape up
        // can't merge it before the player has even moved it.
        const shape = this.spawnShape(
            e.clientX - 40, e.clientY - 40,
            slot.color, slot.sides, [...(slot.attributes || [])], false
        );

        this.draggedShape = shape;
        this.dragPointerId = e.pointerId;
        this.dragOffset = { x: 40, y: 40 };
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
            const slotData = {
                color: shape.color,
                sides: shape.sides,
                attributes: [...shape.attributes]
            };
            if (this.dragSource.type === 'rng' && this.state.rngSlots[this.dragSource.index] === null) {
                this.state.rngSlots[this.dragSource.index] = slotData;
                this.rng.render();
                this.removeShape(shape);
                return;
            }
            if (this.dragSource.type === 'forge' && this.state.hexSlot === null) {
                this.state.hexSlot = slotData;
                this.spawnerUI.render();
                this.removeShape(shape);
                return;
            }
            if (this.dragSource.type === 'trash' && this.state.trashSlot === null) {
                this.state.trashSlot = slotData;
                this.trashUI.render();
                this.removeShape(shape);
                return;
            }
        }
        if (this.dragStart) {
            shape.setPosition(this.dragStart.x, this.dragStart.y);
            const shapeData = this.state.shapes.find(d => d.id === shape.id);
            if (shapeData) {
                shapeData.x = this.dragStart.x;
                shapeData.y = this.dragStart.y;
            }
        }
        StorageService.save(this.state.toJSON());
    }

    // A refused drop used to teleport the shape back to where the
    // drag started, which breaks the flow when the forge wheel is
    // occupied. Instead the shape settles where it was dropped,
    // pushed just outside the panel/wheel it was dropped on so it
    // stays visible and grabbable, on the side it was dropped.
    settleRefusedDrop(e, ui, inset = 0) {
        const shape = this.draggedShape;
        const btn = ui.btn || ui.diceBtn;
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
        let dx = (shape.x + 40) - cx;
        let dy = (shape.y + 40) - cy;
        if (Math.hypot(dx, dy) < 1 && this.dragStart) {
            dx = (this.dragStart.x + 40) - cx;
            dy = (this.dragStart.y + 40) - cy;
        }
        const baseAngle = Math.hypot(dx, dy) < 1
            ? -Math.PI / 2 : Math.atan2(dy, dx);
        const dropDist = Math.hypot((shape.x + 40) - cx, (shape.y + 40) - cy);
        const dist = Math.max(dropDist, clear);

        // Try the drop direction first, then swing around either way
        // until the spot is on the board and clear of the panel (the
        // wheel sits in a corner, so some directions run off-screen).
        let best = null;
        for (let i = 0; i <= 24; i++) {
            const swing = Math.ceil(i / 2) * (Math.PI / 12) * (i % 2 ? 1 : -1);
            const a = baseAngle + swing;
            const x = Math.min(Math.max(cx + Math.cos(a) * dist - 40, 0),
                window.innerWidth - 80);
            const y = Math.min(Math.max(cy + Math.sin(a) * dist - 40, 0),
                window.innerHeight - 80);
            const clearance = Math.hypot((x + 40) - cx, (y + 40) - cy);
            if (!best || clearance > best.clearance) {
                best = { x, y, clearance };
            }
            if (clearance >= clear - 2) { best = { x, y, clearance }; break; }
        }

        shape.setPosition(best.x, best.y);
        const shapeData = this.state.shapes.find(d => d.id === shape.id);
        if (shapeData) {
            shapeData.x = best.x;
            shapeData.y = best.y;
        }
        // It landed on the board like any other drop, so it can merge.
        this.checkMerge(shape);
        StorageService.save(this.state.toJSON());
    }

    removeShape(shape) {
        shape.destroy();
        this.runtimeShapes.delete(shape.id);
        const idx = this.state.shapes.findIndex(d => d.id === shape.id);
        if (idx > -1) this.state.shapes.splice(idx, 1);
        StorageService.save(this.state.toJSON());
        this.refreshCounter();
    }

    updateDropHighlights(x, y) {
        const rngTarget = this.rng.checkDrop(x, y) !== -1;
        const forgeTarget = this.spawnerUI.checkDrop(x, y);
        const trashTarget = this.trashUI.checkDrop(x, y);
        this.rng.diceBtn.classList.toggle('drop-hover', rngTarget);
        this.rng.overlay.classList.toggle('drop-hover', rngTarget);
        this.spawnerUI.btn.classList.toggle('drop-hover', forgeTarget);
        this.spawnerUI.overlay.classList.toggle('drop-hover', forgeTarget);
        this.trashUI.btn.classList.toggle('drop-hover', trashTarget);
        this.trashUI.overlay.classList.toggle('drop-hover', trashTarget);
    }

    clearDropHighlights() {
        [this.rng.diceBtn, this.rng.overlay, this.spawnerUI.btn, this.spawnerUI.overlay, this.trashUI.btn, this.trashUI.overlay]
            .forEach(el => el && el.classList.remove('drop-hover'));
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
        // Ignore if already dragging
        if (this.draggedShape) return;

        const target = e.target.closest('.shape');
        if (!target) return;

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

        // Update State Position
        const shapeData = this.state.shapes.find(s => s.id === this.draggedShape.id);
        if (shapeData) {
            shapeData.x = x;
            shapeData.y = y;
        }
    }

    onPointerUp(e) {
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

        // Drop on the RNG panel or dice button: stock the shape in a slot
        const dropSlotIndex = this.rng.checkDrop(e.clientX, e.clientY);
        if (dropSlotIndex >= 0) {
            this.state.rngSlots[dropSlotIndex] = {
                color: this.draggedShape.color,
                sides: this.draggedShape.sides,
                attributes: [...this.draggedShape.attributes]
            };
            this.rng.render();
            this.removeShape(this.draggedShape);
            finishDrag();
            return;
        }
        if (dropSlotIndex === -2) {
            // On the panel/button but every slot is full
            this.settleRefusedDrop(e, this.rng);
            finishDrag();
            return;
        }

        // Drop on the trash panel or trash button: any shape fits
        if (this.trashUI.checkDrop(e.clientX, e.clientY)) {
            if (this.state.trashSlot === null) {
                this.state.trashSlot = {
                    color: this.draggedShape.color,
                    sides: this.draggedShape.sides,
                    attributes: [...this.draggedShape.attributes]
                };
                this.trashUI.render();
                this.removeShape(this.draggedShape);
            } else {
                this.settleRefusedDrop(e, this.trashUI);
            }
            finishDrag();
            return;
        }

        // Drop on the forge panel or hexagon button
        if (this.spawnerUI.checkDrop(e.clientX, e.clientY)) {
            if (this.draggedShape.sides === 6 && this.state.hexSlot === null) {
                this.state.hexSlot = {
                    color: this.draggedShape.color,
                    sides: this.draggedShape.sides,
                    attributes: [...this.draggedShape.attributes]
                };
                // The hexagon waits in the forge, button pulsing, until
                // the player presses the corner hex to convert it.
                this.spawnerUI.render();
                this.removeShape(this.draggedShape);
            } else {
                // Not a hexagon, or the forge is already occupied:
                // refuse the drop rather than overwriting what's in
                // there, but leave the shape beside the wheel.
                this.settleRefusedDrop(e, this.spawnerUI, 24);
            }
            finishDrag();
            return;
        }

        // Check Merges
        this.checkMerge(this.draggedShape);
        StorageService.save(this.state.toJSON());
        finishDrag();
    }

    checkMerge(shape) {
        // Logic:
        // Level 2 (Circle) -> Needs 2 -> Makes Level 3
        // Level 3 (Tri) -> Needs 3 -> Makes Level 4
        // Level N -> Needs N -> Makes Level N+1

        const needed = shape.sides;
        const candidates = Array.from(this.runtimeShapes.values()).filter(s => {
            if (s === shape) return false;
            // Basic checks
            if (s.sides !== shape.sides || s.color !== shape.color) return false;

            // Attribute check (exact match required)
            const a1 = [...s.attributes].sort();
            const a2 = [...shape.attributes].sort();
            if (JSON.stringify(a1) !== JSON.stringify(a2)) return false;

            return this.isTouching(shape, s);
        });

        // We need (needed - 1) more shapes, because we have 'shape' itself.
        if (candidates.length >= needed - 1) {
            // We have a match!
            const shapesToMerge = [shape, ...candidates.slice(0, needed - 1)];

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
                // Remove from state
                const idx = this.state.shapes.findIndex(d => d.id === s.id);
                if (idx > -1) this.state.shapes.splice(idx, 1);
            });

            // Spawn new shape. A merge that would reach 12 sides wraps
            // around instead: 12 sides already looks close to a circle,
            // so it becomes a mixable circle of the same colour.
            let newSides = shape.sides + 1;
            let newAttributes = [...shape.attributes];
            if (newSides >= 12) {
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
        const isMixable = s => s.sides === 2 &&
            s.attributes.length === 1 && s.attributes[0] === 'mixable';
        if (!isMixable(shape)) return;
        const partners = Array.from(this.runtimeShapes.values())
            .filter(s => s !== shape && isMixable(s) &&
                mixedColor(shape.color, s.color) && this.isTouching(shape, s))
            .sort((a, b) =>
                Math.hypot(a.x - shape.x, a.y - shape.y) -
                Math.hypot(b.x - shape.x, b.y - shape.y));
        if (!partners.length) return;
        const partner = partners[0];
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
            (s1.x + 40) - (s2.x + 40),
            (s1.y + 40) - (s2.y + 40)
        );
        return d < 80; // Touching if distance < diameter (or width)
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
        this.state.forgeEdges = imported.forgeEdges;
        StorageService.save(this.state.toJSON());
        this.rehydrateShapes();
        this.rng.render();
        this.spawnerUI.render();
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

        // Reset state
        this.state.reset();

        // Save once
        StorageService.save(this.state.toJSON());

        this.rng.render();
        this.spawnerUI.render();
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
